import { isIP } from 'node:net';
import { AppError } from '@penglaris/domain';

/**
 * Validator hostname G2-H (laporan security_0001_instance-dynamic-g2.md §2,
 * G2-A1). Satu-satunya bentuk yang boleh mencapai egress instance-dinamik.
 * Keluaran: hostname kanonis ASCII punycode, huruf kecil, tanpa port/titik akhir.
 */
export const G2_HOSTNAME_MAX_CHARS = 253;
export const G2_LABEL_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const INVALID_HOST = 'Alamat instance tidak valid.';

export function normalizeG2InstanceHost(input: unknown): string {
  if (typeof input !== 'string') throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  const raw = input.trim();
  if (!raw || raw.length > 'https://'.length + G2_HOSTNAME_MAX_CHARS + 1) {
    throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  }
  // http:// ditolak eksplisit; skema lain tidak di-upgrade diam-diam.
  if (/^http:\/\//i.test(raw) || /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && !/^https:\/\//i.test(raw)) {
    throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  }
  const candidate = /^https:\/\//i.test(raw) ? raw : `https://${raw}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    (parsed.pathname !== '' && parsed.pathname !== '/')
  ) {
    throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  }
  // Port hanya default 443, lalu dibuang dari hostname kanonis.
  if (parsed.port !== '' && parsed.port !== '443') {
    throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  }
  // WHATWG URL sudah mem-punycode-kan Unicode ke ASCII lowercase.
  let hostname = parsed.hostname;
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  }
  // Tepat satu trailing dot dibuang; dua titik akhir ditolak label validation.
  if (hostname.endsWith('.')) hostname = hostname.slice(0, -1);
  if (!hostname || hostname.length > G2_HOSTNAME_MAX_CHARS || hostname.includes(':') || hostname.includes('%')) {
    throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  }
  // IP literal (v4/v6, publik maupun privat) ditolak seluruhnya.
  if (isIP(hostname) !== 0) throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  // Nama lokal/intranet & hostname satu-label ditolak.
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === 'host.docker.internal' ||
    !hostname.includes('.')
  ) {
    throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  }
  const labels = hostname.split('.');
  if (labels.length < 2 || !labels.every((l) => G2_LABEL_PATTERN.test(l))) {
    throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  }
  return hostname;
}

/** Origin dibangun ulang dari hostname tersimpan yang divalidasi ulang G2-H. */
export function g2OriginFromHost(hostname: unknown): string {
  return `https://${normalizeG2InstanceHost(hostname)}`;
}

/** State G2 hanya boleh membawa hostname kanonis yang sudah lolos G2-H. */
export function assertG2CanonicalHost(hostname: unknown): string {
  const canonical = normalizeG2InstanceHost(hostname);
  if (canonical !== hostname) {
    throw new AppError(400, 'VALIDATION_ERROR', INVALID_HOST);
  }
  return canonical;
}
