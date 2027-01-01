import net from 'node:net';
import { AppError } from '@penglaris/domain';

/** Port + hardening dari libraries/nestjs-libraries/src/dtos/webhooks/webhook.url.validator.ts. */

let cachedKey: string | undefined;
let cachedList: net.BlockList | null = null;

/**
 * S3/P1-4: cache HANYA ditulis setelah seluruh entri berhasil diparse.
 * Kegagalan tidak pernah menghidupkan allowlist lama; panggilan berikutnya
 * dengan env rusak yang sama diparse ulang dan tetap melempar.
 */
export function getAllowedPrivateCidrs(env: NodeJS.ProcessEnv = process.env): net.BlockList | null {
  const raw = env.SSRF_ALLOWED_PRIVATE_CIDRS ?? '';
  if (raw === cachedKey) return cachedList;

  const list = new net.BlockList();
  const errors: string[] = [];
  for (const entry of raw.split(',')) {
    const cidr = entry.trim();
    if (!cidr) continue;
    const parts = cidr.split('/');
    if (parts.length > 2) {
      errors.push('entri memiliki lebih dari satu pemisah /');
      continue;
    }
    const [addr, prefixStr] = parts;
    const version = net.isIP(addr);
    if (!version) {
      errors.push('alamat bukan IPv4/IPv6');
      continue;
    }
    const family = version === 4 ? 'ipv4' : 'ipv6';
    const maxPrefix = version === 4 ? 32 : 128;
    try {
      if (prefixStr === undefined) {
        list.addAddress(addr, family);
      } else {
        // S3: prefix wajib digit murni — menolak "10.0.0.0/" yang jadi /0.
        if (!/^\d+$/.test(prefixStr)) {
          errors.push('prefix bukan digit murni');
          continue;
        }
        const prefix = Number(prefixStr);
        if (prefix > maxPrefix) {
          errors.push('prefix di luar rentang');
          continue;
        }
        list.addSubnet(addr, prefix, family);
      }
    } catch {
      errors.push('entri tidak dapat diparse');
    }
  }
  if (errors.length) {
    // Pesan generik: tidak membocorkan isi env/CIDR internal ke caller.
    throw new Error('SSRF_ALLOWED_PRIVATE_CIDRS tidak valid');
  }
  cachedKey = raw;
  cachedList = raw.trim() ? list : null;
  return cachedList;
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
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = parts;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 ||
    // P2-3: rentang dokumentasi / IETF protocol assignments
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

/** Parse hextet numerik 8×16-bit, termasuk akhir IPv4-embedded, fail-closed. */
function parseIpv6Hextets(raw: string): number[] | null {
  let ip = raw.toLowerCase().replace(/^\[|\]$/g, '');
  if (ip.includes('%')) return null;
  if (ip.includes('.')) {
    const lastColon = ip.lastIndexOf(':');
    if (lastColon < 0) return null;
    const v4 = ip.slice(lastColon + 1);
    const octets = v4.split('.');
    if (octets.length !== 4 || octets.some((o) => !/^\d{1,3}$/.test(o))) return null;
    const nums = octets.map(Number);
    if (nums.some((n) => n > 255)) return null;
    const hi = (nums[0] << 8) | nums[1];
    const lo = (nums[2] << 8) | nums[3];
    ip = `${ip.slice(0, lastColon + 1)}${hi.toString(16)}:${lo.toString(16)}`;
  }
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const parseGroup = (part: string): number[] | null => {
    if (!part) return [];
    const groups = part.split(':');
    const out: number[] = [];
    for (const group of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
      out.push(parseInt(group, 16));
    }
    return out;
  };
  const left = parseGroup(halves[0]);
  const right = halves.length === 2 ? parseGroup(halves[1]) : [];
  if (!left || !right) return null;
  if (halves.length === 2) {
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    return [...left, ...Array(missing).fill(0), ...right];
  }
  return left.length === 8 ? left : null;
}

/** P2-3/S6: klasifikasi numerik, bukan startsWith string. */
export function isBlockedIPv6(ip: string): boolean {
  const h = parseIpv6Hextets(ip);
  if (!h) return true;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = h;
  const allZeroPrefix80 = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0;
  if (allZeroPrefix80 && h5 === 0 && h6 === 0 && (h7 === 0 || h7 === 1)) return true; // ::, ::1

  // P2-R1: ekstraksi IPv4 tertanam per-prefix.
  // - ::ffff:0:0/96, ::/96 (termasuk ::7f00:1), 64:ff9b::/96 → hextet 6–7
  // - 64:ff9b:1::/48 (NAT64 local-use RFC 8215) → hextet 3–4 (bit 48–80)
  const v4Mapped = allZeroPrefix80 && h5 === 0xffff;
  const v4Compatible = allZeroPrefix80 && h5 === 0;
  const nat64WellKnown = h0 === 0x0064 && h1 === 0xff9b && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0;
  const nat64Local = h0 === 0x0064 && h1 === 0xff9b && h2 === 0x0001;
  if (v4Mapped || v4Compatible || nat64WellKnown) {
    const v4 = `${(h6 >> 8) & 255}.${h6 & 255}.${(h7 >> 8) & 255}.${h7 & 255}`;
    return isBlockedIPv4(v4);
  }
  if (nat64Local) {
    const v4 = `${(h3 >> 8) & 255}.${h3 & 255}.${(h4 >> 8) & 255}.${h4 & 255}`;
    return isBlockedIPv4(v4);
  }

  return (
    (h0 & 0xffc0) === 0xfe80 || // fe80::/10 link-local (termasuk febf::)
    (h0 & 0xffc0) === 0xfec0 || // fec0::/10 site-local
    (h0 & 0xfe00) === 0xfc00 || // fc00::/7 ULA
    (h0 & 0xff00) === 0xff00 || // ff00::/8 multicast
    (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) || // 100::/64 discard
    (h0 === 0x2001 && h1 === 0x0db8) // 2001:db8::/32 dokumentasi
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

const LOOPBACK_NAMES = ['localhost', '127.0.0.1', '::1', 'host.docker.internal'];

/**
 * Validasi bentuk URL tanpa DNS: skema http/https (default HTTPS), tanpa
 * kredensial inline, menolak literal IP privat/loopback/link-local/reserved
 * kecuali masuk SSRF_ALLOWED_PRIVATE_CIDRS. `allowLoopbackHttp` membuka http:
 * hanya untuk loopback (padanan webhook.url.validator.ts:118-126).
 * S6/P1-5: menolak host.docker.internal, localhost. dan *.localhost.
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
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const loopback = LOOPBACK_NAMES.includes(host);
  // S6 menolak localhost/host.docker.internal/*.localhost pada pembuatan URL;
  // `allowLoopbackHttp` adalah opt-in dev legacy yang membuka http untuk loopback
  // (termasuk `localhost`, padanan webhook.url.validator.ts:165-171).
  const forbiddenName =
    (host === 'localhost' && options.allowLoopbackHttp !== true) ||
    host === 'host.docker.internal' ||
    host.endsWith('.localhost');
  const allowHttp =
    options.allowHttp === true || (options.allowLoopbackHttp === true && loopback);
  if (
    (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) ||
    parsed.username ||
    parsed.password ||
    !host ||
    forbiddenName
  ) {
    throw new AppError(400, 'VALIDATION_ERROR', 'URL harus HTTPS publik tanpa kredensial.');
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
