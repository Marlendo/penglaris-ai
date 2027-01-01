import net from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';
import { assertSafeUrlShape, isBlockedIp } from './webhook-url';

/**
 * Port SSRF-safe ke runtime Bun. Pilihan (a): validasi URL + resolusi DNS
 * (lookup all) sebelum fetch asli dengan Bun.fetch. Bun 1.4.5 tidak mendukung
 * undici Agent/dispatcher (DNS pinning) pada global fetch, dan tidak ada opsi
 * TLS servername + IP-pin yang dapat dibuktikan — sehingga residu TOCTOU /
 * DNS-rebinding masih ada antara pemeriksaan DNS dan koneksi Bun.fetch.
 * TIDAK setara dengan ssrf.safe.dispatcher.ts di Node/undici.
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
];

export type SafeFetchErrorCode =
  | 'BLOCKED_URL'
  | 'TIMEOUT'
  | 'TOO_MANY_REDIRECTS'
  | 'RESPONSE_TOO_LARGE'
  | 'UPSTREAM_ERROR';

/** Error internal: pesan sengaja generik (tanpa IP/host/URL) untuk caller eksternal. */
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

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function stripCredentialHeaders(init: SafeFetchInit | undefined): SafeFetchInit | undefined {
  if (!init?.headers) return init;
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
    if (!CREDENTIAL_HEADER_NAMES.includes(key.toLowerCase())) out[key] = value;
  }
  next.headers = out;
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

async function readBounded(
  response: Response,
  maxBytes: number,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  const body = response.body;
  if (!body || typeof body.getReader !== 'function') {
    const fallback = new Uint8Array(await response.arrayBuffer());
    if (fallback.byteLength > maxBytes) throw tooLarge();
    return fallback;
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
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(chunk);
    }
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

function timeoutError(): SafeFetchError {
  return new SafeFetchError('TIMEOUT', 'safeFetch: permintaan melebihi batas waktu atau dibatalkan.');
}

export async function safeFetch(
  url: string,
  init?: SafeFetchInit,
  deps: SafeFetchDeps = {},
): Promise<Response> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const callerSignal = init?.signal ?? undefined;
  const callerOwnsDeadline = init?.timeoutMs === 0 && !!callerSignal;
  const timeoutMs = callerOwnsDeadline
    ? 0
    : init?.timeoutMs !== undefined && Number.isFinite(init.timeoutMs)
      ? Math.min(init.timeoutMs, MAX_CALLER_TIMEOUT_MS)
      : outboundTimeoutMs(env);
  const signal = callerOwnsDeadline
    ? callerSignal
    : withTimeoutSignal(callerSignal, (deps.timeoutSignalFactory ?? AbortSignal.timeout)(timeoutMs));
  const maxBytes = init?.maxBytes ?? DEFAULT_MAX_RESPONSE_BYTES;

  let currentUrl = url;
  const originalOrigin = originOf(url);
  let currentInit: SafeFetchInit | undefined = init;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let parsed: URL;
    try {
      parsed = assertSafeUrlShape(currentUrl, { allowLoopbackHttp: init?.allowLoopbackHttp }, env);
    } catch {
      throw blocked();
    }
    await assertResolvedSafe(parsed, currentInit, deps, env);

    const {
      timeoutMs: _timeoutMs,
      ipFamily: _ipFamily,
      allowLoopbackHttp: _allowLoopbackHttp,
      maxBytes: _maxBytes,
      ...requestInit
    } = currentInit ?? {};

    let response: Response;
    try {
      response = await fetchImpl(currentUrl, {
        ...(requestInit as RequestInit),
        signal,
        redirect: 'manual',
      });
    } catch (err) {
      const name = (err as { name?: string })?.name;
      if (name === 'TimeoutError' || name === 'AbortError' || signal?.aborted) {
        throw timeoutError();
      }
      throw new SafeFetchError('UPSTREAM_ERROR', 'safeFetch: permintaan upstream gagal.');
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw blocked();
      try {
        currentUrl = new URL(location, currentUrl).toString();
      } catch {
        throw blocked();
      }
      if (originalOrigin && originOf(currentUrl) !== originalOrigin) {
        currentInit = stripCredentialHeaders(currentInit);
      }
      continue;
    }

    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge();
    const body = await readBounded(response, maxBytes, signal);
    return new Response(body as unknown as BodyInit, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }

  throw tooManyRedirects();
}
