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
        timeoutMs: webhookTimeoutMs(env),
        maxBytes,
      },
      {
        env,
        ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
        ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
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
