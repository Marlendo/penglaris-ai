import { apiRequest, ApiError } from './client';

/**
 * Kontrak aktual BE 4m (apps/api/src/routes/designs.ts + services/design-service.ts):
 * - GET /media/designs?page&limit&query&sort&group=root&campaignId&batchId
 *   → { designs, total, page, limit }
 * - POST /media/designs strict { name (1..200), doc (JSON object ≤1 MiB),
 *     width? (1..20000 int), height?, previewDataUrl?, previewFileId?, campaignId?, batchId? }
 *   → 201 { design }
 * - GET /media/designs/:id → { design }
 * - PATCH/PUT /media/designs/:id strict { name?, doc?, width?, height?, previewDataUrl?, previewFileId?, campaignId? }
 * - DELETE /media/designs/:id → { success:true } (soft-delete)
 * - GET /media/designs/:id/versions → { versions: [metadata TANPA doc] }
 * - POST /media/designs/:id/versions strict { name?, previewDataUrl? } → 201 { version }
 *
 * `previewUrl` BE berbentuk `/files/:id/content`; lewat proxy FE perlu prefiks `/api`.
 * RBAC media:* → 403, billing → 402, keduanya dipetakan lewat mapApiError/ApiError.
 */

export const DESIGN_NAME_MAX = 200;
export const DESIGN_DIMENSION_MIN = 1;
export const DESIGN_DIMENSION_MAX = 20_000;
export const DESIGN_LIST_LIMIT = 12;
export const DESIGN_VERSION_NAME_MAX = 200;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

export function humanDate(value: unknown, withTime = false): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' } : {}),
  }).format(date);
}

/** `previewUrl` dari BE adalah path root; proxy FE membutuhkan prefiks /api. */
export function toProxiedPreviewUrl(previewUrl: unknown): string | null {
  if (typeof previewUrl !== 'string' || !previewUrl) return null;
  if (/^https?:\/\//i.test(previewUrl)) return previewUrl;
  if (previewUrl.startsWith('/api/')) return previewUrl;
  if (previewUrl.startsWith('/')) return `/api${previewUrl}`;
  return null;
}

export interface DesignItem {
  id: string;
  name: string;
  width: number | null;
  height: number | null;
  hasPreview: boolean;
  previewUrl: string | null;
  previewDataUrl: string | null;
  updatedAtLabel: string;
  createdAtLabel: string;
}

export interface DesignDisplay {
  name: string;
  dimensionsLabel: string;
  hasPreview: boolean;
  previewUrl: string | null;
  previewDataUrl: string | null;
  updatedAtLabel: string;
  createdAtLabel: string;
}

/** `id` hanya untuk href/aksi; membuang doc, campaignId, batchId, mode, dan id internal lainnya. */
export function normalizeDesign(row: unknown): DesignItem | null {
  const r = record(row);
  if (!r || typeof r.id !== 'string' || typeof r.name !== 'string') return null;
  const previewUrl = toProxiedPreviewUrl(r.previewUrl);
  const previewDataUrl =
    typeof r.previewDataUrl === 'string' && r.previewDataUrl ? r.previewDataUrl : null;
  return {
    id: r.id,
    name: r.name,
    width: positiveInt(r.width),
    height: positiveInt(r.height),
    hasPreview: r.hasPreview === true && Boolean(previewUrl || previewDataUrl),
    previewUrl,
    previewDataUrl,
    updatedAtLabel: humanDate(r.updatedAt, true),
    createdAtLabel: humanDate(r.createdAt, true),
  };
}

export function toDesignDisplay(item: DesignItem): DesignDisplay {
  return {
    name: item.name,
    dimensionsLabel:
      item.width && item.height ? `${item.width} × ${item.height}` : 'Ukuran tidak tersedia',
    hasPreview: item.hasPreview,
    previewUrl: item.previewUrl,
    previewDataUrl: item.previewDataUrl,
    updatedAtLabel: item.updatedAtLabel,
    createdAtLabel: item.createdAtLabel,
  };
}

/** Sumber gambar untuk <img>: data URL atau path yang sudah berprefiks /api; null → placeholder jujur. */
export function designPreviewSrc(item: DesignItem): string | null {
  return item.previewDataUrl || item.previewUrl || null;
}

export interface DesignsListState {
  items: DesignItem[];
  total: number;
  page: number;
  limit: number;
}

export function normalizeDesignsList(payload: unknown): DesignsListState {
  const obj = record(payload) || {};
  const items = (Array.isArray(obj.designs) ? obj.designs : [])
    .map(normalizeDesign)
    .filter((d): d is DesignItem => d !== null);
  return {
    items,
    total: typeof obj.total === 'number' && Number.isFinite(obj.total) ? obj.total : items.length,
    page: positiveInt(obj.page) ?? 1,
    limit: positiveInt(obj.limit) ?? DESIGN_LIST_LIMIT,
  };
}

export interface DesignVersionDisplay {
  name: string;
  dateLabel: string;
  dimensionsLabel: string;
  hasPreview: boolean;
  previewSrc: string | null;
}

/** Metadata versi saja: doc tidak pernah diminta/ditampilkan, id dibuang. */
export function normalizeDesignVersion(row: unknown): DesignVersionDisplay | null {
  const r = record(row);
  if (!r) return null;
  const width = positiveInt(r.width);
  const height = positiveInt(r.height);
  const previewDataUrl =
    typeof r.previewDataUrl === 'string' && r.previewDataUrl ? r.previewDataUrl : null;
  const hasPreview = r.hasPreview === true && Boolean(previewDataUrl);
  return {
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : 'Versi tanpa nama',
    dateLabel: humanDate(r.createdAt, true),
    dimensionsLabel: width && height ? `${width} × ${height}` : 'Ukuran tidak tersedia',
    hasPreview,
    previewSrc: hasPreview ? previewDataUrl : null,
  };
}

export interface DesignFormValues {
  name: string;
  width: string;
  height: string;
}

export interface DesignFieldErrors {
  name?: string;
  width?: string;
  height?: string;
}

function parseDimension(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  if (!/^\d+$/.test(clean)) return NaN;
  return Number(clean);
}

export function validateDesignForm(values: DesignFormValues): {
  errors: DesignFieldErrors;
  payload?: { name: string; width?: number; height?: number };
} {
  const errors: DesignFieldErrors = {};
  const name = values.name.trim();
  if (!name) errors.name = 'Nama desain wajib diisi.';
  else if (name.length > DESIGN_NAME_MAX)
    errors.name = `Nama desain maksimal ${DESIGN_NAME_MAX} karakter.`;

  const payload: { name: string; width?: number; height?: number } = { name };
  for (const field of ['width', 'height'] as const) {
    const value = parseDimension(values[field]);
    if (Number.isNaN(value)) {
      errors[field] = `${field === 'width' ? 'Lebar' : 'Tinggi'} harus berupa bilangan bulat.`;
    } else if (
      value !== null &&
      (value < DESIGN_DIMENSION_MIN || value > DESIGN_DIMENSION_MAX)
    ) {
      errors[field] = `${field === 'width' ? 'Lebar' : 'Tinggi'} antara ${DESIGN_DIMENSION_MIN} sampai ${DESIGN_DIMENSION_MAX}.`;
    } else if (value !== null) {
      payload[field] = value;
    }
  }
  if (Object.keys(errors).length) return { errors };
  return { errors, payload };
}

/** Body create persis BE: doc object minimal {} (tanpa editor visual). */
export function buildCreateDesignPayload(payload: {
  name: string;
  width?: number;
  height?: number;
}): { name: string; doc: Record<string, unknown>; width?: number; height?: number } {
  return {
    name: payload.name,
    doc: {},
    ...(payload.width !== undefined ? { width: payload.width } : {}),
    ...(payload.height !== undefined ? { height: payload.height } : {}),
  };
}

export function validateVersionName(name: string): string | null {
  const clean = name.trim();
  if (clean.length > DESIGN_VERSION_NAME_MAX)
    return `Nama versi maksimal ${DESIGN_VERSION_NAME_MAX} karakter.`;
  return null;
}

export function mapDesignError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 403) {
    return 'Anda tidak memiliki izin untuk mengakses atau mengubah desain media ini.';
  }
  if (err instanceof ApiError && err.status === 402) {
    return 'Langganan organisasi belum mencakup fitur ini. Periksa halaman langganan untuk melanjutkan.';
  }
  return err instanceof ApiError ? err.message : fallback;
}

export interface DesignsListFilter {
  page: number;
  limit: number;
  query: string;
  sort: 'updated' | 'newest' | 'recent' | 'name';
}

export const designsApi = {
  list: (filter: DesignsListFilter) => {
    const params = new URLSearchParams({
      page: String(filter.page),
      limit: String(filter.limit),
      sort: filter.sort,
    });
    if (filter.query.trim()) params.set('query', filter.query.trim());
    return apiRequest<unknown>(`/media/designs?${params}`).then(normalizeDesignsList);
  },
  get: (id: string) =>
    apiRequest<unknown>(`/media/designs/${encodeURIComponent(id)}`).then((p) => {
      const obj = record(p) || {};
      return normalizeDesign(obj.design ?? p);
    }),
  create: (payload: { name: string; doc: Record<string, unknown>; width?: number; height?: number }) =>
    apiRequest<unknown>('/media/designs', { method: 'POST', body: payload }),
  patch: (
    id: string,
    payload: { name?: string; width?: number; height?: number },
  ) =>
    apiRequest<unknown>(`/media/designs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    }),
  remove: (id: string) =>
    apiRequest<unknown>(`/media/designs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listVersions: (id: string) =>
    apiRequest<unknown>(`/media/designs/${encodeURIComponent(id)}/versions`).then((p) => {
      const obj = record(p) || {};
      return (Array.isArray(obj.versions) ? obj.versions : [])
        .map(normalizeDesignVersion)
        .filter((v): v is DesignVersionDisplay => v !== null);
    }),
  createVersion: (id: string, name?: string) =>
    apiRequest<unknown>(`/media/designs/${encodeURIComponent(id)}/versions`, {
      method: 'POST',
      body: name ? { name } : {},
    }),
};
