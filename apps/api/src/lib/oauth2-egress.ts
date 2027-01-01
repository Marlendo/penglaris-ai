import { randomToken } from './crypto';
import { safeFetch, webhookTimeoutMs, type ResolveImpl } from './safe-fetch';

/**
 * Egress terpin generik untuk provider OAuth2 host-tetap (4al).
 * - URL wajib literal terpin atau pola host-literal terikat; tidak pernah
 *   berasal dari input user/org maupun `redirect_uri` config.
 * - `safeFetch` dengan `maxBytes` + `timeoutMs` eksplisit, tanpa
 *   `allowLoopbackHttp`, tanpa stream, tanpa `fetchImpl/resolveImpl` produksi.
 * - `followRedirects: false` pada publish (M8): semua 3xx gagal, leg kedua
 *   tidak pernah menerima request. Token/user-info memakai default library.
 */
export interface ProviderEgressDeps {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  resolveImpl?: ResolveImpl;
  /** Test-only: mengamati `timeoutMs` eksplisit yang diteruskan ke safeFetch. */
  timeoutSignalFactory?: (ms: number) => AbortSignal;
}

/** Error generik tanpa body/URL/token provider; `status` hanya untuk klasifikasi 401. */
export class ProviderHttpError extends Error {
  constructor(readonly status: number, message = 'Layanan channel sementara tidak tersedia.') {
    super(message);
    this.name = 'ProviderHttpError';
  }
}

export type ProviderHttpErrorClass = new (status: number) => ProviderHttpError;

export interface PinnedEgressConfig {
  identifier: string;
  allowedUrls: readonly string[];
  allowedPatterns?: readonly RegExp[];
  authResponseMaxBytes: number;
  publishResponseMaxBytes: number;
  errorClass?: ProviderHttpErrorClass;
}

export interface PinnedEgress {
  assertUrl(url: string, maxBytes: number): void;
  jsonFetch<T>(
    url: string,
    init?: {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      maxBytes?: number;
      timeoutMs?: number;
      followRedirects?: boolean;
    },
  ): Promise<T>;
  multipartFetch<T>(
    url: string,
    init: {
      body: Uint8Array;
      contentType: string;
      headers: Record<string, string>;
      timeoutMs: number;
      maxBytes?: number;
    },
  ): Promise<T>;
}

const encoder = new TextEncoder();

/** Multipart manual bytes: satu field bytes pertama + field JSON berikutnya, tanpa stream. */
export function buildMultipartBytes(input: {
  bytes: Uint8Array;
  mimeType: string;
  fieldName: string;
  filename: string;
  trailingFields: Array<{ name: string; value: string; contentType?: string }>;
}): { body: Uint8Array; contentType: string } {
  const boundary = randomToken(16);
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="${input.fieldName}"; filename="${input.filename}"\r\n` +
    `Content-Type: ${input.mimeType}\r\n\r\n`;
  let middle = '';
  for (const field of input.trailingFields) {
    middle +=
      `\r\n--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${field.name}"\r\n` +
      (field.contentType ? `Content-Type: ${field.contentType}\r\n` : '') +
      `\r\n${field.value}\r\n`;
  }
  middle += `--${boundary}--\r\n`;
  const a = encoder.encode(head);
  const b = encoder.encode(middle);
  const body = new Uint8Array(a.length + input.bytes.length + b.length);
  body.set(a, 0);
  body.set(input.bytes, a.length);
  body.set(b, a.length + input.bytes.length);
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

export function createPinnedEgress(
  config: PinnedEgressConfig,
  deps: ProviderEgressDeps = {},
): PinnedEgress {
  const allow = new Set(config.allowedUrls);
  const patterns = config.allowedPatterns ?? [];
  const HttpError = config.errorClass ?? ProviderHttpError;

  function assertUrl(url: string, maxBytes: number): void {
    if (
      (typeof url !== 'string' || (!allow.has(url) && !patterns.some((p) => p.test(url)))) ||
      !(Number.isFinite(maxBytes) && maxBytes > 0)
    ) {
      throw new Error(`invalid ${config.identifier} endpoint`);
    }
  }

  function safeFetchDeps() {
    const env = deps.env ?? process.env;
    return {
      env,
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
      ...(deps.timeoutSignalFactory ? { timeoutSignalFactory: deps.timeoutSignalFactory } : {}),
    };
  }

  async function jsonFetch<T>(
    url: string,
    init: {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      maxBytes?: number;
      timeoutMs?: number;
      followRedirects?: boolean;
    } = {},
  ): Promise<T> {
    const env = deps.env ?? process.env;
    const maxBytes = init.maxBytes ?? config.authResponseMaxBytes;
    assertUrl(url, maxBytes);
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
          ...(init.followRedirects === false ? { followRedirects: false } : {}),
        },
        safeFetchDeps(),
      );
    } catch {
      throw new HttpError(0);
    }
    if (!response.ok) throw new HttpError(response.status);
    try {
      return await response.json() as T;
    } catch {
      throw new HttpError(0);
    }
  }

  async function multipartFetch<T>(
    url: string,
    init: {
      body: Uint8Array;
      contentType: string;
      headers: Record<string, string>;
      timeoutMs: number;
      maxBytes?: number;
    },
  ): Promise<T> {
    const maxBytes = init.maxBytes ?? config.publishResponseMaxBytes;
    assertUrl(url, maxBytes);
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
        safeFetchDeps(),
      );
    } catch {
      throw new HttpError(0);
    }
    if (!response.ok) throw new HttpError(response.status);
    try {
      return await response.json() as T;
    } catch {
      throw new HttpError(0);
    }
  }

  return { assertUrl, jsonFetch, multipartFetch };
}
