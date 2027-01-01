import { apiRequest, ApiError } from './client';

/**
 * Kontrak aktual BE 4n (apps/api/src/routes/autopost.ts + services/autopost-service.ts):
 * - GET /autopost → { autoPosts: [toAutoPost] }
 * - GET /autopost/:id → { autoPost }
 * - POST /autopost strict {
 *     title (1..200), url (1..2048, HTTPS publik tervalidasi BE),
 *     onSlot, syncLast, active, addPicture, generateContent (boolean wajib),
 *     integrations: [{id}] (maks 45, harus milik org),
 *     content? (≤20000), lastUrl? (≤2048, server-managed)
 *   } → 201 { autoPost } (RBAC autopost:create + billing 402)
 * - PUT /autopost/:id strict createSchema; PATCH /autopost/:id partial → { autoPost }
 * - DELETE /autopost/:id → { success:true } (soft-delete, tanpa billing)
 * - POST /autopost/:id/active strict { active } → { autoPost } (tanpa billing)
 *
 * KEJUJURAN: eksekusi autopost (pengambilan feed/penjadwalan) belum berjalan;
 * UI hanya menyimpan konfigurasi & flag, tidak menjanjikan publikasi otomatis.
 */

export const AUTOPOST_TITLE_MAX = 200;
export const AUTOPOST_URL_MAX = 2048;
export const AUTOPOST_MAX_CHANNELS = 45;
export const AUTOPOST_MAX_CONTENT = 20_000;

/** Banner wajib, tanpa istilah internal. */
export const AUTOPOST_NOT_RUNNING_COPY =
  'Otomatisasi feed belum berjalan. Pengaturan di halaman ini tersimpan, tetapi pengambilan konten terjadwal belum aktif.';

/** Label netral mengikuti nama field; tidak menjanjikan perilaku yang belum aktif. */
export const AUTOPOST_OPTION_LABELS = {
  onSlot: 'Sesuaikan dengan slot jadwal',
  syncLast: 'Sinkronkan dari konten terakhir',
  addPicture: 'Sertakan pembuatan gambar',
  generateContent: 'Buat teks otomatis',
} as const;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function humanDate(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

/** Host URL feed untuk ditampilkan sebagai teks data user (tanpa path internal). */
export function feedHostLabel(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    return new URL(raw).host || null;
  } catch {
    return null;
  }
}

const PRIVATE_HOST_PATTERN =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|::1)$/i;

/** Validasi HTTPS publik tanpa kredensial inline, selaras dengan safeUrl BE. */
export function validateAutopostUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return 'URL feed wajib diisi.';
  if (value.length > AUTOPOST_URL_MAX)
    return `URL feed maksimal ${AUTOPOST_URL_MAX} karakter.`;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return 'Masukkan alamat feed lengkap, misalnya https://contoh.com/feed.xml.';
  }
  if (parsed.protocol !== 'https:')
    return 'Alamat feed harus menggunakan HTTPS.';
  if (parsed.username || parsed.password)
    return 'Alamat feed tidak boleh memuat nama pengguna atau kata sandi.';
  const host = parsed.hostname.toLowerCase();
  if (!host || PRIVATE_HOST_PATTERN.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
    return 'Gunakan alamat feed publik, bukan alamat lokal atau pribadi.';
  }
  return null;
}

export interface AutopostItem {
  id: string;
  title: string;
  url: string;
  hostLabel: string;
  active: boolean;
  onSlot: boolean;
  syncLast: boolean;
  addPicture: boolean;
  generateContent: boolean;
  integrations: string[];
  createdAtLabel: string;
  updatedAtLabel: string;
}

export interface AutopostDisplay {
  title: string;
  url: string;
  hostLabel: string;
  activeLabel: string;
  channelLabels: string[];
  createdAtLabel: string;
}

/** `id` hanya untuk aksi (edit/toggle/hapus), `lastUrl` sengaja dibuang. */
export function normalizeAutoposts(payload: unknown): AutopostItem[] {
  const obj = record(payload) || {};
  const raw = Array.isArray(obj.autoPosts)
    ? obj.autoPosts
    : Array.isArray(payload)
      ? payload
      : [];
  return raw
    .map((entry): AutopostItem | null => {
      const r = record(entry);
      if (!r || typeof r.id !== 'string' || typeof r.title !== 'string' || typeof r.url !== 'string') {
        return null;
      }
      const refs = Array.isArray(r.integrations)
        ? r.integrations
            .map((ref) => {
              const item = record(ref);
              return item && typeof item.id === 'string' ? item.id : null;
            })
            .filter((id): id is string => id !== null)
        : [];
      return {
        id: r.id,
        title: r.title,
        url: r.url,
        hostLabel: feedHostLabel(r.url) || 'Alamat tidak tersedia',
        active: r.active === true,
        onSlot: r.onSlot === true,
        syncLast: r.syncLast === true,
        addPicture: r.addPicture === true,
        generateContent: r.generateContent === true,
        integrations: refs,
        createdAtLabel: humanDate(r.createdAt),
        updatedAtLabel: humanDate(r.updatedAt),
      };
    })
    .filter((a): a is AutopostItem => a !== null);
}

export function toAutopostDisplay(
  item: AutopostItem,
  channelLabelsById: ReadonlyMap<string, string> = new Map(),
): AutopostDisplay {
  return {
    title: item.title,
    url: item.url,
    hostLabel: item.hostLabel,
    activeLabel: item.active ? 'Aktif' : 'Nonaktif',
    channelLabels: item.integrations.map((id) => channelLabelsById.get(id) || 'Channel'),
    createdAtLabel: item.createdAtLabel,
  };
}

export interface AutopostFormValues {
  title: string;
  url: string;
  onSlot: boolean;
  syncLast: boolean;
  addPicture: boolean;
  generateContent: boolean;
  active: boolean;
  selectedChannelIds: string[];
}

export const EMPTY_AUTOPOST_FORM: AutopostFormValues = {
  title: '',
  url: '',
  onSlot: false,
  syncLast: false,
  addPicture: false,
  generateContent: false,
  active: false,
  selectedChannelIds: [],
};

export interface AutopostFieldErrors {
  title?: string;
  url?: string;
  channels?: string;
}

export function validateAutopostForm(values: AutopostFormValues): {
  errors: AutopostFieldErrors;
  payload?: {
    title: string;
    url: string;
    onSlot: boolean;
    syncLast: boolean;
    addPicture: boolean;
    generateContent: boolean;
    active: boolean;
    integrations: Array<{ id: string }>;
  };
} {
  const errors: AutopostFieldErrors = {};
  const title = values.title.trim();
  if (!title) errors.title = 'Judul wajib diisi.';
  else if (title.length > AUTOPOST_TITLE_MAX)
    errors.title = `Judul maksimal ${AUTOPOST_TITLE_MAX} karakter.`;
  const urlError = validateAutopostUrl(values.url);
  if (urlError) errors.url = urlError;
  if (values.selectedChannelIds.length === 0)
    errors.channels = 'Pilih minimal satu channel.';
  else if (values.selectedChannelIds.length > AUTOPOST_MAX_CHANNELS)
    errors.channels = `Maksimal ${AUTOPOST_MAX_CHANNELS} channel.`;
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    payload: {
      title,
      url: values.url.trim(),
      onSlot: values.onSlot,
      syncLast: values.syncLast,
      addPicture: values.addPicture,
      generateContent: values.generateContent,
      active: values.active,
      integrations: values.selectedChannelIds.map((id) => ({ id })),
    },
  };
}

/** Body POST/PUT persis createSchema BE; tanpa lastUrl (server-managed) & content. */
export function buildAutopostPayload(values: AutopostFormValues): Record<string, unknown> | null {
  const { payload } = validateAutopostForm(values);
  return payload ? { ...payload } : null;
}

export function mapAutopostError(err: unknown, fallback: string, field?: 'url'): string {
  if (err instanceof ApiError && err.status === 402) {
    return 'Langganan aktif diperlukan untuk membuat atau mengubah otomatisasi feed. Periksa halaman langganan.';
  }
  if (err instanceof ApiError && err.status === 403) {
    return 'Anda tidak memiliki izin untuk mengelola otomatisasi feed ini.';
  }
  if (err instanceof ApiError && err.status === 400 && field === 'url') {
    return 'Alamat feed tidak aman atau tidak valid. Gunakan HTTPS publik tanpa kredensial.';
  }
  return err instanceof ApiError ? err.message : fallback;
}

export const autopostApi = {
  list: () =>
    apiRequest<unknown>('/autopost').then((p) => {
      const obj = record(p) || {};
      return normalizeAutoposts(obj.autoPosts ?? p);
    }),
  get: (id: string) =>
    apiRequest<unknown>(`/autopost/${encodeURIComponent(id)}`).then((p) => {
      const obj = record(p) || {};
      return normalizeAutoposts([obj.autoPost ?? p])[0] ?? null;
    }),
  create: (body: Record<string, unknown>) =>
    apiRequest<unknown>('/autopost', { method: 'POST', body }),
  patch: (id: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/autopost/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  setActive: (id: string, active: boolean) =>
    apiRequest<unknown>(`/autopost/${encodeURIComponent(id)}/active`, {
      method: 'POST',
      body: { active },
    }),
  remove: (id: string) =>
    apiRequest<unknown>(`/autopost/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
