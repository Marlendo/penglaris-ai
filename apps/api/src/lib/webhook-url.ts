import net from 'node:net';
import { AppError } from '@penglaris/domain';

/** Port dari libraries/nestjs-libraries/src/dtos/webhooks/webhook.url.validator.ts. */

let cachedKey: string | undefined;
let cachedList: net.BlockList | null = null;

export function getAllowedPrivateCidrs(env: NodeJS.ProcessEnv = process.env): net.BlockList | null {
  const raw = env.SSRF_ALLOWED_PRIVATE_CIDRS ?? '';
  if (raw === cachedKey) return cachedList;
  cachedKey = raw;
  if (!raw.trim()) {
    cachedList = null;
    return null;
  }
  const list = new net.BlockList();
  const errors: string[] = [];
  for (const entry of raw.split(',')) {
    const cidr = entry.trim();
    if (!cidr) continue;
    const [addr, prefixStr] = cidr.split('/');
    const version = net.isIP(addr);
    if (!version) {
      errors.push(`"${cidr}" bukan alamat IPv4/IPv6 valid`);
      continue;
    }
    const family = version === 4 ? 'ipv4' : 'ipv6';
    const maxPrefix = version === 4 ? 32 : 128;
    try {
      if (prefixStr === undefined) {
        list.addAddress(addr, family);
      } else {
        const prefix = Number(prefixStr);
        if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix) {
          errors.push(`"${cidr}" panjang prefix di luar 0-${maxPrefix}`);
          continue;
        }
        list.addSubnet(addr, prefix, family);
      }
    } catch {
      errors.push(`"${cidr}" tidak dapat diparse`);
    }
  }
  if (errors.length) {
    throw new Error(`SSRF_ALLOWED_PRIVATE_CIDRS tidak valid: ${errors.join('; ')}`);
  }
  cachedList = list;
  return list;
}

/** WHATWG URL menormalkan ::ffff:127.0.0.1 menjadi ::ffff:7f00:1. */
function mappedIpv4(ip: string): string | null {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, '');
  const dotted = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) return dotted[1];
  const hex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return null;
}

export function isAllowedPrivateIp(ip: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const list = getAllowedPrivateCidrs(env);
  if (!list) return false;
  const candidates = [ip];
  const mapped = mappedIpv4(ip);
  if (mapped) candidates.push(mapped);
  for (const candidate of candidates) {
    const version = net.isIP(candidate);
    if (!version) continue;
    try {
      if (list.check(candidate, version === 4 ? 'ipv4' : 'ipv6')) return true;
    } catch {
      // abaikan entry yang tak cocok
    }
  }
  return false;
}

export function isBlockedIPv4(ip: string): boolean {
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

export function isBlockedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  return (
    normalized === '::1' || normalized === '::' ||
    normalized.startsWith('fe80:') || normalized.startsWith('fc') ||
    normalized.startsWith('fd') || normalized.startsWith('ff')
  );
}

export function isBlockedIp(ip: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (isAllowedPrivateIp(ip, env)) return false;
  const version = net.isIP(ip);
  if (version === 4) return isBlockedIPv4(ip);
  if (version === 6) {
    const mapped = mappedIpv4(ip);
    if (mapped) return isBlockedIPv4(mapped);
    return isBlockedIPv6(ip);
  }
  return true;
}

export interface UrlShapeOptions {
  allowLoopbackHttp?: boolean;
  allowHttp?: boolean;
}

/**
 * Validasi bentuk URL tanpa DNS: skema http/https (default HTTPS), tanpa
 * kredensial inline, menolak literal IP privat/loopback/link-local kecuali
 * masuk SSRF_ALLOWED_PRIVATE_CIDRS. `allowLoopbackHttp` membuka http: hanya
 * untuk loopback (padanan webhook.url.validator.ts:118-126).
 */
export function assertSafeUrlShape(
  raw: string,
  options: UrlShapeOptions = {},
  env: NodeJS.ProcessEnv = process.env,
): URL {
  if (raw.length > 2048) {
    throw new AppError(400, 'VALIDATION_ERROR', 'URL tidak valid atau terlalu panjang.');
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', 'URL tidak valid.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const loopback = ['localhost', '127.0.0.1', '::1', 'host.docker.internal'].includes(host);
  const allowHttp =
    options.allowHttp === true || (options.allowLoopbackHttp === true && loopback);
  if ((parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) ||
      parsed.username || parsed.password || !host) {
    throw new AppError(400, 'VALIDATION_ERROR', 'URL harus HTTPS publik tanpa kredensial.');
  }
  if (host === 'localhost' && !allowHttp) {
    throw new AppError(400, 'VALIDATION_ERROR', 'URL tidak boleh mengarah ke host lokal.');
  }
  const literal = net.isIP(host);
  if (literal && isBlockedIp(host, env)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'URL tidak boleh mengarah ke jaringan privat.');
  }
  return parsed;
}

/** Dipakai autopost 4n & webhook 4o (perilaku lama tetap sama bila env unset). */
export function assertSafePublicHttpsUrl(raw: string, label = 'URL'): void {
  try {
    assertSafeUrlShape(raw, {}, process.env);
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', `${label} tidak aman atau tidak valid.`);
  }
}
