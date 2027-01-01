import { ApiError, apiRequest } from './client';

export const STUDIO_CATALOG_HONEST_COPY =
  'Katalog hanya menampilkan studio yang tersedia datanya; studio tanpa metadata descriptor tidak ditampilkan.';
export const STUDIO_PARAMETERS_HONEST_COPY =
  'Parameter ini hanya katalog metadata. Studio belum dapat dijalankan dari sini.';

export const STUDIO_OPERATIONS = ['video', 'image', 'audio'] as const;
export type StudioOperation = (typeof STUDIO_OPERATIONS)[number];

export const STUDIO_OPERATION_LABELS: Record<StudioOperation, string> = {
  video: 'Video',
  image: 'Gambar',
  audio: 'Audio',
};

export interface StudioCatalogFilters {
  query: string;
  category: string;
  operation: '' | StudioOperation;
}

export const EMPTY_STUDIO_FILTERS: StudioCatalogFilters = {
  query: '', category: '', operation: '',
};

export interface StudioSummary {
  provider: string;
  displayName: string;
  mediaCategories: string[];
  tabCount: number;
}

export interface StudioFieldDescriptor {
  name: string;
  type: string;
}

export interface StudioTabDescriptor {
  key: string;
  operation: StudioOperation | '';
  model: string | null;
  fields: StudioFieldDescriptor[];
}

export interface StudioDetail extends Omit<StudioSummary, 'tabCount'> {
  tabs: StudioTabDescriptor[];
}

export interface StudioCatalogPage {
  studios: StudioSummary[];
  total: number;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

/** Hanya key strict `querySchema` BE: `query` (≤120), `category` (≤80), `operation` (video|image|audio). */
export function buildCatalogParams(filters: StudioCatalogFilters): string {
  const params = new URLSearchParams();
  const query = filters.query.trim().slice(0, 120);
  if (query) params.set('query', query);
  const category = filters.category.trim().slice(0, 80);
  if (category) params.set('category', category);
  if (STUDIO_OPERATIONS.includes(filters.operation as StudioOperation)) {
    params.set('operation', filters.operation);
  }
  return params.toString();
}

export function normalizeStudioSummary(raw: unknown): StudioSummary | null {
  const r = record(raw);
  if (!r || typeof r.provider !== 'string' || !r.provider) return null;
  const tabs = Array.isArray(r.tabs) ? r.tabs : [];
  return {
    provider: r.provider,
    displayName: cleanText(r.displayName) || 'Studio tanpa nama',
    mediaCategories: Array.isArray(r.mediaCategories)
      ? r.mediaCategories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    tabCount: tabs.length,
  };
}

/** Detail hanya membaca {name,type} field descriptor; label/required/default tidak ada di BE. */
export function normalizeStudioDetail(raw: unknown): StudioDetail | null {
  const r = record(raw);
  if (!r || typeof r.provider !== 'string' || !r.provider) return null;
  return {
    provider: r.provider,
    displayName: cleanText(r.displayName) || 'Studio tanpa nama',
    mediaCategories: Array.isArray(r.mediaCategories)
      ? r.mediaCategories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : [],
    tabs: (Array.isArray(r.tabs) ? r.tabs : []).flatMap((item): StudioTabDescriptor[] => {
      const t = record(item);
      if (!t || typeof t.key !== 'string') return [];
      return [{
        key: t.key,
        operation: STUDIO_OPERATIONS.includes(t.operation as StudioOperation)
          ? (t.operation as StudioOperation)
          : '',
        model: cleanText(t.model) || null,
        fields: (Array.isArray(t.fields) ? t.fields : []).flatMap((f): StudioFieldDescriptor[] => {
          const d = record(f);
          if (!d || typeof d.name !== 'string' || typeof d.type !== 'string') return [];
          return [{ name: d.name, type: d.type }];
        }),
      }];
    }),
  };
}

export function mapStudioCatalogError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk melihat katalog studio.';
    if (err.status === 404) return 'Studio tidak ditemukan di katalog ini.';
    if (err.status === 400) return 'Filter katalog tidak dapat diproses. Coba ubah pilihan Anda.';
  }
  return fallback;
}

export const studioCatalogApi = {
  list: (filters: StudioCatalogFilters = EMPTY_STUDIO_FILTERS) =>
    apiRequest<unknown>(`/media/studios/catalog${buildCatalogParams(filters) ? `?${buildCatalogParams(filters)}` : ''}`)
      .then((payload): StudioCatalogPage => {
        const r = record(payload);
        const list = r && Array.isArray(r.studios) ? r.studios : [];
        return {
          studios: list.map(normalizeStudioSummary).filter((s): s is StudioSummary => s !== null),
          total: r && typeof r.total === 'number' && Number.isFinite(r.total) ? Math.floor(r.total) : 0,
        };
      }),
  get: (id: string) =>
    apiRequest<unknown>(`/media/studios/catalog/${encodeURIComponent(id)}`).then(normalizeStudioDetail),
};
