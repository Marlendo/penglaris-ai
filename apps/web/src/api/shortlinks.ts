import { apiRequest, ApiError } from './client';

/**
 * Kontrak aktual BE 4j/4l (apps/api/src/routes/shortlinks.ts + services/shortlink-service.ts):
 * - GET /settings/shortlinks/config → { active, configs: [metadata] }
 * - PUT /settings/shortlinks/config/:identifier strict {
 *     credentials?: Record<string,string>, extraConfig?: Record<string,string>,
 *     customDomain?: string, name?: string, version?: string, enabled?: boolean, isActive?: boolean
 *   }
 * - POST /settings/shortlinks/config/:identifier/set-active strict { configId? }
 * - DELETE /settings/shortlinks/config/:identifier
 * - GET /shortlinks → { shortLinks: [toLink] }
 * - POST /shortlinks strict { originalUrl (1..2048), postId?, provider? } → 201 { shortLink }
 * - GET /shortlinks/:id/snapshots?from&to → { snapshots: [{date,clicks}] }
 * - DELETE /shortlinks/:id
 *
 * Record link lokal (providerRegistered:false): tautan pendek internal aplikasi ini,
 * BUKAN terdaftar di provider eksternal. Tidak ada env fallback untuk kredensial.
 */

export const SHORTLINK_URL_MAX = 2048;
export const SHORTLINK_CREDENTIAL_MAX = 2048;
export const SHORTLINK_DOMAIN_MAX = 255;
export const SHORTLINK_NAME_MAX = 120;

const DOMAIN_PATTERN = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function humanizeProviderLabel(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return 'Penyedia tautan pendek';
  const clean = value.trim();
  const known: Record<string, string> = {
    bitly: 'Bitly',
    tinyurl: 'TinyURL',
    rebrandly: 'Rebrandly',
    short: 'Short.io',
    shortio: 'Short.io',
    dub: 'Dub',
    tly: 'T.ly',
    custom: 'Domain kustom',
  };
  if (known[clean.toLowerCase()]) return known[clean.toLowerCase()]!;
  return clean
    .split(/[-_.]/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export interface ShortlinkConfigDisplay {
  identifier: string;
  label: string;
  enabled: boolean;
  isActive: boolean;
  customDomain: string | null;
  hasCredentials: boolean;
}

/** Metadata saja: membuang id, version, accountFingerprint, createdAt/updatedAt, secret. */
export function toShortlinkConfigDisplay(row: unknown): ShortlinkConfigDisplay | null {
  const r = record(row);
  if (!r || typeof r.identifier !== 'string') return null;
  return {
    identifier: r.identifier,
    label: humanizeProviderLabel(r.name || r.identifier),
    enabled: r.enabled === true,
    isActive: r.isActive === true,
    customDomain:
      typeof r.customDomain === 'string' && r.customDomain ? r.customDomain : null,
    hasCredentials: r.hasCredentials === true,
  };
}

export interface ShortlinkConfigSummary {
  active: ShortlinkConfigDisplay | null;
  configs: ShortlinkConfigDisplay[];
}

export function normalizeShortlinkConfigSummary(payload: unknown): ShortlinkConfigSummary {
  const obj = record(payload) || {};
  const configs = (Array.isArray(obj.configs) ? obj.configs : [])
    .map(toShortlinkConfigDisplay)
    .filter((c): c is ShortlinkConfigDisplay => c !== null);
  const active = obj.active ? toShortlinkConfigDisplay(obj.active) : null;
  return { active, configs };
}

export interface ShortlinkItem {
  id: string;
  shortUrl: string;
  originalUrl: string;
  createdAtLabel: string;
  providerRegistered: boolean;
}

export interface ShortlinkDisplay {
  shortUrl: string;
  originalUrl: string;
  createdAtLabel: string;
  providerRegistered: boolean;
}

/** `id` hanya untuk path aksi (hapus/snapshot), tidak pernah dirender. */
export function normalizeShortlinks(payload: unknown): ShortlinkItem[] {
  const obj = record(payload) || {};
  return (Array.isArray(obj.shortLinks) ? obj.shortLinks : [])
    .map((row): ShortlinkItem | null => {
      const r = record(row);
      if (!r || typeof r.id !== 'string' || typeof r.shortUrl !== 'string' || typeof r.originalUrl !== 'string') {
        return null;
      }
      const date = typeof r.createdAt === 'string' ? new Date(r.createdAt) : null;
      return {
        id: r.id,
        shortUrl: r.shortUrl,
        originalUrl: r.originalUrl,
        createdAtLabel:
          date && !Number.isNaN(date.getTime())
            ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
            : 'Tanggal tidak tersedia',
        providerRegistered: r.providerRegistered === true,
      };
    })
    .filter((l): l is ShortlinkItem => l !== null);
}

/** Bentuk tampilan: membuang id, provider, providerVersion, providerLinkId, postId. */
export function toShortlinkDisplay(item: ShortlinkItem): ShortlinkDisplay {
  return {
    shortUrl: item.shortUrl,
    originalUrl: item.originalUrl,
    createdAtLabel: item.createdAtLabel,
    providerRegistered: item.providerRegistered,
  };
}

export interface ShortlinkSnapshotDisplay {
  date: string;
  clicks: number;
}

export function normalizeShortlinkSnapshots(payload: unknown): ShortlinkSnapshotDisplay[] {
  const obj = record(payload) || {};
  return (Array.isArray(obj.snapshots) ? obj.snapshots : [])
    .map((entry): ShortlinkSnapshotDisplay | null => {
      const r = record(entry);
      if (!r || typeof r.date !== 'string') return null;
      const clicks = typeof r.clicks === 'number' && Number.isFinite(r.clicks) ? r.clicks : 0;
      return { date: r.date, clicks };
    })
    .filter((s): s is ShortlinkSnapshotDisplay => s !== null);
}

export interface ShortlinkConfigForm {
  apiKey: string;
  customDomain: string;
  name: string;
}

export interface ShortlinkConfigFieldErrors {
  apiKey?: string;
  customDomain?: string;
  name?: string;
}

/** Body strict sesuai configSchema BE; hanya field yang diisi yang dikirim. */
export function buildShortlinkConfigPayload(values: ShortlinkConfigForm): {
  body: Record<string, unknown>;
  errors: ShortlinkConfigFieldErrors;
} {
  const errors: ShortlinkConfigFieldErrors = {};
  const apiKey = values.apiKey.trim();
  const customDomain = values.customDomain.trim();
  const name = values.name.trim();
  if (apiKey.length > SHORTLINK_CREDENTIAL_MAX)
    errors.apiKey = `Kunci API maksimal ${SHORTLINK_CREDENTIAL_MAX} karakter.`;
  if (customDomain) {
    if (customDomain.length < 3 || customDomain.length > SHORTLINK_DOMAIN_MAX)
      errors.customDomain = `Domain kustom antara 3 sampai ${SHORTLINK_DOMAIN_MAX} karakter.`;
    else if (!DOMAIN_PATTERN.test(customDomain))
      errors.customDomain = 'Gunakan nama domain seperti contoh.com atau contoh.com:8080.';
  }
  if (name.length > SHORTLINK_NAME_MAX)
    errors.name = `Nama maksimal ${SHORTLINK_NAME_MAX} karakter.`;
  if (Object.keys(errors).length) return { body: {}, errors };

  const body: Record<string, unknown> = {};
  if (apiKey) body.credentials = { apiKey };
  if (customDomain) body.customDomain = customDomain;
  if (name) body.name = name;
  if (!Object.keys(body).length) {
    errors.apiKey = 'Isi kunci API, domain kustom, atau nama terlebih dahulu.';
  }
  return { body, errors };
}

/** Validasi URL http/https tanpa kredensial inline, mengikuti safeUrl() BE. */
export function validateShortlinkUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return 'URL tujuan wajib diisi.';
  if (value.length > SHORTLINK_URL_MAX)
    return `URL tujuan maksimal ${SHORTLINK_URL_MAX} karakter.`;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return 'Masukkan alamat lengkap, misalnya https://contoh.com/halaman.';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
    return 'Hanya alamat http atau https yang diizinkan.';
  if (parsed.username || parsed.password)
    return 'Alamat tujuan tidak boleh memuat nama pengguna atau kata sandi.';
  return null;
}

export function mapShortlinkError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 403) {
    return 'Anda tidak memiliki izin untuk mengelola tautan pendek atau konfigurasinya.';
  }
  return err instanceof ApiError ? err.message : fallback;
}

export const shortlinksApi = {
  config: () => apiRequest<unknown>('/settings/shortlinks/config').then(normalizeShortlinkConfigSummary),
  saveConfig: (identifier: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/settings/shortlinks/config/${encodeURIComponent(identifier)}`, {
      method: 'PUT',
      body,
    }),
  setActiveConfig: (identifier: string) =>
    apiRequest<unknown>(`/settings/shortlinks/config/${encodeURIComponent(identifier)}/set-active`, {
      method: 'POST',
      body: {},
    }),
  removeConfig: (identifier: string) =>
    apiRequest<unknown>(`/settings/shortlinks/config/${encodeURIComponent(identifier)}`, {
      method: 'DELETE',
    }),
  listLinks: () => apiRequest<unknown>('/shortlinks').then(normalizeShortlinks),
  createLink: (originalUrl: string) =>
    apiRequest<unknown>('/shortlinks', { method: 'POST', body: { originalUrl } }),
  removeLink: (id: string) =>
    apiRequest<unknown>(`/shortlinks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  linkSnapshots: (id: string) =>
    apiRequest<unknown>(`/shortlinks/${encodeURIComponent(id)}/snapshots`).then(
      normalizeShortlinkSnapshots,
    ),
};
