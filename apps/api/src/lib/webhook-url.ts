import { AppError } from '@penglaris/domain';

function isBlockedIPv4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  if ([a, b].some((n) => Number.isNaN(n))) return true;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isBlockedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  return (
    normalized === '::1' || normalized === '::' ||
    normalized.startsWith('fe80:') || normalized.startsWith('fc') ||
    normalized.startsWith('fd') || normalized.startsWith('ff')
  );
}

/**
 * Validasi URL HTTPS publik tanpa kredensial inline, menolak literal IP
 * privat/loopback/link-local (padanan literal-IP dari IsSafeWebhookUrl di
 * libraries/nestjs-libraries/src/dtos/webhooks/webhook.url.validator.ts:106-124).
 * Tidak ada DNS lookup / outbound HTTP di phase ini — resolusi DNS penuh dan
 * safeFetch ditunda bersama delivery.
 */
export function assertSafePublicHttpsUrl(raw: string, label = 'URL'): void {
  if (raw.length > 2048) {
    throw new AppError(400, 'VALIDATION_ERROR', `${label} terlalu panjang.`);
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', `${label} tidak valid.`);
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new AppError(400, 'VALIDATION_ERROR', `${label} harus HTTPS publik tanpa kredensial.`);
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host === 'host.docker.internal') {
    throw new AppError(400, 'VALIDATION_ERROR', `${label} tidak boleh mengarah ke host lokal.`);
  }
  const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(host);
  const ipv6 = host.includes(':');
  if (ipv4 && isBlockedIPv4(host)) {
    throw new AppError(400, 'VALIDATION_ERROR', `${label} tidak boleh mengarah ke jaringan privat.`);
  }
  if (ipv6) {
    const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if ((mapped && isBlockedIPv4(mapped[1])) || isBlockedIPv6(host)) {
      throw new AppError(400, 'VALIDATION_ERROR', `${label} tidak boleh mengarah ke jaringan privat.`);
    }
  }
}
