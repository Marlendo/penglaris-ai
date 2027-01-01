import { ApiError, apiRequest } from './client';

export type StockKind = 'photos' | 'videos' | 'vectors' | 'stickers' | 'icons' | 'audio';
export type StockOrientation = 'landscape' | 'portrait' | 'squarish';
export type StockColor =
  | 'black_and_white' | 'black' | 'white' | 'gray' | 'red'
  | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'brown';
export type StockSize = 'small' | 'medium' | 'large';

export interface StockFilters {
  query: string;
  page: number;
  orientation: StockOrientation | '';
  color: StockColor | '';
  size: StockSize | '';
}

export const EMPTY_STOCK_FILTERS: StockFilters = {
  query: '', page: 1, orientation: '', color: '', size: '',
};

export const STOCK_SOURCES = ['unsplash', 'pexels', 'pixabay', 'giphy', 'iconify', 'jamendo'] as const;
export type StockSource = (typeof STOCK_SOURCES)[number];

/** Sumber default per tab mengikuti pasangan penyedia 4ad/4ai. */
export const STOCK_KIND_SOURCE: Record<StockKind, StockSource> = {
  photos: 'unsplash',
  videos: 'pexels',
  vectors: 'pixabay',
  stickers: 'giphy',
  icons: 'iconify',
  audio: 'jamendo',
};

/** Hanya field yang memang masuk whitelist BE; downloadUrl/mp4Url/authorUrl tidak disimpan. */
export interface StockCard {
  id: string;
  imageSrc: string | null;
  audioSrc: string | null;
  /** URL aset penuh dari field `url` BE (bukan thumbUrl) untuk POST /media/stock/import. */
  importUrl: string | null;
  importSource: StockSource | null;
  defaultName: string;
  title: string | null;
  credit: string | null;
  license: string | null;
  attributionLabel: string | null;
  duration: number | null;
  hasRelated: boolean;
}

export interface StockSearchResult {
  status: 'loading' | 'unconfigured' | 'empty' | 'error' | 'ready';
  cards: StockCard[];
  page: number;
  totalPages: number;
  error: string | null;
}

export const STOCK_UNCONFIGURED_COPY = 'Penyedia stok ini belum dikonfigurasi di server.';
export const STOCK_EMPTY_COPY = 'Tidak ada hasil untuk pencarian ini.';
export const STOCK_UNAVAILABLE_COPY = 'Layanan stok sementara tidak tersedia. Coba lagi nanti.';

export const STOCK_KIND_LABELS: Record<StockKind, string> = {
  photos: 'Foto',
  videos: 'Video',
  vectors: 'Vektor',
  stickers: 'Stiker',
  icons: 'Ikon',
  audio: 'Audio',
};

const ORIENTATIONS: readonly string[] = ['landscape', 'portrait', 'squarish'];
const COLORS: readonly string[] = [
  'black_and_white', 'black', 'white', 'gray', 'red',
  'orange', 'yellow', 'green', 'blue', 'purple', 'brown',
];
const SIZES: readonly string[] = ['small', 'medium', 'large'];

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : null;
}

function attributionLabel(value: unknown): string | null {
  const attr = record(value);
  const provider = text(attr?.provider);
  return provider ? `Sumber: ${provider}` : null;
}

/** Parameter persis `photosQuery`/`videosQuery`/`vectorsQuery`/`simpleQuery` BE (strict). */
export function buildStockParams(kind: StockKind, filters: StockFilters): string {
  const params = new URLSearchParams();
  const query = filters.query.trim().slice(0, 200);
  if (query) params.set('query', query);
  const page = Number.isInteger(filters.page) && filters.page > 0 && filters.page <= 999
    ? filters.page
    : 1;
  params.set('page', String(page));
  if ((kind === 'photos' || kind === 'videos' || kind === 'vectors') &&
      ORIENTATIONS.includes(filters.orientation)) {
    params.set('orientation', filters.orientation);
  }
  if ((kind === 'photos' || kind === 'vectors') && COLORS.includes(filters.color)) {
    params.set('color', filters.color);
  }
  if (kind === 'videos' && SIZES.includes(filters.size)) {
    params.set('size', filters.size);
  }
  return params.toString();
}

/** Whitelist kartu untuk tampilan; field selain whitelist BE tidak pernah dibaca atau dirender. */
export function normalizeStockCard(raw: unknown, kind: StockKind): StockCard | null {
  const r = record(raw);
  if (!r || typeof r.id !== 'string' || !r.id) return null;
  const thumbUrl = text(r.thumbUrl);
  const url = text(r.url);
  const name = text(r.name);
  const description = text(r.description);
  const author = text(r.author);
  const license = text(r.license);
  const source = STOCK_SOURCES.includes(r.source as StockSource)
    ? (r.source as StockSource)
    : STOCK_KIND_SOURCE[kind];
  const importUrl = url && /^https:\/\//i.test(url) && url.length <= 4096 ? url : null;
  const metaName = name || description || author;
  return {
    id: r.id,
    imageSrc: kind === 'audio' ? null : (thumbUrl || (kind === 'icons' ? url : null)),
    audioSrc: kind === 'audio' ? url : null,
    importUrl,
    importSource: importUrl ? source : null,
    defaultName: (metaName || STOCK_KIND_LABELS[kind]).slice(0, 200),
    title: kind === 'audio' ? (name || description) : description,
    credit: author,
    license,
    attributionLabel: attributionLabel(r.attribution),
    duration: positiveInt(r.duration),
    hasRelated: (kind === 'photos' || kind === 'videos') && Boolean(r.id),
  };
}

export function mapStockError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 402) return 'Langganan aktif diperlukan untuk menjelajahi pustaka stok.';
    if (err.status === 403) return 'Anda tidak memiliki izin untuk membaca pustaka stok organisasi ini.';
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk menjelajahi pustaka stok.';
    if (err.status === 502 || err.status >= 500) return STOCK_UNAVAILABLE_COPY;
    if (err.status === 400) return 'Parameter pencarian tidak valid. Coba ubah kata kunci atau filter.';
  }
  return 'Pencarian stok belum dapat dimuat. Coba lagi.';
}

function searchStateFromPayload(payload: unknown, kind: StockKind, page: number): StockSearchResult {
  const r = record(payload);
  if (!r) return { status: 'error', cards: [], page, totalPages: 0, error: STOCK_UNAVAILABLE_COPY };
  if (r.configured === false) {
    return { status: 'unconfigured', cards: [], page, totalPages: 0, error: null };
  }
  // `error` dari BE tidak pernah dirender mentah; dipetakan ke pesan generik.
  if (text(r.error)) {
    return { status: 'error', cards: [], page: 1, totalPages: 0, error: STOCK_UNAVAILABLE_COPY };
  }
  const list = Array.isArray(r.results) ? r.results : [];
  const cards = list.map((item) => normalizeStockCard(item, kind)).filter((c): c is StockCard => c !== null);
  const totalPages = positiveInt(r.totalPages) || 0;
  return {
    status: cards.length ? 'ready' : 'empty',
    cards,
    page: positiveInt(r.page) || page,
    totalPages,
    error: null,
  };
}

export const stockMediaApi = {
  search: (kind: StockKind, filters: StockFilters) =>
    apiRequest<unknown>(`/media/stock/${kind}?${buildStockParams(kind, filters)}`)
      .then((payload) => searchStateFromPayload(payload, kind, filters.page)),
  related: (kind: 'photos' | 'videos', id: string) =>
    apiRequest<unknown>(`/media/stock/${kind}/${encodeURIComponent(id)}/related`)
      .then((payload) =>
        (Array.isArray(payload) ? payload : [])
          .map((item) => normalizeStockCard(item, kind))
          .filter((c): c is StockCard => c !== null),
      ),
};
