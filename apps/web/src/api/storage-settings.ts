import { ApiError, apiRequest } from './client';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function dateLabel(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Tanggal tidak tersedia'
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/** Copy jujur: storage aktif belum berpindah, media tetap di lokal aplikasi. */
export const STORAGE_ACTIVE_COPY =
  'Media saat ini tetap tersimpan di penyimpanan lokal aplikasi. Konfigurasi di halaman ini menyiapkan penyimpanan lain, tetapi media belum dipindahkan.';

export const LOCAL_STORAGE_LABEL = 'Penyimpanan lokal aplikasi';
export const VIRTUAL_LOCAL_ID = '__virtual_local__';

const FALLBACK_LABELS: Record<string, string> = {
  LOCAL: LOCAL_STORAGE_LABEL,
  S3: 'AWS S3',
  CLOUDFLARE_R2: 'Cloudflare R2',
  BACKBLAZE_B2: 'Backblaze B2',
  IDRIVE_E2: 'IDrive e2',
  WASABI: 'Wasabi',
  DIGITALOCEAN_SPACES: 'DigitalOcean Spaces',
  HETZNER: 'Hetzner Object Storage',
  STORJ: 'Storj',
  SCALEWAY: 'Scaleway',
  VULTR: 'Vultr Object Storage',
  LINODE: 'Linode / Akamai',
  S3_COMPATIBLE: 'S3-Compatible',
  MEDIALOCKER: 'MediaLocker',
};

const LIFECYCLE_LABELS: Record<string, string> = {
  active: 'Aktif',
  preview: 'Pratinjau',
  deprecated: 'Akan dihentikan',
  retired: 'Dihentikan',
};

export function lifecycleLabel(status: string): string {
  return LIFECYCLE_LABELS[status] || status;
}

export function storageTypeLabel(type: string, adapters: readonly StorageAdapter[] = []): string {
  if (type === 'LOCAL') return LOCAL_STORAGE_LABEL;
  return adapters.find((a) => a.type === type)?.label || FALLBACK_LABELS[type] || type;
}

export interface StorageAdapter {
  type: string;
  providerId: string;
  label: string;
  implementation: string;
  status: string;
  featured: boolean;
  sortOrder: number | null;
}

export function normalizeStorageAdapters(payload: unknown): StorageAdapter[] {
  const r = record(payload) || {};
  return (Array.isArray(r.adapters) ? r.adapters : [])
    .flatMap((row): StorageAdapter[] => {
      const a = record(row);
      if (!a || typeof a.type !== 'string' || typeof a.label !== 'string') return [];
      return [{
        type: a.type,
        providerId: typeof a.providerId === 'string' ? a.providerId : a.type.toLowerCase(),
        label: a.label,
        implementation: typeof a.implementation === 'string' ? a.implementation : '',
        status: typeof a.status === 'string' ? a.status : 'active',
        featured: a.featured === true,
        sortOrder: typeof a.sortOrder === 'number' ? a.sortOrder : null,
      }];
    });
}

/** Metadata-only BE; `credentials` tidak pernah dikirim, fingerprint tidak dirender. */
export interface StorageConfigItem {
  id: string;
  type: string;
  version: string | null;
  name: string;
  region: string | null;
  bucket: string | null;
  endpoint: string | null;
  publicUrl: string | null;
  mounted: boolean;
  quotaBytes: number | null;
  lastHealthCheck: string | null;
  lastHealthError: string | null;
  defaultFolderId: string | null;
  /** Turunan metadata, bukan field BE; tidak pernah menampilkan hash. */
  hasCredentials: boolean;
  isLocal: boolean;
  canManage: boolean;
  createdAtLabel: string;
  updatedAtLabel: string;
}

export interface StorageConfigDisplay {
  name: string;
  typeLabel: string;
  mounted: boolean;
  hasCredentials: boolean;
  region: string | null;
  bucket: string | null;
  updatedAtLabel: string;
}

function normalizeStorageConfig(payload: unknown): StorageConfigItem | null {
  const r = record(payload);
  if (!r || typeof r.id !== 'string' || typeof r.type !== 'string' || typeof r.name !== 'string') {
    return null;
  }
  const isLocal = r.type === 'LOCAL';
  return {
    id: r.id,
    type: r.type,
    version: stringOrNull(r.version),
    name: r.name,
    region: stringOrNull(r.region),
    bucket: stringOrNull(r.bucket),
    endpoint: stringOrNull(r.endpoint),
    publicUrl: stringOrNull(r.publicUrl),
    mounted: r.mounted === true,
    quotaBytes: typeof r.quotaBytes === 'number' ? r.quotaBytes : null,
    lastHealthCheck: stringOrNull(r.lastHealthCheck),
    lastHealthError: stringOrNull(r.lastHealthError),
    defaultFolderId: stringOrNull(r.defaultFolderId),
    hasCredentials: stringOrNull(r.accountFingerprint) !== null,
    isLocal,
    canManage: r.id !== VIRTUAL_LOCAL_ID,
    createdAtLabel: dateLabel(r.createdAt),
    updatedAtLabel: dateLabel(r.updatedAt),
  };
}

export function normalizeStorageConfigs(payload: unknown): StorageConfigItem[] {
  const r = record(payload) || {};
  return (Array.isArray(r.configs) ? r.configs : [])
    .map(normalizeStorageConfig)
    .filter((c): c is StorageConfigItem => c !== null);
}

export function toStorageConfigDisplay(
  item: StorageConfigItem,
  adapters: readonly StorageAdapter[] = [],
): StorageConfigDisplay {
  return {
    name: item.name,
    typeLabel: storageTypeLabel(item.type, adapters),
    mounted: item.mounted,
    hasCredentials: item.hasCredentials,
    region: item.region,
    bucket: item.bucket,
    updatedAtLabel: item.updatedAtLabel,
  };
}

export interface CredentialEntry {
  key: string;
  value: string;
}

export interface StorageFormValues {
  name: string;
  region: string;
  bucket: string;
  endpoint: string;
  publicUrl: string;
  quotaBytes: string;
  version: string;
  credentials: CredentialEntry[];
}

export interface StorageCreateFormValues extends StorageFormValues {
  type: string;
}

export const EMPTY_STORAGE_FORM: StorageFormValues = {
  name: '',
  region: '',
  bucket: '',
  endpoint: '',
  publicUrl: '',
  quotaBytes: '',
  version: '',
  credentials: [],
};

export const EMPTY_STORAGE_CREATE_FORM: StorageCreateFormValues = {
  ...EMPTY_STORAGE_FORM,
  type: 'LOCAL',
};

export interface StorageFieldErrors {
  name?: string;
  type?: string;
  region?: string;
  bucket?: string;
  endpoint?: string;
  publicUrl?: string;
  quotaBytes?: string;
  version?: string;
  credentials?: Record<number, string>;
}

function validateCommon(form: StorageFormValues): StorageFieldErrors {
  const errors: StorageFieldErrors = {};
  if (!form.name.trim()) errors.name = 'Nama konfigurasi wajib diisi.';
  if (form.name.trim().length > 255) errors.name = 'Nama maksimal 255 karakter.';
  if (form.region.trim().length > 1024) errors.region = 'Wilayah maksimal 1024 karakter.';
  if (form.bucket.trim().length > 1024) errors.bucket = 'Nama bucket maksimal 1024 karakter.';
  if (form.endpoint.trim().length > 1024) errors.endpoint = 'Alamat tujuan maksimal 1024 karakter.';
  if (form.publicUrl.trim().length > 2048) errors.publicUrl = 'Alamat publik maksimal 2048 karakter.';
  if (form.version.trim() && !/^v\d+$/.test(form.version.trim())) {
    errors.version = 'Versi memakai format v diikuti angka, misalnya v1.';
  }
  if (form.quotaBytes.trim()) {
    const quota = Number(form.quotaBytes.trim());
    if (!Number.isInteger(quota) || quota < 0) {
      errors.quotaBytes = 'Batas penyimpanan harus berupa angka bulat yang tidak negatif.';
    }
  }
  const credErrors: Record<number, string> = {};
  form.credentials.forEach((entry, index) => {
    if (entry.key.trim() && !entry.value.trim()) {
      credErrors[index] = 'Nilai kredensial wajib diisi.';
    }
    if (entry.value.length > 2048) {
      credErrors[index] = 'Nilai kredensial maksimal 2048 karakter.';
    }
  });
  if (Object.keys(credErrors).length) errors.credentials = credErrors;
  return errors;
}

export function validateStorageCreateForm(form: StorageCreateFormValues, allowedTypes: readonly string[]): StorageFieldErrors {
  const errors = validateCommon(form);
  if (!form.type || (allowedTypes.length > 0 && !allowedTypes.includes(form.type))) {
    errors.type = 'Pilih jenis penyimpanan yang tersedia.';
  }
  return errors;
}

export function validateStorageUpdateForm(form: StorageFormValues): StorageFieldErrors {
  return validateCommon(form);
}

/** Persis commonFields + type pada createSchema BE (strict). */
export function buildStoragePayload(form: StorageFormValues, type?: string): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (type) payload.type = type;
  payload.name = form.name.trim();
  if (form.region.trim()) payload.region = form.region.trim();
  if (form.bucket.trim()) payload.bucket = form.bucket.trim();
  if (form.endpoint.trim()) payload.endpoint = form.endpoint.trim();
  if (form.publicUrl.trim()) payload.publicUrl = form.publicUrl.trim();
  if (form.quotaBytes.trim()) payload.quotaBytes = Number(form.quotaBytes.trim());
  if (form.version.trim()) payload.version = form.version.trim();
  const credentials: Record<string, string> = {};
  for (const entry of form.credentials) {
    const key = entry.key.trim();
    if (key && entry.value) credentials[key] = entry.value;
  }
  if (Object.keys(credentials).length) payload.credentials = credentials;
  return payload;
}

export function buildCreateStoragePayload(form: StorageCreateFormValues): Record<string, unknown> {
  return buildStoragePayload(form, form.type);
}

export function buildUpdateStoragePayload(form: StorageFormValues): Record<string, unknown> {
  return buildStoragePayload(form);
}

/** Persis defaultFolderSchema BE: {folderId} (nullable optional). */
export function buildSetDefaultFolderBody(folderId: string | null): { folderId: string | null } {
  return { folderId };
}

/** 402 BYO_STORAGE khusus non-LOCAL, 403 storage-config:manage, 400 LOCAL/mounted. */
export function mapStorageError(
  err: unknown,
  fallback: string,
  action: 'read' | 'create' | 'update' | 'delete' | 'folder' = 'read',
): string {
  if (err instanceof ApiError) {
    if (err.status === 402) {
      return 'Penyimpanan eksternal memerlukan langganan yang mencakup penyimpanan sendiri. Periksa halaman langganan organisasi.';
    }
    if (err.status === 403) {
      return 'Anda tidak memiliki izin untuk mengelola pengaturan penyimpanan ini.';
    }
    if (err.status === 404) {
      return 'Konfigurasi penyimpanan tidak ditemukan atau telah dihapus.';
    }
    if (err.status === 409) {
      return 'Kredensial akun ini sudah terkonfigurasi di organisasi.';
    }
    if (err.status === 400) {
      if (action === 'delete') {
        return 'Penyimpanan lokal dan penyimpanan yang masih terpasang tidak dapat dihapus.';
      }
      if (action === 'folder') {
        return 'Folder tidak ditemukan di organisasi ini. Pilih folder lain lalu coba lagi.';
      }
      return 'Periksa kembali isian konfigurasi penyimpanan, lalu coba lagi.';
    }
  }
  return fallback;
}

export const storageSettingsApi = {
  adapters: () => apiRequest<unknown>('/settings/storage/adapters').then(normalizeStorageAdapters),
  list: () => apiRequest<unknown>('/settings/storage').then(normalizeStorageConfigs),
  get: (id: string) =>
    apiRequest<unknown>(`/settings/storage/${encodeURIComponent(id)}`).then((data) =>
      normalizeStorageConfig((record(data) || {}).config),
    ),
  create: (body: Record<string, unknown>) =>
    apiRequest<unknown>('/settings/storage', { method: 'POST', body }).then((data) =>
      normalizeStorageConfig((record(data) || {}).config),
    ),
  update: (id: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/settings/storage/${encodeURIComponent(id)}`, { method: 'PUT', body }).then((data) =>
      normalizeStorageConfig((record(data) || {}).config),
    ),
  remove: (id: string) =>
    apiRequest<unknown>(`/settings/storage/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setDefaultFolder: (id: string, folderId: string | null) =>
    apiRequest<unknown>(`/settings/storage/${encodeURIComponent(id)}/set-default-folder`, {
      method: 'POST',
      body: buildSetDefaultFolderBody(folderId),
    }).then((data) => normalizeStorageConfig((record(data) || {}).config)),
};
