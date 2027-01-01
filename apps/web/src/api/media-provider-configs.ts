import { ApiError, apiRequest } from './client';
import type { CredentialEntry } from './extended-configs';

/** Copy jujur: konfigurasi tersimpan, pemrosesan media belum berjalan. */
export const MEDIA_PROVIDER_HONEST_COPY =
  'Konfigurasi provider media tersimpan untuk organisasi. Pemrosesan media memakai provider ini belum berjalan di aplikasi; pembuatan media belum tersedia.';

export const INHERITED_CREDENTIAL_COPY = 'Memakai kredensial AI aktif organisasi';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function dateLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export interface MediaCatalogItem {
  identifier: string;
  version: string;
  enabled: boolean;
  isActive: boolean;
  hasCredentials: boolean;
  storageProviderId: string | null;
  storageRootFolderId: string | null;
  hasExtraConfig: boolean;
}

export interface MediaConfigItem {
  id: string | null;
  identifier: string;
  version: string;
  enabled: boolean;
  isActive: boolean;
  hasCredentials: boolean;
  hasAccountFingerprint: boolean;
  storageProviderId: string | null;
  storageRootFolderId: string | null;
  hasExtraConfig: boolean;
  isConfigured: boolean;
  hasExplicitRow: boolean;
  inheritedCredentials: boolean;
  createdAtLabel: string | null;
  updatedAtLabel: string | null;
}

export interface MediaProviderFormValues {
  identifier: string;
  version: string;
  enabled: boolean;
  credentials: CredentialEntry[];
}

export const EMPTY_MEDIA_PROVIDER_FORM: MediaProviderFormValues = {
  identifier: '',
  version: 'v1',
  enabled: true,
  credentials: [],
};

export interface MediaProviderFieldErrors {
  identifier?: string;
  version?: string;
  credentials?: Record<number, string>;
}

const IDENTIFIER = /^[a-z0-9][a-z0-9._-]*$/i;
const VERSION = /^v\d+$/i;

export function normalizeMediaCatalog(payload: unknown): MediaCatalogItem[] {
  const r = record(payload) || {};
  return (Array.isArray(r.providers) ? r.providers : []).flatMap((row): MediaCatalogItem[] => {
    const p = record(row);
    if (!p || typeof p.identifier !== 'string') return [];
    return [{
      identifier: p.identifier,
      version: typeof p.version === 'string' ? p.version : 'v1',
      enabled: p.enabled === true,
      isActive: p.isActive === true,
      hasCredentials: p.hasCredentials === true,
      storageProviderId: typeof p.storageProviderId === 'string' ? p.storageProviderId : null,
      storageRootFolderId: typeof p.storageRootFolderId === 'string' ? p.storageRootFolderId : null,
      hasExtraConfig: p.hasExtraConfig === true,
    }];
  });
}

/** `accountFingerprint` hanya jadi indikator; hash tidak pernah dirender. */
export function normalizeMediaConfigs(payload: unknown): MediaConfigItem[] {
  const r = record(payload) || {};
  return (Array.isArray(r.providers) ? r.providers : []).flatMap((row): MediaConfigItem[] => {
    const p = record(row);
    if (!p || typeof p.identifier !== 'string') return [];
    return [{
      id: typeof p.id === 'string' ? p.id : null,
      identifier: p.identifier,
      version: typeof p.version === 'string' ? p.version : 'v1',
      enabled: p.enabled === true,
      isActive: p.isActive === true,
      hasCredentials: p.hasCredentials === true,
      hasAccountFingerprint: typeof p.accountFingerprint === 'string' && p.accountFingerprint.trim().length > 0,
      storageProviderId: typeof p.storageProviderId === 'string' ? p.storageProviderId : null,
      storageRootFolderId: typeof p.storageRootFolderId === 'string' ? p.storageRootFolderId : null,
      hasExtraConfig: p.hasExtraConfig === true,
      isConfigured: p.isConfigured === true,
      hasExplicitRow: p.hasExplicitRow === true,
      inheritedCredentials: p.inheritedCredentials === true,
      createdAtLabel: dateLabel(p.createdAt),
      updatedAtLabel: dateLabel(p.updatedAt),
    }];
  });
}

export function validateMediaProviderForm(form: MediaProviderFormValues): MediaProviderFieldErrors {
  const errors: MediaProviderFieldErrors = {};
  if (!IDENTIFIER.test(form.identifier) || form.identifier.length > 128) {
    errors.identifier = 'Gunakan huruf, angka, titik, garis, atau garis bawah (maksimal 128 karakter).';
  }
  if (!VERSION.test(form.version) || form.version.length > 30) {
    errors.version = 'Versi harus berbentuk v1, v2, dan seterusnya.';
  }
  const credErrors: Record<number, string> = {};
  form.credentials.forEach((entry, index) => {
    const key = entry.key.trim();
    if (key && !entry.value.trim()) {
      credErrors[index] = 'Nilai kredensial wajib diisi.';
    } else if (key.length > 128) {
      credErrors[index] = 'Nama kredensial maksimal 128 karakter.';
    } else if (entry.value.length > 4096) {
      credErrors[index] = 'Nilai kredensial maksimal 4096 karakter.';
    }
  });
  if (form.credentials.length > 40) credErrors[0] = 'Maksimal 40 kredensial.';
  if (Object.keys(credErrors).length) errors.credentials = credErrors;
  return errors;
}

/** Persis `upsertSchema` BE: {credentials?, enabled?, version?}; TANPA extraConfig. */
export function buildMediaUpsertBody(form: MediaProviderFormValues): Record<string, unknown> {
  const credentials: Record<string, string> = {};
  for (const entry of form.credentials) {
    const key = entry.key.trim();
    if (key && entry.value.trim()) credentials[key] = entry.value.trim();
  }
  return {
    ...(Object.keys(credentials).length ? { credentials } : {}),
    enabled: form.enabled,
    version: form.version,
  };
}

/** Persis `setStorageSchema` BE: {storageProviderId, storageRootFolderId?, version?}. */
export function buildMediaStorageBody(
  storageProviderId: string,
  storageRootFolderId: string,
  version: string,
): Record<string, unknown> {
  return {
    storageProviderId,
    ...(storageRootFolderId ? { storageRootFolderId } : {}),
    version,
  };
}

/** Persis `setActiveSchema` BE: {version?}. */
export function buildSetActiveBody(version?: string): Record<string, unknown> {
  return version ? { version } : {};
}

export function buildMediaDeletePath(identifier: string, version?: string): string {
  return `/settings/media/config/${encodeURIComponent(identifier)}${version ? `?version=${encodeURIComponent(version)}` : ''}`;
}

export function mapMediaConfigError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 403) return 'Anda tidak memiliki izin untuk mengelola konfigurasi provider media ini.';
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk mengelola provider media.';
    if (err.status === 404) return 'Konfigurasi provider media tidak ditemukan atau telah dihapus.';
    if (err.status === 400) return 'Periksa kembali isian provider media, lalu coba lagi.';
  }
  return fallback;
}

export const mediaProviderConfigsApi = {
  catalog: () => apiRequest<unknown>('/settings/media/providers').then(normalizeMediaCatalog),
  config: () => apiRequest<unknown>('/settings/media/config').then(normalizeMediaConfigs),
  upsert: (identifier: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/settings/media/config/${encodeURIComponent(identifier)}`, {
      method: 'PUT',
      body,
    }),
  setStorage: (identifier: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/settings/media/config/${encodeURIComponent(identifier)}/storage`, {
      method: 'PUT',
      body,
    }),
  setActive: (identifier: string, body: Record<string, unknown> = {}) =>
    apiRequest<unknown>(`/settings/media/config/${encodeURIComponent(identifier)}/set-active`, {
      method: 'POST',
      body,
    }),
  remove: (identifier: string, version?: string) =>
    apiRequest<unknown>(buildMediaDeletePath(identifier, version), { method: 'DELETE' }),
};
