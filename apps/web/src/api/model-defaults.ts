import { ApiError, apiRequest } from './client';

export type DefaultsResource = 'ai' | 'media';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Label kerja bahasa pengguna; `category` tetap hanya value/path. */
const AI_SLOT_LABELS: Record<string, string> = {
  'low-reasoning': 'Penalaran cepat',
  'high-reasoning': 'Penalaran mendalam',
  vision: 'Analisis gambar',
  workflow: 'Alur kerja otomatis',
};

const MEDIA_SLOT_LABELS: Record<string, string> = {
  'text-to-speech': 'Teks ke suara',
  'text-to-music': 'Teks ke musik',
  'text-to-image': 'Teks ke gambar',
  'text-to-video': 'Teks ke video',
  'image-to-image': 'Gambar ke gambar',
  'image-to-video': 'Gambar ke video',
  'image-upscale': 'Peningkatan resolusi gambar',
  'image-bg-remove': 'Hapus latar gambar',
  'image-inpaint': 'Isi ulang area gambar',
  'image-outpaint': 'Perluas area gambar',
  'image-focal-point': 'Titik fokus gambar',
  'image-slide': 'Slide gambar',
  'video-avatar': 'Avatar video',
  'video-caption': 'Teks pendamping video',
  'video-to-video': 'Video ke video',
  'video-background': 'Latar video',
  'video-upscale': 'Peningkatan resolusi video',
};

function humanizeSlot(category: string): string {
  const words = category.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[-_\s]+/).filter(Boolean);
  if (!words.length) return 'Slot';
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

export function slotLabel(category: string, resource: DefaultsResource): string {
  const labels = resource === 'ai' ? AI_SLOT_LABELS : MEDIA_SLOT_LABELS;
  return labels[category] || humanizeSlot(category);
}

/** Copy jujur AI-off: preferensi lokal tidak mengaktifkan AI. */
export const AI_OFF_COPY =
  'Preferensi default hanya tersimpan untuk organisasi dan tidak mengaktifkan AI bila belum ada penyedia aktif dengan kredensial. Tambahkan dan aktifkan penyedia AI terlebih dahulu.';

export const MEDIA_OFF_COPY =
  'Preferensi default hanya tersimpan untuk organisasi dan tidak menjalankan pemrosesan media bila belum ada penyedia aktif dengan kredensial.';

export const EMPTY_CATALOG_COPY =
  'Belum ada provider aktif dengan kredensial untuk slot ini.';

export const MODEL_MANUAL_COPY =
  'Daftar model dari penyedia belum diambil; isi nama model secara manual bila diperlukan.';

export interface DefaultSlot {
  category: string;
  label: string;
  providerId: string | null;
  version: string | null;
  model: string | null;
  hasSettings: boolean;
  isConfigured: boolean;
  statusLabel: 'Sudah diatur' | 'Belum diatur';
}

export interface CatalogOption {
  providerId: string;
  version: string | null;
  label: string;
}

export interface SlotCatalog {
  category: string;
  options: CatalogOption[];
}

function normalizeSlot(payload: unknown, resource: DefaultsResource): DefaultSlot | null {
  const r = record(payload);
  if (!r || typeof r.category !== 'string') return null;
  const providerId = typeof r.providerId === 'string' && r.providerId.trim() ? r.providerId : null;
  const isConfigured = r.source === 'stored' || providerId !== null;
  return {
    category: r.category,
    label: slotLabel(r.category, resource),
    providerId,
    version: typeof r.version === 'string' && r.version.trim() ? r.version : null,
    model: typeof r.model === 'string' && r.model.trim() ? r.model : null,
    hasSettings: record(r.settings) !== null,
    isConfigured,
    statusLabel: isConfigured ? 'Sudah diatur' : 'Belum diatur',
  };
}

export function normalizeDefaultSlots(payload: unknown, resource: DefaultsResource): DefaultSlot[] {
  const r = record(payload) || {};
  return (Array.isArray(r.categories) ? r.categories : [])
    .map((row) => normalizeSlot(row, resource))
    .filter((s): s is DefaultSlot => s !== null);
}

export function normalizeCatalog(payload: unknown): SlotCatalog | null {
  const r = record(payload);
  if (!r || typeof r.category !== 'string') return null;
  return {
    category: r.category,
    options: (Array.isArray(r.options) ? r.options : []).flatMap((row): CatalogOption[] => {
      const o = record(row);
      if (!o || typeof o.providerId !== 'string' || !o.providerId.trim()) return [];
      return [{
        providerId: o.providerId,
        version: typeof o.version === 'string' && o.version.trim() ? o.version : null,
        label: typeof o.label === 'string' && o.label.trim() ? o.label : o.providerId,
      }];
    }),
  };
}

/** Label katalog lebih diutamakan; providerId mentah kecil fallback bila label tidak ada. */
export function selectedProviderLabel(slot: DefaultSlot, options: readonly CatalogOption[]): string | null {
  if (!slot.providerId) return null;
  return options.find((o) => o.providerId === slot.providerId)?.label || slot.providerId;
}

export interface DefaultFormValues {
  providerId: string;
  version: string;
  model: string;
  settingsJson: string;
}

export const EMPTY_DEFAULT_FORM: DefaultFormValues = {
  providerId: '',
  version: '',
  model: '',
  settingsJson: '',
};

export interface DefaultFieldErrors {
  providerId?: string;
  model?: string;
  settingsJson?: string;
}

/** Batas identik `setDefaultSchema` BE 4x/4y. */
export function parseSettingsJson(raw: string): { value?: Record<string, unknown>; error?: string } {
  if (!raw.trim()) return { value: undefined };
  try {
    const parsed: unknown = JSON.parse(raw);
    const obj = record(parsed);
    if (!obj) return { error: 'Pengaturan tambahan harus berupa objek JSON.' };
    if (Object.keys(obj).some((key) => key.length > 100)) {
      return { error: 'Nama kunci pengaturan maksimal 100 karakter.' };
    }
    if (Object.keys(obj).length > 30) return { error: 'Pengaturan tambahan maksimal 30 entri.' };
    if (Buffer.byteLength(JSON.stringify(obj), 'utf8') > 8192) {
      return { error: 'Pengaturan tambahan terlalu besar.' };
    }
    return { value: obj };
  } catch {
    return { error: 'Pengaturan tambahan harus berupa JSON yang valid.' };
  }
}

export function validateDefaultForm(form: DefaultFormValues, options: readonly CatalogOption[]): DefaultFieldErrors {
  const errors: DefaultFieldErrors = {};
  if (!form.providerId || (options.length && !options.some((o) => o.providerId === form.providerId))) {
    errors.providerId = 'Pilih provider aktif dari daftar yang tersedia.';
  }
  if (form.model.trim().length > 255) errors.model = 'Nama model maksimal 255 karakter.';
  const parsed = parseSettingsJson(form.settingsJson);
  if (parsed.error) errors.settingsJson = parsed.error;
  return errors;
}

/** Persis `setDefaultSchema` BE: {providerId, version?, model?, settings?}. */
export function buildSetDefaultBody(form: DefaultFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = { providerId: form.providerId.trim() };
  if (form.version.trim()) body.version = form.version.trim();
  if (form.model.trim()) body.model = form.model.trim();
  const settings = parseSettingsJson(form.settingsJson).value;
  if (settings) body.settings = settings;
  return body;
}

export function mapDefaultsError(
  err: unknown,
  fallback: string,
  resource: DefaultsResource,
): string {
  if (err instanceof ApiError) {
    if (err.status === 403) {
      return resource === 'ai'
        ? 'Anda tidak memiliki izin untuk mengelola pengaturan model default AI ini.'
        : 'Anda tidak memiliki izin untuk mengelola pengaturan default media ini.';
    }
    if (err.status === 404) return 'Default belum tersimpan atau telah diatur ulang.';
    if (err.status === 400) return 'Periksa kembali isian default, lalu coba lagi.';
  }
  return fallback;
}

const BASE_PATH: Record<DefaultsResource, string> = {
  ai: '/settings/ai/defaults',
  media: '/settings/content/media-defaults',
};

export function defaultsApi(resource: DefaultsResource) {
  const base = BASE_PATH[resource];
  return {
    list: () =>
      apiRequest<unknown>(base).then((data) => normalizeDefaultSlots(data, resource)),
    catalog: (category: string) =>
      apiRequest<unknown>(`${base}/catalog?category=${encodeURIComponent(category)}`).then(
        (data) => normalizeCatalog(data),
      ),
    set: (category: string, body: Record<string, unknown>) =>
      apiRequest<unknown>(`${base}/${encodeURIComponent(category)}`, { method: 'PUT', body }),
    clear: (category: string) =>
      apiRequest<unknown>(`${base}/${encodeURIComponent(category)}`, { method: 'DELETE' }),
  };
}
