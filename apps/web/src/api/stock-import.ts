import { ApiError, apiRequest } from './client';
import { STOCK_SOURCES, type StockSource } from './stock-media';

export const STOCK_IMPORT_HONEST_COPY =
  'Aset disalin ke pustaka media organisasi Anda. Impor dilakukan satu aset per kali.';

/** BE memakai satu code VALIDATION_ERROR untuk host/ukuran/MIME → satu pesan aman gabungan. */
export const STOCK_IMPORT_400_COPY =
  'Aset ini tidak dapat diimpor: alamat sumber tidak diizinkan, ukuran melebihi batas, atau tipe berkas tidak didukung.';
export const STOCK_IMPORT_402_COPY = 'Langganan aktif diperlukan untuk mengimpor aset stok.';
export const STOCK_IMPORT_403_COPY =
  'Anda tidak memiliki izin untuk menambahkan aset ke pustaka media organisasi ini.';
export const STOCK_IMPORT_502_COPY = 'Layanan stok sementara tidak tersedia. Coba lagi nanti.';

const FOLDER_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export interface StockImportBody {
  url: string;
  source: StockSource;
  name?: string;
  folderId?: string;
}

/** Body strict `bodySchema` BE: {url, source, name?, folderId?}. */
export function buildStockImportBody(input: {
  url: string | null;
  source: StockSource | null;
  name?: string;
  folderId?: string;
}): StockImportBody | null {
  const url = typeof input.url === 'string' && input.url.length <= 4096 && /^https:\/\//i.test(input.url)
    ? input.url
    : null;
  if (!url || !input.source || !STOCK_SOURCES.includes(input.source)) return null;
  const name = input.name?.trim().slice(0, 200);
  const folderId = input.folderId?.trim();
  return {
    url,
    source: input.source,
    ...(name ? { name } : {}),
    ...(folderId && FOLDER_ID_RE.test(folderId) ? { folderId } : {}),
  };
}

export function mapStockImportError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 400) return STOCK_IMPORT_400_COPY;
    if (err.status === 402) return STOCK_IMPORT_402_COPY;
    if (err.status === 403) return STOCK_IMPORT_403_COPY;
    if (err.status === 502 || err.status >= 500) return STOCK_IMPORT_502_COPY;
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk mengimpor aset.';
  }
  return 'Aset belum dapat diimpor. Coba lagi.';
}

export const stockImportApi = {
  /** Respons 201 berisi file library; hanya status sukses yang disimpan FE (tanpa path/URL internal). */
  importOne: (body: StockImportBody) =>
    apiRequest<unknown>('/media/stock/import', { method: 'POST', body }).then(() => ({ imported: true as const })),
};
