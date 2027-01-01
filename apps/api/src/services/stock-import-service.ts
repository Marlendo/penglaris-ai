import { AppError } from '@penglaris/domain';
import { ALLOWED_MIME_TYPES } from '../lib/media-storage';
import { safeFetch, webhookTimeoutMs, type ResolveImpl } from '../lib/safe-fetch';
import { SafeFetchError } from '../lib/safe-fetch-errors';
import { FileService } from './file-service';

export const STOCK_SOURCES = ['unsplash', 'pexels', 'pixabay', 'giphy', 'iconify', 'jamendo'] as const;
export type StockSource = (typeof STOCK_SOURCES)[number];

/**
 * Allowlist host CDN aset per provider stok 4ad / legacy. Rujukan sumber:
 * - `stock-media.service.ts:181-220` (Unsplash `urls.*` dari `api.unsplash.com`),
 *   `:247-289` (Pexels `video_files.link`), `:325-340` (Pixabay
 *   `largeImageURL`/`webformatURL`/`vectorURL`), `:378-408` (Giphy
 *   `images.*.url`), `:406` (Iconify literal `api.iconify.design`),
 *   `:437-460` (Jamendo `audiodownload`/`audio`);
 * - legacy `stock-media.service.ts:592-610` membatasi attribution ping ke
 *   `api.unsplash.com` (bukan host aset, sengaja tidak dimasukkan di sini).
 *
 * Penyempitan sadar keamanan terhadap `ImportFromUrlDto.url` lama
 * (`import.from.url.dto.ts`) yang menerima URL arbitrer klien. Host API
 * (`api.*`) dan halaman web (`www.pexels.com`, `pixabay.com`, `giphy.com`)
 * sengaja tidak diizinkan sebagai sumber blob aset.
 */
export const STOCK_ASSET_HOSTS: Record<StockSource, readonly string[]> = {
  unsplash: ['images.unsplash.com'],
  pexels: ['images.pexels.com', 'videos.pexels.com'],
  pixabay: ['cdn.pixabay.com'],
  giphy: ['media.giphy.com'],
  iconify: ['api.iconify.design'],
  jamendo: ['download.jamendo.com', 'audio.jamendo.com'],
};

/** Batas aset stok satu permintaan: 10 MiB (di bawah cap media library 25 MiB). */
export const STOCK_ASSET_MAX_BYTES = 10 * 1024 * 1024;

export interface StockImportInput {
  url: string;
  source: StockSource;
  name?: string;
  folderId?: string;
}

export interface StockImportDeps {
  env?: NodeJS.ProcessEnv;
  /** Injeksi test-only; wiring produksi TIDAK pernah mengisi ini (S7). */
  fetchImpl?: typeof fetch;
  resolveImpl?: ResolveImpl;
}

/**
 * Import SATU aset stok ke media library lokal org (4ai).
 * Memakai `FileService.upload` (4d: MEDIA_STORAGE_DIR, checksum SHA-256,
 * record `files` scoped org) — tidak mengganti storage aktif dan tidak
 * memanggil `triggerDownload` attribution ping (`media.controller.ts:592-597`).
 * Tanpa dedupe (tidak ada semantics dedupe yang terbaca di `FileService`),
 * tanpa favorit/koleksi, tanpa import massal/zip, tanpa outbound selain
 * satu `safeFetch` ke host allowlisted.
 */
export class StockImportService {
  constructor(
    private readonly fileService: FileService,
    private readonly deps: StockImportDeps = {},
  ) {}

  async importOne(orgId: string, input: StockImportInput) {
    let parsed: URL;
    try {
      parsed = new URL(input.url);
    } catch {
      throw new AppError(400, 'VALIDATION_ERROR', 'URL aset tidak valid.');
    }
    if (parsed.protocol !== 'https:' || !STOCK_ASSET_HOSTS[input.source].includes(parsed.hostname.toLowerCase())) {
      throw new AppError(400, 'VALIDATION_ERROR', 'URL aset tidak diizinkan untuk penyedia ini.');
    }

    const env = this.deps.env ?? process.env;
    let response: Response;
    try {
      response = await safeFetch(
        parsed.toString(),
        { timeoutMs: webhookTimeoutMs(env), maxBytes: STOCK_ASSET_MAX_BYTES },
        {
          env,
          ...(this.deps.fetchImpl ? { fetchImpl: this.deps.fetchImpl } : {}),
          ...(this.deps.resolveImpl ? { resolveImpl: this.deps.resolveImpl } : {}),
        },
      );
    } catch (err) {
      if (err instanceof SafeFetchError && err.code === 'RESPONSE_TOO_LARGE') {
        throw new AppError(400, 'VALIDATION_ERROR', 'Aset melebihi batas ukuran.');
      }
      // SafeFetchError lain: generik tanpa cause/detail internal.
      throw new AppError(502, 'INTERNAL_ERROR', 'Aset stok sementara tidak tersedia.');
    }

    if (!response.ok) throw new AppError(502, 'INTERNAL_ERROR', 'Aset stok sementara tidak tersedia.');
    const mimeType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    // Whitelist MIME 4d (`lib/media-storage.ts:9` — tanpa SVG/HTML/script);
    // konsekuensinya aset Iconify (SVG) ditolak aman.
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Jenis berkas tidak didukung.');
    }

    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch (err) {
      throw new AppError(502, 'INTERNAL_ERROR', 'Aset stok sementara tidak tersedia.');
    }
    if (bytes.byteLength === 0 || bytes.byteLength > STOCK_ASSET_MAX_BYTES) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Aset melebihi batas ukuran.');
    }

    const fallbackName = decodeURIComponent(parsed.pathname.split('/').pop() || '').replace(/[^\w.-]/g, '_');
    const name = (input.name?.trim() || fallbackName || 'stock-asset').slice(0, 200);
    const file = await this.fileService.upload(orgId, { bytes, mimeType, name, folderId: input.folderId });
    return { file, source: input.source };
  }
}
