import { ApiError, apiRequest } from './client';
import { toProxiedPreviewUrl } from './designs';

/** Copy jujur: read-only, tanpa pembuatan/render batch. */
export const DESIGN_BATCHES_HONEST_COPY =
  'Batch ditampilkan dari riwayat tersimpan. Pembuatan dan render batch belum tersedia.';

export const DESIGN_BATCH_PAGE_LIMIT = 12;

export interface DesignBatchCard {
  id: string;
  name: string;
  sourceName: string | null;
  count: number;
  previewSrc: string | null;
  updatedAtLabel: string;
}

export interface DesignBatchDesign {
  id: string;
  name: string;
  previewSrc: string | null;
  updatedAtLabel: string;
}

export interface DesignBatchDetail extends Omit<DesignBatchCard, 'count'> {
  designs: DesignBatchDesign[];
}

export interface DesignBatchListPage {
  batches: DesignBatchCard[];
  total: number;
  page: number;
  limit: number;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function dateLabel(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Tanggal tidak tersedia'
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/** `previewUrl` BE = `files.path`; konversi lewat helper existing ke URL konten/proksi. */
export function normalizeBatchCard(raw: unknown): DesignBatchCard | null {
  const r = record(raw);
  if (!r || typeof r.id !== 'string') return null;
  return {
    id: r.id,
    name: typeof r.name === 'string' && r.name.trim() ? r.name : 'Batch tanpa nama',
    sourceName: typeof r.sourceName === 'string' && r.sourceName.trim() ? r.sourceName : null,
    count: typeof r.count === 'number' && Number.isFinite(r.count) && r.count > 0
      ? Math.floor(r.count)
      : 0,
    previewSrc: toProxiedPreviewUrl(r.previewUrl),
    updatedAtLabel: dateLabel(r.updatedAt),
  };
}

export function normalizeBatchDetail(raw: unknown): DesignBatchDetail | null {
  const r = record(raw);
  if (!r || typeof r.id !== 'string') return null;
  const list = Array.isArray(r.designs) ? r.designs : [];
  return {
    id: r.id,
    name: typeof r.name === 'string' && r.name.trim() ? r.name : 'Batch tanpa nama',
    sourceName: typeof r.sourceName === 'string' && r.sourceName.trim() ? r.sourceName : null,
    previewSrc: null,
    updatedAtLabel: dateLabel(r.updatedAt),
    designs: list.flatMap((item): DesignBatchDesign[] => {
      const d = record(item);
      if (!d || typeof d.id !== 'string') return [];
      return [{
        id: d.id,
        name: typeof d.name === 'string' && d.name.trim() ? d.name : 'Desain tanpa nama',
        previewSrc: toProxiedPreviewUrl(d.previewUrl),
        updatedAtLabel: dateLabel(d.updatedAt),
      }];
    }),
  };
}

export function mapDesignBatchError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 402) return 'Langganan aktif diperlukan untuk melihat riwayat batch desain.';
    if (err.status === 403) return 'Anda tidak memiliki izin untuk membaca batch desain organisasi ini.';
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk melihat batch desain.';
    if (err.status === 404) return 'Batch desain tidak ditemukan atau bukan milik organisasi ini.';
  }
  return fallback;
}

export const designBatchesApi = {
  list: (page = 1, limit = DESIGN_BATCH_PAGE_LIMIT) =>
    apiRequest<unknown>(`/media/designs/batches?${new URLSearchParams({ page: String(page), limit: String(limit) })}`)
      .then((payload): DesignBatchListPage => {
        const r = record(payload);
        const list = r && Array.isArray(r.batches) ? r.batches : [];
        return {
          batches: list.map(normalizeBatchCard).filter((b): b is DesignBatchCard => b !== null),
          total: r && typeof r.total === 'number' && Number.isFinite(r.total) ? Math.floor(r.total) : 0,
          page: r && typeof r.page === 'number' ? Math.floor(r.page) : page,
          limit: r && typeof r.limit === 'number' ? Math.floor(r.limit) : limit,
        };
      }),
  get: (id: string) =>
    apiRequest<unknown>(`/media/designs/batches/${encodeURIComponent(id)}`).then(normalizeBatchDetail),
};
