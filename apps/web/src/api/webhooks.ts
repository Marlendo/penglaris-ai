import { apiRequest, ApiError } from './client';

/**
 * Kontrak aktual BE 4o (apps/api/src/routes/webhooks.ts + services/webhook-service.ts):
 * - GET /webhooks → { webhooks: [toWebhook] }
 * - GET /webhooks/:id → { webhook }
 * - POST /webhooks strict { name (1..200), url (1..2048, HTTPS publik),
 *     events (1..6 event didukung), integrations?: [{id}] (maks 45) }
 *   → 201 { webhook } (RBAC webhooks:create + billing 402)
 * - PUT /webhooks/:id strict baseSchema (body penuh, tanpa billing)
 * - PATCH /webhooks/:id partial
 * - DELETE /webhooks/:id → { success:true } (soft-delete)
 * - POST /webhooks/test-ping/:id (RBAC webhooks:create + billing 402)
 *   → { success:boolean, status:number, code?:SafeFetchErrorCode } (di dalam envelope `data`)
 * - toWebhook = { id, name, url, events, integrations:[{id,name,picture}], createdAt, updatedAt }
 *
 * KEJUJURAN: delivery aktif untuk event postingan & komentar; event analitik belum dikirim.
 */

export const WEBHOOK_NAME_MAX = 200;
export const WEBHOOK_URL_MAX = 2048;
export const WEBHOOK_MAX_CHANNELS = 45;

/** Banner wajib, tanpa istilah internal. */
export const WEBHOOK_DELIVERY_ACTIVE_COPY =
  'Webhook akan dikirim untuk peristiwa postingan dan komentar. Peristiwa analitik belum dikirim.';

/** Label bahasa pengguna untuk 6 event BE; kode teknis tidak ditampilkan sebagai teks utama. */
export const WEBHOOK_EVENT_LABELS: Readonly<Record<string, string>> = {
  'post.published': 'Postingan terbit',
  'post.failed': 'Postingan gagal',
  'comment.new': 'Komentar baru',
  'comment.reply': 'Balasan komentar baru',
  'analytics.snapshot_complete': 'Data analitik selesai',
  'analytics.anomaly_detected': 'Anomali analitik terdeteksi',
};

export const WEBHOOK_EVENT_OPTIONS = Object.entries(WEBHOOK_EVENT_LABELS).map(
  ([event, label]) => ({ event, label }),
);

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function humanDate(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

const PRIVATE_HOST_PATTERN =
  /^(localhost|host\.docker\.internal|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|::1)$/i;

/** Validasi HTTPS publik tanpa kredensial inline, selaras dengan assertSafePublicHttpsUrl BE. */
export function validateWebhookUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return 'Alamat webhook wajib diisi.';
  if (value.length > WEBHOOK_URL_MAX)
    return `Alamat webhook maksimal ${WEBHOOK_URL_MAX} karakter.`;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return 'Masukkan alamat lengkap, misalnya https://contoh.com/webhook.';
  }
  if (parsed.protocol !== 'https:')
    return 'Alamat webhook harus menggunakan HTTPS.';
  if (parsed.username || parsed.password)
    return 'Alamat webhook tidak boleh memuat nama pengguna atau kata sandi.';
  const host = parsed.hostname.toLowerCase();
  if (!host || PRIVATE_HOST_PATTERN.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
    return 'Gunakan alamat publik, bukan alamat lokal atau pribadi.';
  }
  return null;
}

export interface WebhookItem {
  id: string;
  name: string;
  url: string;
  events: string[];
  channelLabels: string[];
  channelIds: string[];
  createdAtLabel: string;
  updatedAtLabel: string;
}

export interface WebhookDisplay {
  name: string;
  url: string;
  eventLabels: string[];
  channelLabels: string[];
  createdAtLabel: string;
}

/** `id` hanya kunci aksi; `picture` & id channel dibuang dari tampilan. */
export function normalizeWebhook(row: unknown): WebhookItem | null {
  const r = record(row);
  if (!r || typeof r.id !== 'string' || typeof r.name !== 'string' || typeof r.url !== 'string') {
    return null;
  }
  const events = Array.isArray(r.events)
    ? r.events.filter((e): e is string => typeof e === 'string' && e in WEBHOOK_EVENT_LABELS)
    : [];
  const linked = Array.isArray(r.integrations)
    ? r.integrations
        .map((entry) => {
          const item = record(entry);
          if (!item || typeof item.id !== 'string') return null;
          const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : null;
          return name ? { id: item.id, name } : null;
        })
        .filter((v): v is { id: string; name: string } => v !== null)
    : [];
  return {
    id: r.id,
    name: r.name,
    url: r.url,
    events,
    channelLabels: linked.map((l) => l.name),
    channelIds: linked.map((l) => l.id),
    createdAtLabel: humanDate(r.createdAt),
    updatedAtLabel: humanDate(r.updatedAt),
  };
}

export function normalizeWebhooks(payload: unknown): WebhookItem[] {
  const obj = record(payload) || {};
  const raw = Array.isArray(obj.webhooks) ? obj.webhooks : Array.isArray(payload) ? payload : [];
  return raw.map(normalizeWebhook).filter((w): w is WebhookItem => w !== null);
}

export function toWebhookDisplay(item: WebhookItem): WebhookDisplay {
  return {
    name: item.name,
    url: item.url,
    eventLabels: item.events.map((e) => WEBHOOK_EVENT_LABELS[e] || 'Peristiwa'),
    channelLabels: item.channelLabels,
    createdAtLabel: item.createdAtLabel,
  };
}

export interface WebhookFormValues {
  name: string;
  url: string;
  events: string[];
  selectedChannelIds: string[];
}

export const EMPTY_WEBHOOK_FORM: WebhookFormValues = {
  name: '',
  url: '',
  events: [],
  selectedChannelIds: [],
};

export interface WebhookFieldErrors {
  name?: string;
  url?: string;
  events?: string;
  channels?: string;
}

export function toWebhookForm(item: WebhookItem): WebhookFormValues {
  return {
    name: item.name,
    url: item.url,
    events: [...item.events],
    selectedChannelIds: [...item.channelIds],
  };
}

export function validateWebhookForm(values: WebhookFormValues): {
  errors: WebhookFieldErrors;
  payload?: {
    name: string;
    url: string;
    events: string[];
    integrations: Array<{ id: string }>;
  };
} {
  const errors: WebhookFieldErrors = {};
  const name = values.name.trim();
  if (!name) errors.name = 'Nama webhook wajib diisi.';
  else if (name.length > WEBHOOK_NAME_MAX)
    errors.name = `Nama webhook maksimal ${WEBHOOK_NAME_MAX} karakter.`;
  const urlError = validateWebhookUrl(values.url);
  if (urlError) errors.url = urlError;
  if (values.events.length === 0) errors.events = 'Pilih minimal satu peristiwa.';
  if (values.selectedChannelIds.length > WEBHOOK_MAX_CHANNELS)
    errors.channels = `Maksimal ${WEBHOOK_MAX_CHANNELS} channel.`;
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    payload: {
      name,
      url: values.url.trim(),
      events: values.events,
      integrations: values.selectedChannelIds.map((id) => ({ id })),
    },
  };
}

/** Body POST/PUT persis baseSchema BE; `integrations` selalu array [{id}] (boleh kosong). */
export function buildWebhookPayload(values: WebhookFormValues): Record<string, unknown> | null {
  const { payload } = validateWebhookForm(values);
  return payload ? { ...payload } : null;
}

export function mapWebhookError(err: unknown, fallback: string, field?: 'url'): string {
  if (err instanceof ApiError && err.status === 402) {
    return 'Langganan aktif diperlukan untuk membuat webhook. Periksa halaman langganan.';
  }
  if (err instanceof ApiError && err.status === 403) {
    return 'Anda tidak memiliki izin untuk mengelola webhook ini.';
  }
  if (err instanceof ApiError && err.status === 400 && field === 'url') {
    return 'Alamat webhook tidak aman atau tidak valid. Gunakan HTTPS publik tanpa kredensial.';
  }
  return err instanceof ApiError ? err.message : fallback;
}

export interface WebhookTestPingResult {
  /** Hasil pengiriman dari `data.success` BE, bukan `success` envelope. */
  success: boolean;
  status: number;
  code?: string;
}

export interface TestPingMessage {
  ok: boolean;
  message: string;
}

/** Memetakan hasil ringkas BE ke pesan kerja; tanpa URL, body tujuan, atau code mentah. */
export function toTestPingMessage(result: WebhookTestPingResult): TestPingMessage {
  if (result.success) {
    return {
      ok: true,
      message: `Uji terkirim. Tujuan menjawab ${result.status}.`,
    };
  }
  if (typeof result.status === 'number' && result.status >= 400) {
    return {
      ok: false,
      message: `Uji belum berhasil dikirim. Tujuan menjawab ${result.status}.`,
    };
  }
  return {
    ok: false,
    message: 'Uji belum berhasil dikirim ke tujuan. Periksa alamat tujuan lalu coba lagi.',
  };
}

export function mapTestPingError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 402)
      return 'Langganan aktif diperlukan untuk menguji webhook. Periksa halaman langganan.';
    if (err.status === 403) return 'Anda tidak memiliki izin untuk menguji webhook ini.';
    if (err.status === 404) return 'Webhook tidak ditemukan atau telah dihapus.';
  }
  return fallback;
}

export const webhooksApi = {
  list: () => apiRequest<unknown>('/webhooks').then(normalizeWebhooks),
  create: (body: Record<string, unknown>) =>
    apiRequest<unknown>('/webhooks', { method: 'POST', body }),
  update: (id: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/webhooks/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  remove: (id: string) =>
    apiRequest<unknown>(`/webhooks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  testPing: (id: string) =>
    apiRequest<WebhookTestPingResult>(`/webhooks/test-ping/${encodeURIComponent(id)}`, {
      method: 'POST',
    }).then(toTestPingMessage),
};
