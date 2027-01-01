/**
 * Milestone media foto Tumblr (security M1–M6).
 * Format kanonik `posts.image`: JSON array ≤1 entri berupa string fileId
 * (`["<id>"]`) atau objek `{id, alt?}` dengan kunci hanya itu.
 * Sumber `alt` tunggal = entri kanonik post (files.alt tidak dipakai, P2-3).
 */
export interface TumblrMediaAttachment {
  fileId: string;
  alt?: string;
}

export const TUMBLR_PHOTO_MAX_BYTES = 25 * 1024 * 1024;
export const TUMBLR_MAX_CAPTION_CHARS = 4096;
export const TUMBLR_MAX_ALT_CHARS = 1000;
export const TUMBLR_ALLOWED_PHOTO_MIME = new Set(['image/jpeg', 'image/png', 'image/gif']);
export const TUMBLR_MEDIA_FIELD = 'media-0';

const FILE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export class InvalidTumblrMediaError extends Error {
  constructor() {
    super('Lampiran media tidak valid.');
    this.name = 'InvalidTumblrMediaError';
  }
}

/** Parse ketat kanonik; melempar `InvalidTumblrMediaError` untuk bentuk lain. */
export function parseTumblrMediaField(raw: string | null | undefined): TumblrMediaAttachment | null {
  if (raw === null || raw === undefined || raw === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new InvalidTumblrMediaError();
  }
  if (!Array.isArray(parsed) || parsed.length > 1) throw new InvalidTumblrMediaError();
  if (parsed.length === 0) return null;
  const entry = parsed[0];
  if (typeof entry === 'string') {
    if (!FILE_ID_PATTERN.test(entry)) throw new InvalidTumblrMediaError();
    return { fileId: entry };
  }
  if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
    const keys = Object.keys(entry);
    if (keys.some((k) => k !== 'id' && k !== 'alt')) throw new InvalidTumblrMediaError();
    const { id, alt } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || !FILE_ID_PATTERN.test(id)) throw new InvalidTumblrMediaError();
    if (alt !== undefined) {
      if (typeof alt !== 'string' || alt.length > TUMBLR_MAX_ALT_CHARS) {
        throw new InvalidTumblrMediaError();
      }
    }
    return alt === undefined ? { fileId: id } : { fileId: id, alt };
  }
  throw new InvalidTumblrMediaError();
}

/** Penulis kanonik tunggal untuk `posts.image`. */
export function encodeTumblrMediaField(fileId: string, alt?: string): string {
  if (!FILE_ID_PATTERN.test(fileId)) throw new InvalidTumblrMediaError();
  if (alt !== undefined && (typeof alt !== 'string' || alt.length > TUMBLR_MAX_ALT_CHARS)) {
    throw new InvalidTumblrMediaError();
  }
  return JSON.stringify([alt === undefined ? { id: fileId } : { id: fileId, alt }]);
}

/** Sniffing publish-time dari magic bytes tersimpan (M2). */
export function sniffTumblrPhotoMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/gif' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return 'image/png';
  if (bytes.length >= 6) {
    const header = String.fromCharCode(...bytes.subarray(0, 6));
    if (header === 'GIF87a' || header === 'GIF89a') return 'image/gif';
  }
  return null;
}

/** Plafon foto milestone: min(deployment cap, 25 MiB) (M3). */
export function tumblrPhotoSizeLimit(deploymentCapBytes: number): number {
  return Math.min(deploymentCapBytes, TUMBLR_PHOTO_MAX_BYTES);
}

/** Timeout proporsional ukuran: basis 30 dtk + 5 dtk/MiB, cap ≤300 dtk (M3). */
export function tumblrMultipartTimeoutMs(fileSizeBytes: number): number {
  return Math.min(300_000, 30_000 + Math.ceil(fileSizeBytes / (1024 * 1024)) * 5_000);
}
