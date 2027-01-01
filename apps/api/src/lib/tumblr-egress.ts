import { randomToken } from './crypto';
import { safeFetch, webhookTimeoutMs, type ResolveImpl } from './safe-fetch';
import { SafeFetchError } from './safe-fetch-errors';
import {
  TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
  TUMBLR_AUTH_RESPONSE_MAX_BYTES,
  TUMBLR_TOKEN_URL,
  TUMBLR_USER_INFO_URL,
  TUMBLR_BLOG_NAME_PATTERN,
} from './tumblr-oauth';

/**
 * Egress S7 pilot Tumblr: setiap panggilan memakai `safeFetch` dengan URL
 * literal terpin, `timeoutMs: webhookTimeoutMs()`, `maxBytes` eksplisit,
 * tanpa `allowLoopbackHttp`, dan tanpa `fetchImpl/resolveImpl` di produksi.
 * Injeksi `fetchImpl/resolveImpl` hanya lapis service untuk test.
 */
export interface TumblrEgressDeps {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  resolveImpl?: ResolveImpl;
  /** Test-only: mengamati `timeoutMs` eksplisit yang diteruskan ke safeFetch. */
  timeoutSignalFactory?: (ms: number) => AbortSignal;
}

/** Error generik tanpa body/URL/token provider; `status` hanya untuk klasifikasi 401. */
export class TumblrHttpError extends Error {
  constructor(readonly status: number) {
    super('Layanan Tumblr sementara tidak tersedia.');
    this.name = 'TumblrHttpError';
  }
}

const STATIC_URLS = new Set([TUMBLR_TOKEN_URL, TUMBLR_USER_INFO_URL]);

function assertPinnedUrl(url: string, maxBytes: number): void {
  if (!STATIC_URLS.has(url)) {
    const match = /^https:\/\/api\.tumblr\.com\/v2\/blog\/([a-z0-9-]+)\/posts$/.exec(url);
    if (!match || !TUMBLR_BLOG_NAME_PATTERN.test(match[1])) {
      throw new Error('invalid tumblr endpoint');
    }
  }
  if (!(Number.isFinite(maxBytes) && maxBytes > 0)) throw new Error('invalid max bytes');
}

/** Response non-2xx (termasuk 3xx yang dikembalikan safeFetch untuk POST) = gagal sebelum parse JSON. */
export async function tumblrJsonFetch<T>(
  url: string,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    maxBytes?: number;
    timeoutMs?: number;
  },
  deps: TumblrEgressDeps = {},
): Promise<T> {
  const env = deps.env ?? process.env;
  const maxBytes = init.maxBytes ?? TUMBLR_AUTH_RESPONSE_MAX_BYTES;
  assertPinnedUrl(url, maxBytes);
  let response: Response;
  try {
    response = await safeFetch(
      url,
      {
        ...(init.method ? { method: init.method } : {}),
        ...(init.headers ? { headers: init.headers } : {}),
        ...(init.body !== undefined ? { body: init.body } : {}),
        timeoutMs: init.timeoutMs ?? webhookTimeoutMs(env),
        maxBytes,
      },
      {
        env,
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
        ...(deps.timeoutSignalFactory ? { timeoutSignalFactory: deps.timeoutSignalFactory } : {}),
      },
    );
  } catch {
    throw new TumblrHttpError(0);
  }
  if (!response.ok) {
    throw new TumblrHttpError(response.status);
  }
  try {
    return await response.json() as T;
  } catch {
    throw new TumblrHttpError(0);
  }
}

export { TUMBLR_AUTH_RESPONSE_MAX_BYTES, TUMBLR_PUBLISH_RESPONSE_MAX_BYTES };

const encoder = new TextEncoder();

export interface TumblrNpfPayload {
  content: Array<Record<string, unknown>>;
  state: 'published';
}

/** Whitelist isi payload (M6): hanya blok teks opsional + blok image, state published. */
export function buildTumblrNpfPayload(input: {
  caption: string;
  photo?: { mimeType: string; identifier: string; alt?: string };
}): TumblrNpfPayload {
  const content: Array<Record<string, unknown>> = [];
  if (input.caption) content.push({ type: 'text', text: input.caption });
  if (input.photo) {
    content.push({
      type: 'image',
      media: [{ type: input.photo.mimeType, identifier: input.photo.identifier }],
      ...(input.photo.alt ? { alt_text: input.photo.alt } : {}),
    });
  }
  return { content, state: 'published' };
}

/**
 * Multipart manual bytes (M4): field tetap `media-0` + `json`, nama file tetap,
 * boundary acak CSPRNG, tanpa stream. Bytes identik dapat dibangun ulang pada
 * retry-401; ukuran total diketahui persis sebelum kirim.
 */
export function buildTumblrMultipart(input: {
  bytes: Uint8Array;
  mimeType: string;
  payload: TumblrNpfPayload;
}): { body: Uint8Array; contentType: string } {
  const boundary = randomToken(16);
  const ext = input.mimeType === 'image/png' ? 'png' : input.mimeType === 'image/gif' ? 'gif' : 'jpg';
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="media-0"; filename="media-0.${ext}"\r\n` +
    `Content-Type: ${input.mimeType}\r\n\r\n`;
  const middle =
    `\r\n--${boundary}\r\n` +
    `Content-Disposition: form-data; name="json"\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${JSON.stringify(input.payload)}\r\n` +
    `--${boundary}--\r\n`;
  const a = encoder.encode(head);
  const b = encoder.encode(middle);
  const body = new Uint8Array(a.length + input.bytes.length + b.length);
  body.set(a, 0);
  body.set(input.bytes, a.length);
  body.set(b, a.length + input.bytes.length);
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

/**
 * Egress publish multipart (M4/M8): URL literal terpin, `followRedirects: false`
 * (semua 3xx = gagal, leg kedua tidak pernah menerima request), body Uint8Array
 * bukan stream, `timeoutMs` proporsional eksplisit, `maxBytes` respons 2 MiB.
 */
export async function tumblrMultipartFetch<T>(
  url: string,
  init: {
    body: Uint8Array;
    contentType: string;
    headers: Record<string, string>;
    timeoutMs: number;
    maxBytes?: number;
  },
  deps: TumblrEgressDeps = {},
): Promise<T> {
  const env = deps.env ?? process.env;
  const maxBytes = init.maxBytes ?? TUMBLR_PUBLISH_RESPONSE_MAX_BYTES;
  assertPinnedUrl(url, maxBytes);
  if (!(Number.isFinite(init.timeoutMs) && init.timeoutMs > 0 && init.timeoutMs <= 300_000)) {
    throw new Error('invalid publish timeout');
  }
  let response: Response;
  try {
    response = await safeFetch(
      url,
      {
        method: 'POST',
        headers: { ...init.headers, 'Content-Type': init.contentType },
        body: init.body as unknown as BodyInit,
        timeoutMs: init.timeoutMs,
        maxBytes,
        followRedirects: false,
      },
      {
        env,
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
        ...(deps.timeoutSignalFactory ? { timeoutSignalFactory: deps.timeoutSignalFactory } : {}),
      },
    );
  } catch {
    throw new TumblrHttpError(0);
  }
  if (!response.ok) throw new TumblrHttpError(response.status);
  try {
    return await response.json() as T;
  } catch {
    throw new TumblrHttpError(0);
  }
}
