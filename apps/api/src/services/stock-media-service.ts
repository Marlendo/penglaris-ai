import { AppError } from '@penglaris/domain';
import { safeFetch, webhookTimeoutMs, type ResolveImpl } from '../lib/safe-fetch';
import { SafeFetchError } from '../lib/safe-fetch-errors';

/**
 * Cap baca JSON hasil pencarian stok: 2 MiB (legacy tidak membatasi ukuran
 * body; batas ini mencegah respons provider besar menghabiskan memori).
 * Timeout memakai `webhookTimeoutMs(env)` (default 10 detik).
 * `allowLoopbackHttp` TIDAK pernah diaktifkan.
 */
export const STOCK_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const STOCK_UNAVAILABLE = 'Layanan stok sementara tidak tersedia.';
const UNSPLASH_CONTENT_FILTER = 'high';

export interface StockDeps {
  env?: NodeJS.ProcessEnv;
  /** Hanya untuk unit test injeksi; produksi tidak pernah mengisi ini. */
  fetchImpl?: typeof fetch;
  resolveImpl?: ResolveImpl;
}

export interface StockItemBase {
  id: string;
  url: string;
  thumbUrl: string;
  description: string | null;
  author: string;
  authorUrl: string;
  sourceUrl: string;
  source: string;
  width: number;
  height: number;
  attribution?: Record<string, unknown>;
}

export interface StockPhotoItem extends StockItemBase {
  color: string | null;
}

export type StockVectorItem = StockItemBase;

export interface StockVideoItem extends StockItemBase {
  duration: number;
}

export interface StockStickerItem extends StockItemBase {
  mp4Url?: string;
  isSticker: true;
}

export interface StockIconItem extends StockItemBase {
  prefix: string;
  iconName: string;
  license: string;
  licenseUrl?: string;
}

export interface StockAudioItem {
  id: string;
  url: string;
  downloadUrl?: string;
  name: string;
  duration: number;
  author: string;
  source?: string;
}

export interface StockSearchResponse<T> {
  results: T[];
  page: number;
  totalPages: number;
  configured: boolean;
  source?: string;
  error?: string;
}

const BASE_KEYS = [
  'id', 'url', 'thumbUrl', 'description', 'author', 'authorUrl',
  'sourceUrl', 'source', 'width', 'height',
] as const;

/** Whitelist eksplisit: tidak pernah meneruskan body mentah provider. */
function whitelist<T extends object>(
  raw: Record<string, unknown>,
  extraKeys: readonly string[],
): T {
  const out: Record<string, unknown> = {};
  for (const key of [...BASE_KEYS, ...extraKeys]) {
    if (key in raw && raw[key] !== undefined) out[key] = raw[key];
  }
  return out as T;
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
function nullableStr(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * Port read-only 6 browser stok gratis + related (phase 4ad), berbasis
 * `stock-media.service.ts` & `stock-media.controller.ts` lama.
 *
 * Kredensial: ENUM server platform `UNSPLASH_ACCESS_KEY`, `PEXELS_API_KEY`,
 * `PIXABAY_API_KEY`, `GIPHY_API_KEY`, `JAMENDO_CLIENT_ID` (Iconify tanpa key).
 * Ini pengecualian yang terbaca di `AGENTS.md` ("Free stock providers …
 * intentionally outside versioning — no stored config row") dan
 * `agents/providers/media.md:199-201`; BUKAN env fallback untuk domain
 * berbayar/AI. Kunci tidak pernah dikembalikan ke respons/log.
 *
 * Tidak ada content-pack resolution (kernel/billing pack ditunda), Redis cache,
 * download/import aset, atau favorit.
 */
export class StockMediaService {
  constructor(private readonly deps: StockDeps = {}) {}

  private env(): NodeJS.ProcessEnv {
    return this.deps.env ?? process.env;
  }

  private async callJson(
    url: string,
    headers?: Record<string, string>,
  ): Promise<{ ok: true; data: any } | { ok: false }> {
    const env = this.env();
    try {
      const res = await safeFetch(
        url,
        {
          headers,
          timeoutMs: webhookTimeoutMs(env),
          maxBytes: STOCK_MAX_RESPONSE_BYTES,
        },
        {
          env,
          ...(this.deps.fetchImpl ? { fetchImpl: this.deps.fetchImpl } : {}),
          ...(this.deps.resolveImpl ? { resolveImpl: this.deps.resolveImpl } : {}),
        },
      );
      if (!res.ok) return { ok: false };
      const data = await res.json();
      return { ok: true, data };
    } catch (err) {
      // SafeFetchError → 502 envelope generik tanpa cause/detail internal.
      if (err instanceof SafeFetchError) {
        throw new AppError(502, 'INTERNAL_ERROR', STOCK_UNAVAILABLE);
      }
      // Parse/body error → error field generik pada envelope sukses (kontrak FE).
      return { ok: false };
    }
  }

  private failed<T>(page: number, source: string): StockSearchResponse<T> {
    return { results: [], page, totalPages: 0, configured: true, source, error: STOCK_UNAVAILABLE };
  }

  private notConfigured<T>(page: number, source: string): StockSearchResponse<T> {
    return { results: [], page, totalPages: 0, configured: false, source };
  }

  /** Unsplash (server-side `Client-ID`). Tanpa `downloadLocation` ber-token. */
  async searchPhotos(
    query: string,
    page: number,
    orientation?: string,
    color?: string,
  ): Promise<StockSearchResponse<StockPhotoItem>> {
    const key = this.env().UNSPLASH_ACCESS_KEY;
    if (!key) return this.notConfigured(page, 'unsplash');
    const params = new URLSearchParams({ page: String(page), per_page: '20' });
    if (query) params.set('query', query);
    if (orientation) params.set('orientation', orientation);
    if (color) params.set('color', color);
    if (query) params.set('content_filter', UNSPLASH_CONTENT_FILTER);

    const endpoint = query
      ? `https://api.unsplash.com/search/photos?${params}`
      : `https://api.unsplash.com/photos?${params}`;
    const out = await this.callJson(endpoint, { Authorization: `Client-ID ${key}` });
    if (!out.ok) return this.failed(page, 'unsplash');
    const list: any[] = Array.isArray(out.data) ? out.data : Array.isArray(out.data?.results) ? out.data.results : [];
    const results = list.map((p) => whitelist<StockPhotoItem>({
      id: typeof p?.id === 'string' ? p.id : '',
      url: p?.urls?.regular || p?.urls?.full || '',
      thumbUrl: p?.urls?.thumb || p?.urls?.small || '',
      description: nullableStr(p?.alt_description || p?.description),
      author: p?.user?.name || 'Unknown',
      authorUrl: p?.user?.links?.html || '',
      sourceUrl: p?.links?.html || '',
      source: 'unsplash',
      width: num(p?.width),
      height: num(p?.height),
      color: nullableStr(p?.color),
    }, ['color']));
    return {
      results,
      page,
      totalPages: Array.isArray(out.data) ? 100 : num(out.data?.total_pages),
      configured: true,
      source: 'unsplash',
    };
  }

  /** Unsplash related (read-only, whitelist sama). */
  async getRelatedPhotos(photoId: string): Promise<StockPhotoItem[]> {
    const key = this.env().UNSPLASH_ACCESS_KEY;
    if (!key) return [];
    const out = await this.callJson(
      `https://api.unsplash.com/photos/${encodeURIComponent(photoId)}/related`,
      { Authorization: `Client-ID ${key}` },
    );
    if (!out.ok) return [];
    const list: any[] = Array.isArray(out.data?.results) ? out.data.results : [];
    return list.map((p) => whitelist<StockPhotoItem>({
      id: typeof p?.id === 'string' ? p.id : '',
      url: p?.urls?.regular || p?.urls?.full || '',
      thumbUrl: p?.urls?.thumb || p?.urls?.small || '',
      description: nullableStr(p?.alt_description || p?.description),
      author: p?.user?.name || 'Unknown',
      authorUrl: p?.user?.links?.html || '',
      sourceUrl: p?.links?.html || '',
      source: 'unsplash',
      width: num(p?.width),
      height: num(p?.height),
      color: nullableStr(p?.color),
    }, ['color']));
  }

  /** Pexels videos. */
  async searchVideos(
    query: string,
    page: number,
    orientation?: string,
    size?: string,
  ): Promise<StockSearchResponse<StockVideoItem>> {
    const key = this.env().PEXELS_API_KEY;
    if (!key) return this.notConfigured(page, 'pexels');
    const params = new URLSearchParams({ page: String(page), per_page: '15' });
    if (query) params.set('query', query);
    if (orientation) params.set('orientation', orientation);
    if (size) params.set('size', size);
    const endpoint = query
      ? `https://api.pexels.com/videos/search?${params}`
      : `https://api.pexels.com/videos/popular?${params}`;
    const out = await this.callJson(endpoint, { Authorization: key });
    if (!out.ok) return this.failed(page, 'pexels');
    const list: any[] = Array.isArray(out.data?.videos) ? out.data.videos : [];
    const results = list.map((v) => {
      const hd = v?.video_files?.find((f: any) => f?.quality === 'hd') || v?.video_files?.[0];
      return whitelist<StockVideoItem>({
        id: String(v?.id ?? ''),
        url: hd?.link || '',
        thumbUrl: v?.image || '',
        description: nullableStr(v?.url),
        author: v?.user?.name || 'Unknown',
        authorUrl: v?.user?.url || '',
        sourceUrl: v?.url || '',
        source: 'pexels',
        width: num(v?.width),
        height: num(v?.height),
        duration: num(v?.duration),
      }, ['duration']);
    });
    return {
      results,
      page,
      totalPages: Math.ceil(num(out.data?.total_results) / 15),
      configured: true,
      source: 'pexels',
    };
  }

  /** Pexels related (read-only, mengikuti slug video legacy). */
  async getRelatedVideos(videoId: string): Promise<StockVideoItem[]> {
    const key = this.env().PEXELS_API_KEY;
    if (!key) return [];
    const out = await this.callJson(
      `https://api.pexels.com/videos/videos/${encodeURIComponent(videoId)}`,
      { Authorization: key },
    );
    if (!out.ok) return [];
    const slug = str(out.data?.url).replace(/\/+$/, '').split('/').pop()?.replace(/-\d+$/, '').replace(/-/g, ' ') || '';
    if (!slug) return [];
    const params = new URLSearchParams({ query: slug, page: '1', per_page: '15' });
    const next = await this.callJson(`https://api.pexels.com/videos/search?${params}`, { Authorization: key });
    if (!next.ok) return [];
    const list: any[] = Array.isArray(next.data?.videos) ? next.data.videos : [];
    return list.map((v) => {
      const hd = v?.video_files?.find((f: any) => f?.quality === 'hd') || v?.video_files?.[0];
      return whitelist<StockVideoItem>({
        id: String(v?.id ?? ''),
        url: hd?.link || '',
        thumbUrl: v?.image || '',
        description: nullableStr(v?.url),
        author: v?.user?.name || 'Unknown',
        authorUrl: v?.user?.url || '',
        sourceUrl: v?.url || '',
        source: 'pexels',
        width: num(v?.width),
        height: num(v?.height),
        duration: num(v?.duration),
      }, ['duration']);
    });
  }

  /** Pixabay vectors (`safesearch=true`, `image_type=vector`). */
  async searchVectors(
    query: string,
    page: number,
    orientation?: string,
    color?: string,
  ): Promise<StockSearchResponse<StockVectorItem>> {
    const key = this.env().PIXABAY_API_KEY;
    if (!key) return this.notConfigured(page, 'pixabay');
    const params = new URLSearchParams({
      key, page: String(page), per_page: '20', image_type: 'vector', safesearch: 'true',
    });
    if (query.trim()) params.set('q', query.trim());
    if (orientation) params.set('orientation', orientation);
    if (color) params.set('colors', color);
    const out = await this.callJson(`https://pixabay.com/api/?${params}`);
    if (!out.ok) return this.failed(page, 'pixabay');
    const hits: any[] = Array.isArray(out.data?.hits) ? out.data.hits : [];
    const total = typeof out.data?.totalHits === 'number' ? out.data.totalHits : hits.length;
    const results = hits.map((h) => whitelist<StockVectorItem>({
      id: String(h?.id ?? ''),
      url: (typeof h?.vectorURL === 'string' && /\.svg(?:$|[?#])/i.test(h.vectorURL)
        ? h.vectorURL
        : '') || h?.largeImageURL || h?.imageURL || h?.webformatURL || '',
      thumbUrl: h?.previewURL || h?.webformatURL || '',
      description: nullableStr(h?.tags),
      author: h?.user || 'Unknown',
      authorUrl: `https://pixabay.com/users/${h?.user}-${h?.user_id}/`,
      sourceUrl: h?.pageURL || '',
      source: 'pixabay',
      width: num(h?.imageWidth),
      height: num(h?.imageHeight),
      attribution: { provider: 'Pixabay', userId: h?.user_id },
    }, ['attribution']));
    return { results, page, totalPages: Math.max(1, Math.ceil(total / 20)), configured: true, source: 'pixabay' };
  }

  /** GIPHY stickers. */
  async searchStickers(query: string, page: number): Promise<StockSearchResponse<StockStickerItem>> {
    const key = this.env().GIPHY_API_KEY;
    if (!key) return this.notConfigured(page, 'giphy');
    const limit = 20;
    const params = new URLSearchParams({
      api_key: key, limit: String(limit), offset: String((page - 1) * limit),
    });
    if (query) params.set('q', query);
    const out = await this.callJson(`https://api.giphy.com/v1/stickers/search?${params}`);
    if (!out.ok) return this.failed(page, 'giphy');
    const items: any[] = Array.isArray(out.data?.data) ? out.data.data : [];
    const total = num(out.data?.pagination?.total_count);
    const results = items.map((item) => {
      const images = item?.images || {};
      const thumb = images.fixed_width_small || images.fixed_height_small || images.preview_gif || images.original || {};
      const full = images.original || images.fixed_width || images.fixed_height || {};
      const mp4 = images.preview_mp4 || images.fixed_width_small_mp4 || {};
      return whitelist<StockStickerItem>({
        id: String(item?.id ?? ''),
        url: full.url || thumb.url || '',
        thumbUrl: thumb.url || full.url || '',
        description: nullableStr(item?.title),
        author: item?.user?.display_name || item?.username || 'GIPHY',
        authorUrl: item?.user?.profile_url || 'https://giphy.com',
        sourceUrl: item?.url || 'https://giphy.com',
        source: 'giphy',
        width: thumb.width ? parseInt(thumb.width, 10) : 0,
        height: thumb.height ? parseInt(thumb.height, 10) : 0,
        isSticker: true,
        mp4Url: mp4.url,
        attribution: { provider: 'GIPHY' },
      }, ['isSticker', 'mp4Url', 'attribution']);
    });
    return { results, page, totalPages: Math.max(1, Math.ceil(total / limit)), configured: true, source: 'giphy' };
  }

  /** Iconify (tanpa kredensial; query wajib non-kosong). */
  async searchIcons(query: string, page: number): Promise<StockSearchResponse<StockIconItem>> {
    if (!query.trim()) return { results: [], page, totalPages: 0, configured: true, source: 'iconify' };
    const limit = 32;
    const params = new URLSearchParams({ query, limit: String(limit), start: String((page - 1) * limit) });
    const out = await this.callJson(`https://api.iconify.design/search?${params}`);
    if (!out.ok) return this.failed(page, 'iconify');
    const icons: string[] = Array.isArray(out.data?.icons) ? out.data.icons : [];
    const total = num(out.data?.total);
    const collections: Record<string, any> = out.data?.collections || {};
    const results = icons
      .filter((id): id is string => typeof id === 'string' && id.includes(':'))
      .map((id) => {
        const [prefix, iconName] = id.split(':');
        const collection = collections[prefix];
        const rawLicense = collection?.license;
        const license = typeof rawLicense === 'string'
          ? rawLicense
          : rawLicense?.title || rawLicense?.spdx || 'Unknown';
        const licenseUrl = (typeof rawLicense === 'object' && rawLicense?.url) || collection?.licenseUrl;
        return whitelist<StockIconItem>({
          id,
          url: `https://api.iconify.design/${encodeURIComponent(prefix)}/${encodeURIComponent(iconName)}.svg`,
          thumbUrl: `https://api.iconify.design/${encodeURIComponent(prefix)}/${encodeURIComponent(iconName)}.svg`,
          description: iconName || null,
          author: collection?.author?.name || collection?.name || prefix || 'Unknown',
          authorUrl: collection?.author?.url || `https://iconify.design/collection/${prefix}`,
          sourceUrl: `https://iconify.design/collection/${prefix}/${iconName}`,
          source: 'iconify',
          width: 24,
          height: 24,
          prefix,
          iconName,
          license,
          licenseUrl,
          attribution: { provider: 'Iconify', prefix, set: collection?.name, license, licenseUrl },
        }, ['prefix', 'iconName', 'license', 'licenseUrl', 'attribution']);
      });
    return { results, page, totalPages: Math.max(1, Math.ceil(total / limit)), configured: true, source: 'iconify' };
  }

  /** Jamendo audio (`audiodownload_allowed=true`). */
  async searchAudio(query: string, page: number): Promise<StockSearchResponse<StockAudioItem>> {
    const clientId = this.env().JAMENDO_CLIENT_ID;
    if (!clientId) return this.notConfigured(page, 'jamendo');
    const limit = 20;
    const params = new URLSearchParams({
      client_id: clientId, format: 'json', limit: String(limit),
      offset: String((page - 1) * limit), include: 'musicinfo',
      audioformat: 'mp32', audiodownload_allowed: 'true',
    });
    if (query) params.set('search', query);
    else params.set('order', 'popularity_total');
    const out = await this.callJson(`https://api.jamendo.com/v3.0/tracks?${params}`);
    if (!out.ok) return this.failed(page, 'jamendo');
    const hits: any[] = Array.isArray(out.data?.results) ? out.data.results : [];
    const total = typeof out.data?.headers?.results_fullcount === 'number'
      ? out.data.headers.results_fullcount : hits.length;
    const results = hits.map((h) => ({
      id: String(h?.id ?? ''),
      // Memakai URL unduh stabil (tanpa token ekspiring pada `h.audio`).
      url: h?.audiodownload || h?.audio || '',
      downloadUrl: h?.audiodownload || h?.audio || '',
      name: h?.name || 'Untitled',
      duration: num(h?.duration),
      author: h?.artist_name || 'Unknown',
      source: 'jamendo',
    }));
    return { results, page, totalPages: Math.max(1, Math.ceil(total / limit)), configured: true, source: 'jamendo' };
  }
}
