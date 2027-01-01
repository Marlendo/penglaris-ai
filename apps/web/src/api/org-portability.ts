import { ApiError, apiRequest } from './client';

/** Copy jujur: hanya riwayat, tanpa pembuatan/unduhan arsip. */
export const DATA_EXPORT_HONEST_COPY =
  'Halaman ini hanya menampilkan riwayat ekspor organisasi. Pembuatan dan pengunduhan arsip belum tersedia.';

export const EXPORT_ERROR_GENERIC_COPY = 'Ekspor ini gagal diselesaikan.';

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

const STATUS_LABELS: Record<string, string> = {
  pending: 'Menunggu',
  processing: 'Sedang diproses',
  completed: 'Selesai',
  failed: 'Gagal',
  expired: 'Kedaluwarsa',
};

const KIND_LABELS: Record<string, string> = {
  export: 'Ekspor data organisasi',
  full: 'Ekspor lengkap',
};

function humanize(value: string): string {
  const words = value.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[-_\s]+/).filter(Boolean);
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ') || 'Tidak diketahui';
}

export function jobStatusLabel(status: string): string {
  return STATUS_LABELS[status] || humanize(status);
}

export function jobKindLabel(kind: string): string {
  return KIND_LABELS[kind] || humanize(kind);
}

export interface ExportJobItem {
  id: string;
  kindLabel: string;
  statusLabel: string;
  hasArchiveChecksum: boolean;
  errorLabel: string | null;
  expiresAtLabel: string | null;
  createdAtLabel: string | null;
  updatedAtLabel: string | null;
}

/** Whitelist BE: tanpa progress, spoolPath, archiveKeyCiphertext, ownerId, organizationId. */
export function normalizeExportJob(payload: unknown): ExportJobItem | null {
  const r = record(payload);
  if (!r || typeof r.id !== 'string') return null;
  return {
    id: r.id,
    kindLabel: jobKindLabel(typeof r.kind === 'string' ? r.kind : ''),
    statusLabel: jobStatusLabel(typeof r.status === 'string' ? r.status : ''),
    hasArchiveChecksum: typeof r.archiveSha256 === 'string' && r.archiveSha256.trim().length > 0,
    // Pesan error BE apa adanya tidak pernah dirender.
    errorLabel: typeof r.error === 'string' && r.error.trim() ? EXPORT_ERROR_GENERIC_COPY : null,
    expiresAtLabel: dateLabel(r.expiresAt),
    createdAtLabel: dateLabel(r.createdAt),
    updatedAtLabel: dateLabel(r.updatedAt),
  };
}

export function mapPortabilityError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 403) {
      return 'Hanya pemilik organisasi dengan izin pengelolaan organisasi yang dapat melihat riwayat ekspor ini.';
    }
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk melihat riwayat ekspor.';
    if (err.status === 404) return 'Ekspor tidak ditemukan atau bukan milik organisasi ini.';
    if (err.status === 400) return 'Permintaan tidak dapat diproses. Coba lagi.';
  }
  return fallback;
}

export const portabilityApi = {
  listJobs: () => apiRequest<unknown>('/org-portability/jobs').then((payload) =>
    (Array.isArray(payload) ? payload : []).map(normalizeExportJob).filter((j): j is ExportJobItem => j !== null),
  ),
  getJob: (id: string) =>
    apiRequest<unknown>(`/org-portability/jobs/${encodeURIComponent(id)}`).then(normalizeExportJob),
};
