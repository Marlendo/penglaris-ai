import { apiRequest, apiUpload, ApiError } from './client';

/**
 * Kontrak BE 4d (apps/api/src/routes/files.ts + file-service.ts + media-storage.ts):
 * - GET /files/limits → { maxBytes, maxFileSizeMb, allowedMimeTypes }
 * - GET /files?page&limit&search&folderId&type&sort&order → { files: [metadata] }
 * - POST /files multipart `file` (+ name?, folderId?) → { file: metadata }
 * - PATCH /files/:id → { content?, title?, description?, tags? } ...
 * Metadata TIDAK memuat `path` server; URL pratinjau/unduh = /api/files/:id/content.
 */
export interface FileMetadata {
  id: string;
  name: string;
  originalName?: string;
  type: string;
  fileSize: number;
  folderId?: string | null;
  mimeType?: string | null;
  checksumSha256?: string | null;
  description?: string | null;
  tags?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface FileLimits {
  maxBytes: number;
  maxFileSizeMb: number;
  allowedMimeTypes: string[];
}

/** Bentuk aman untuk tampilan: tanpa id mentah, path server, atau checksum. */
export interface FileDisplay {
  name: string;
  sizeLabel: string;
  dateLabel: string;
  typeLabel: string;
  mimeType: string;
  folderId: string | null;
  isImage: boolean;
  isVideo: boolean;
  contentUrl: string;
}

export const FILE_TYPE_LABELS = {
  image: 'Gambar',
  video: 'Video',
  audio: 'Audio',
  document: 'Dokumen',
  other: 'Berkas',
} as const;

export function formatFileBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  const rounded = value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${units[index]}`;
}

export function formatFileDate(value: string | undefined): string {
  if (!value) return 'Tanggal tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(date);
}

export function fileKind(mimeType: string): keyof typeof FILE_TYPE_LABELS {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType.startsWith('application/') || mimeType.startsWith('text/')) return 'document';
  return 'other';
}

/** URL relatif ke endpoint konten BE — bukan path server. */
export function fileContentUrl(id: string): string {
  return `/api/files/${encodeURIComponent(id)}/content`;
}

/** Memastikan metadata yang dipakai UI tidak membawa path/checksum. */
export function normalizeFile(raw: unknown): FileMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string' || typeof r.fileSize !== 'number') return null;
  const mimeType =
    typeof r.mimeType === 'string' && r.mimeType.trim()
      ? r.mimeType.trim()
      : typeof r.type === 'string'
        ? r.type.trim()
        : 'application/octet-stream';
  return {
    id: typeof r.id === 'string' ? r.id : '',
    name: r.name,
    ...(typeof r.originalName === 'string' ? { originalName: r.originalName } : {}),
    type: typeof r.type === 'string' ? r.type : mimeType,
    fileSize: r.fileSize,
    ...(r.folderId === null || typeof r.folderId === 'string' ? { folderId: r.folderId } : {}),
    mimeType,
    ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
    ...(typeof r.updatedAt === 'string' ? { updatedAt: r.updatedAt } : {}),
  };
}

export function normalizeFiles(payload: unknown): FileMetadata[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const data = obj && !Array.isArray(obj.files) && obj.data ? obj.data : payload;
  const container = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  const list = Array.isArray(data)
    ? data
    : container && Array.isArray(container.files)
      ? container.files
      : [];
  return list.map(normalizeFile).filter((f): f is FileMetadata => f !== null);
}

export function toFileDisplay(file: FileMetadata): FileDisplay {
  const mimeType = file.mimeType || file.type || 'application/octet-stream';
  const kind = fileKind(mimeType);
  return {
    name: file.name,
    sizeLabel: formatFileBytes(file.fileSize),
    dateLabel: formatFileDate(file.createdAt || file.updatedAt),
    typeLabel: FILE_TYPE_LABELS[kind],
    mimeType,
    folderId: file.folderId ?? null,
    isImage: kind === 'image',
    isVideo: kind === 'video',
    contentUrl: file.id ? fileContentUrl(file.id) : '',
  };
}

/** Validasi client mengikuti GET /files/limits sebelum mengirim multipart. */
export function validateUploadFile(
  file: Pick<File, 'name' | 'size' | 'type'>,
  limits: FileLimits,
): string | null {
  if (!file.name.trim()) return 'Nama berkas tidak terbaca. Pilih berkas lain.';
  if (file.size <= 0) return 'Berkas kosong tidak dapat diunggah.';
  if (file.size > limits.maxBytes) {
    return `Ukuran berkas melebihi batas ${formatFileBytes(limits.maxBytes)}. Pilih berkas yang lebih kecil.`;
  }
  const mime = (file.type || '').split(';')[0].trim().toLowerCase();
  if (!mime || !limits.allowedMimeTypes.includes(mime)) {
    return 'Jenis berkas ini tidak didukung. Pilih gambar, video, audio, atau dokumen yang diizinkan.';
  }
  return null;
}

export interface ListFilesParams {
  page?: number;
  limit?: number;
  search?: string;
  folderId?: string | null;
  type?: string;
  sort?: 'name' | 'size' | 'type' | 'createdAt';
  order?: 'asc' | 'desc';
}

function listQuery(params: ListFilesParams): string {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.limit) query.set('limit', String(params.limit));
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.folderId) query.set('folderId', params.folderId);
  if (params.type) query.set('type', params.type);
  if (params.sort) query.set('sort', params.sort);
  if (params.order) query.set('order', params.order);
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

export const fileApi = {
  list: (params: ListFilesParams = {}) =>
    apiRequest<unknown>(`/files${listQuery(params)}`).then(normalizeFiles),
  limits: () =>
    apiRequest<unknown>('/files/limits').then((data) => {
      const obj = (data || {}) as Record<string, unknown>;
      return {
        maxBytes: typeof obj.maxBytes === 'number' ? obj.maxBytes : 25 * 1024 * 1024,
        maxFileSizeMb: typeof obj.maxFileSizeMb === 'number' ? obj.maxFileSizeMb : 25,
        allowedMimeTypes: Array.isArray(obj.allowedMimeTypes)
          ? obj.allowedMimeTypes.filter((v): v is string => typeof v === 'string')
          : [],
      } satisfies FileLimits;
    }),
  upload: (file: File, folderId: string | null) => {
    const body = new FormData();
    body.append('file', file, file.name);
    if (folderId) body.append('folderId', folderId);
    return apiUpload<unknown>('/files', body).then((data) => {
      const obj = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
      return normalizeFile(obj && 'file' in obj ? obj.file : data);
    });
  },
  patch: (id: string, body: { name?: string; folderId?: string | null }) =>
    apiRequest<unknown>(`/files/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  remove: (id: string) =>
    apiRequest<unknown>(`/files/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Opsi gambar untuk picker: `id` hanya value, `name` label tampilan. */
  listImageOptions: () =>
    apiRequest<unknown>('/files?type=image&limit=50').then((payload) => {
      const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
      const list = Array.isArray(payload)
        ? payload
        : obj && Array.isArray(obj.files)
          ? obj.files
          : [];
      return list.flatMap((row): Array<{ id: string; name: string }> => {
        const r = row && typeof row === 'object' ? (row as Record<string, unknown>) : null;
        if (!r || typeof r.id !== 'string' || !r.id.trim()) return [];
        const name = typeof r.name === 'string' && r.name.trim() ? r.name : 'Gambar';
        return [{ id: r.id, name }];
      });
    }),
};

/** Pesan field untuk error PATCH berkas tanpa pesan backend mentah. */
export function mapFileFieldError(error: ApiError): { name?: string } | null {
  if (error.code === 'VALIDATION_ERROR' && error.status === 400) {
    return { name: error.message };
  }
  return null;
}
