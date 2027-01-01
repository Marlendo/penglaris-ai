import net from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';
import { assertSafeUrlShape, isBlockedIp } from './webhook-url';
import { releaseTransport, undiciSafeFetch } from './undici-transport';

/**
 * Port SSRF-safe ke runtime Bun dengan DNS-pinning undici (S1a):
 * `assertSafeUrlShape` + `assertResolvedSafe` di awal tiap hop, LALU
 * `undiciSafeFetch` (Agent undici 6.29.2 npm dengan `connect.lookup` kustom)
 * melakukan resolusi + pemeriksaan kedua tepat sebelum `net.connect`, sehingga
 * flip DNS antara checker dan koneksi ditolak saat connect (paritas
 * ssrf.safe.dispatcher.ts). `deps.fetchImpl` yang diinjeksi unit test
 * menggantikan transport ini sepenuhnya (jalur fake tanpa network).
 *
 * `ipFamily`: ditegakkan baik pada checker maupun pada `connect.lookup`
 * (keluarga koneksi aktual), menutup varian P1-1 (A publik + AAAA privat).
 *
 * Kebijakan redirect default aman (S2): method non-idempoten tidak mengikuti
 * 301/302/303, 307/308 hanya same-origin; body & header sensitif tidak ikut
 * lintas origin. Tidak ada opsi legacy yang dibuka.
 */

export const MAX_REDIRECTS = 5;
export const DEFAULT_OUTBOUND_TIMEOUT_MS = 30_000;
export const DEFAULT_WEBHOOK_TIMEOUT_MS = 10_000;
export const MAX_CALLER_TIMEOUT_MS = 300_000;
/** Cap baru di porting ini (legacy tidak membatasi ukuran body respons). */
export const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

const CREDENTIAL_HEADER_NAMES = [
  'authorization',
  'cookie',
  'x-api-key',
  'api-key',
  'apikey',
  'x-goog-api-key',
  'x-amz-security-token',
  'proxy-authorization',
  'x-postmill-signature',
];
/** P2-7: menangkap juga header dengan nama signature/token/secret. */
const SENSITIVE_HEADER_PATTERN = /(authorization|cookie|api[-_]?key|signature|token|secret)/i;
const NON_IDEMPOTENT_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export type SafeFetchErrorCode =
  | 'BLOCKED_URL'
  | 'TIMEOUT'
  | 'TOO_MANY_REDIRECTS'
  | 'RESPONSE_TOO_LARGE'
  | 'UPSTREAM_ERROR';

/** Error internal: pesan sengaja generik (tanpa IP/host/URL) dan tanpa `cause`. */
export class SafeFetchError extends Error {
  constructor(
    public readonly code: SafeFetchErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SafeFetchError';
  }
}

const blocked = () =>
  new SafeFetchError('BLOCKED_URL', 'safeFetch: tujuan diblokir oleh kebijakan alamat.');
const tooManyRedirects = () =>
  new SafeFetchError('TOO_MANY_REDIRECTS', 'safeFetch: terlalu banyak redirect.');
const tooLarge = () =>
  new SafeFetchError('RESPONSE_TOO_LARGE', 'safeFetch: respons melebihi batas ukuran.');
const timeoutError = () =>
  new SafeFetchError('TIMEOUT', 'safeFetch: permintaan melebihi batas waktu atau dibatalkan.');
const upstreamError = () =>
  new SafeFetchError('UPSTREAM_ERROR', 'safeFetch: permintaan upstream gagal.');

export type SafeFetchIpFamily = 4 | 6;
export type ResolveImpl = (
  hostname: string,
  options: { all: true; family?: SafeFetchIpFamily },
) => Promise<Array<{ address: string; family: number }>>;

export interface SafeFetchDeps {
  fetchImpl?: typeof fetch;
  resolveImpl?: ResolveImpl;
  env?: NodeJS.ProcessEnv;
  /** Injeksi timer untuk test tanpa menunggu waktu nyata. */
  timeoutSignalFactory?: (ms: number) => AbortSignal;
}

export type SafeFetchInit = RequestInit & {
  timeoutMs?: number;
  ipFamily?: SafeFetchIpFamily;
  allowLoopbackHttp?: boolean;
  maxBytes?: number;
};

function envMs(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function outboundTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  return envMs(env.OUTBOUND_HTTP_TIMEOUT_MS, DEFAULT_OUTBOUND_TIMEOUT_MS);
}

export function webhookTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  return envMs(env.WEBHOOK_TIMEOUT_MS, DEFAULT_WEBHOOK_TIMEOUT_MS);
}

function withTimeoutSignal(caller: AbortSignal | undefined, timeoutSignal: AbortSignal): AbortSignal {
  return caller ? AbortSignal.any([caller, timeoutSignal]) : timeoutSignal;
}

/** P2-1/S4: balapkan fase DNS dengan deadline yang sama (getaddrinfo tak dapat dibatalkan). */
function raceWithSignal<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(timeoutError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(timeoutError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function isSensitiveHeader(name: string, dropContentHeaders: boolean): boolean {
  const lower = name.toLowerCase();
  return (
    CREDENTIAL_HEADER_NAMES.includes(lower) ||
    SENSITIVE_HEADER_PATTERN.test(lower) ||
    (dropContentHeaders && lower.startsWith('content-'))
  );
}

function stripSensitiveHeaders(
  init: SafeFetchInit | undefined,
  dropContentHeaders: boolean,
): SafeFetchInit | undefined {
  if (!init?.headers) return dropContentHeaders ? { ...init, body: undefined } : init;
  const next: SafeFetchInit = { ...init };
  const src = next.headers;
  const out: Record<string, string> = {};
  const entries: Iterable<[string, string]> =
    src instanceof Headers
      ? (src as any).entries()
      : Array.isArray(src)
        ? (src as [string, string][])
        : Object.entries(src as Record<string, string>);
  for (const [key, value] of entries) {
    if (!isSensitiveHeader(key, dropContentHeaders)) out[key] = value;
  }
  next.headers = out;
  if (dropContentHeaders) next.body = undefined;
  return next;
}

const defaultResolveImpl: ResolveImpl = async (hostname, options) => {
  const records = await dnsLookup(hostname, options);
  return Array.isArray(records) ? records : [records];
};

async function assertResolvedSafe(
  url: URL,
  init: SafeFetchInit | undefined,
  deps: SafeFetchDeps,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const literal = net.isIP(host);
  if (literal) {
    if (isBlockedIp(host, env)) throw blocked();
    // Catatan P1-1: ini hanya memfilter checker, bukan keluarga koneksi Bun.fetch.
    if (init?.ipFamily && literal !== init.ipFamily) throw blocked();
    return;
  }
  let records: Array<{ address: string; family: number }>;
  try {
    records = await (deps.resolveImpl ?? defaultResolveImpl)(host, {
      all: true,
      ...(init?.ipFamily ? { family: init.ipFamily } : {}),
    });
  } catch {
    throw blocked();
  }
  if (!Array.isArray(records) || records.length === 0) throw blocked();
  for (const record of records) {
    if (!record?.address || isBlockedIp(record.address, env)) throw blocked();
    if (init?.ipFamily && net.isIP(record.address) !== init.ipFamily) throw blocked();
  }
}

/**
 * Memori nyata ≈ 2× maxBytes + satu chunk sumber (anggaran konkurensi 4q).
 * S4/P1-3: abort di tengah stream wajib TIMEOUT, bukan 200 terpotong.
 * S5/P2-5: setiap rejection dibungkus SafeFetchError tanpa `cause`.
 */
async function readBounded(
  response: Response,
  maxBytes: number,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  const body = response.body;
  // 204 / empty-body valid; P2-2: tanpa reader jangan pernah buffer tak terbatas via arrayBuffer().
  if (!body) return new Uint8Array(0);
  if (typeof body.getReader !== 'function') {
    throw upstreamError();
  }
  const reader = body.getReader();
  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      if (signal?.aborted) throw timeoutError();
      let read: Awaited<ReturnType<ReadableStreamDefaultReader<Uint8Array>['read']>>;
      try {
        read = await reader.read();
      } catch {
        throw signal?.aborted ? timeoutError() : upstreamError();
      }
      if (read.done) break;
      const chunk = read.value instanceof Uint8Array ? read.value : new Uint8Array(read.value);
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(chunk);
    }
    // S4: pending read yang selesai setelah abort tidak boleh dianggap sukses.
    if (signal?.aborted) throw timeoutError();
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // P2-2: kegagalan cancel tidak boleh mengganggu kebijakan redirect/cap.
  }
}

export async function safeFetch(
  url: string,
  init?: SafeFetchInit,
  deps: SafeFetchDeps = {},
): Promise<Response> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl;
  const callerSignal = init?.signal ?? undefined;
  const callerOwnsDeadline = init?.timeoutMs === 0 && !!callerSignal;
  const timeoutMs = callerOwnsDeadline
    ? 0
    : init?.timeoutMs !== undefined && Number.isFinite(init.timeoutMs) && init.timeoutMs > 0
      ? Math.min(init.timeoutMs, MAX_CALLER_TIMEOUT_MS)
      : outboundTimeoutMs(env);
  const signal = callerOwnsDeadline
    ? callerSignal
    : withTimeoutSignal(callerSignal, (deps.timeoutSignalFactory ?? AbortSignal.timeout)(timeoutMs));
  // P2-4: NaN/<=0/Infinity jangan pernah mematikan cap.
  const maxBytes =
    init?.maxBytes !== undefined && Number.isFinite(init.maxBytes) && init.maxBytes > 0
      ? init.maxBytes
      : DEFAULT_MAX_RESPONSE_BYTES;

  let currentUrl = url;
  const originalOrigin = originOf(url);
  let currentInit: SafeFetchInit | undefined = init;
  let leftOriginalOrigin = false;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let parsed: URL;
    try {
      // S3/P2-5: error parser bentuk maupun error CIDR menjadi BLOCKED_URL generik.
      parsed = assertSafeUrlShape(currentUrl, { allowLoopbackHttp: init?.allowLoopbackHttp }, env);
    } catch {
      throw blocked();
    }
    try {
      await raceWithSignal(assertResolvedSafe(parsed, currentInit, deps, env), signal);
    } catch (err) {
      if (err instanceof SafeFetchError) throw err;
      // S5: CIDR malformed / error resolver menjadi BLOCKED_URL generik, bukan timeout.
      if (signal?.aborted) throw timeoutError();
      throw blocked();
    }

    const {
      timeoutMs: _timeoutMs,
      ipFamily: _ipFamily,
      allowLoopbackHttp: _allowLoopbackHttp,
      maxBytes: _maxBytes,
      ...requestInit
    } = currentInit ?? {};

    let response: Response;
    try {
      const exec: Promise<Response> = fetchImpl
        ? Promise.resolve(fetchImpl(parsed.toString(), {
            ...(requestInit as RequestInit),
            signal,
            redirect: 'manual',
          }))
        : undiciSafeFetch(parsed.toString(), {
            ...(requestInit as RequestInit),
            signal,
            redirect: 'manual',
          }, {
            resolveImpl: deps.resolveImpl,
            env,
            ipFamily: currentInit?.ipFamily,
          });
      response = await raceWithSignal(exec, signal);
    } catch (err) {
      if (err instanceof SafeFetchError) throw err;
      if ((err as { name?: string })?.name === 'TimeoutError' ||
          (err as { name?: string })?.name === 'AbortError' ||
          signal?.aborted) {
        throw timeoutError();
      }
      throw upstreamError();
    }
    // S5: response palsu/mentah dari fetchImpl tidak boleh memicu TypeError mentah.
    if (
      !response ||
      typeof response.status !== 'number' ||
      !response.headers ||
      typeof response.headers.get !== 'function'
    ) {
      releaseTransport(response);
      throw upstreamError();
    }

    try {
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        const method = (requestInit.method ?? currentInit?.method ?? 'GET').toUpperCase();
        let target: URL;
        try {
          if (!location) throw new Error('missing location');
          target = new URL(location, parsed.toString());
        } catch {
          await cancelBody(response);
          throw blocked();
        }
        const targetOrigin = originOf(target.toString());
        const crossOrigin = targetOrigin !== originalOrigin || leftOriginalOrigin;
        const nonIdempotent = NON_IDEMPOTENT_METHODS.has(method);

        // S2: kebijakan default aman.
        // - non-idempoten: 301/302/303 tidak diikuti; 307/308 hanya same-origin.
        // - idempoten: ikuti, tetapi header sensitif & body tidak ikut lintas origin.
        let follow = true;
        if (nonIdempotent) {
          if (response.status === 307 || response.status === 308) {
            follow = !crossOrigin;
          } else {
            follow = false;
          }
        }
        if (!follow) {
          // Kembalikan respons 3xx apa adanya (status/header/body utuh, tanpa follow).
          const body = await readBounded(response, maxBytes, signal);
          return new Response(body as unknown as BodyInit, {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          });
        }
        if (crossOrigin) {
          // 301/302/303 pada method idempoten non-GET/HEAD → GET tanpa body.
          const convertToGet =
            !nonIdempotent && (response.status === 301 || response.status === 302 || response.status === 303) &&
            method !== 'GET' && method !== 'HEAD';
          currentInit = stripSensitiveHeaders(currentInit, true);
          if (convertToGet && currentInit) {
            currentInit = { ...currentInit, method: 'GET' };
          }
          leftOriginalOrigin = true;
        }
        await cancelBody(response);
        currentUrl = target.toString();
        continue;
      }

      const declared = Number(response.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > maxBytes) {
        await cancelBody(response);
        throw tooLarge();
      }
      const body = await readBounded(response, maxBytes, signal);
      return new Response(body as unknown as BodyInit, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } finally {
      // Agent undici dilepas SETELAH body dibaca/di-cancel, bukan saat header tiba.
      releaseTransport(response);
    }
  }

  throw tooManyRedirects();
}
