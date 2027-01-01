import { mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '@penglaris/domain';
import { randomToken } from './crypto';

export const DEFAULT_MAX_FILE_SIZE_MB = 25;

/** Whitelist MIME dari libraries/helpers/src/upload-limits.client.ts:29-57 (tanpa SVG). */
export const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'image/tiff',
  'video/mp4', 'video/webm', 'video/quicktime',
  'audio/webm', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg', 'audio/x-m4a', 'audio/aac', 'audio/x-wav',
  'application/pdf', 'text/plain', 'text/markdown', 'text/csv', 'text/tab-separated-values', 'application/json',
]);

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'image/avif': 'avif', 'image/bmp': 'bmp', 'image/tiff': 'tiff',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'audio/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav',
  'audio/ogg': 'ogg', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/x-wav': 'wav',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'text/markdown': 'md',
  'text/csv': 'csv', 'text/tab-separated-values': 'tsv', 'application/json': 'json',
};

/** Root lokal default berada di apps/api/data/media (diabaikan apps/api/.gitignore). */
export function getMediaStorageDir(): string {
  return process.env.MEDIA_STORAGE_DIR || path.resolve(import.meta.dir, '../../data/media');
}

export function getMaxFileSizeBytes(): number {
  const raw = Number(process.env.MAX_FILE_SIZE_MB);
  const mb = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 1024) : DEFAULT_MAX_FILE_SIZE_MB;
  return Math.floor(mb * 1024 * 1024);
}

export function fileTypeForMime(mimeType: string): 'image' | 'video' | 'audio' | 'document' {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  return 'document';
}

export function extForMime(mimeType: string): string {
  return EXT_BY_MIME[mimeType] ?? 'bin';
}

/** Key relatif yang dihasilkan server: <orgId>/<fileId>.<ext>. Tidak pernah dari input klien. */
const SAFE_KEY = /^[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{1,128}\.[A-Za-z0-9]{1,16}$/;

export function assertSafeKey(key: string): void {
  if (!SAFE_KEY.test(key)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Lokasi berkas tidak valid.');
  }
}

export function resolveBlobPath(root: string, key: string): string {
  assertSafeKey(key);
  const full = path.resolve(root, key);
  const relative = path.relative(root, full);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Lokasi berkas tidak valid.');
  }
  return full;
}

export async function writeBlob(
  orgId: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<string> {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orgId)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Identitas organisasi tidak valid.');
  }
  const id = randomToken(16);
  const key = `${orgId}/${id}.${extForMime(mimeType)}`;
  const full = resolveBlobPath(getMediaStorageDir(), key);
  await mkdir(path.dirname(full), { recursive: true });
  await Bun.write(full, bytes);
  return key;
}

export async function readBlob(key: string): Promise<Uint8Array | null> {
  const full = resolveBlobPath(getMediaStorageDir(), key);
  const file = Bun.file(full);
  if (!(await file.exists())) return null;
  return new Uint8Array(await file.arrayBuffer());
}

export async function removeBlob(key: string): Promise<void> {
  const full = resolveBlobPath(getMediaStorageDir(), key);
  await unlink(full).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw err;
  });
}
