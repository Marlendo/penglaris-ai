import {
  buildMultipartBytes,
  createPinnedEgress,
  ProviderHttpError,
  type PinnedEgress,
  type ProviderEgressDeps,
} from './oauth2-egress';
import {
  TUMBLR_AUTH_RESPONSE_MAX_BYTES,
  TUMBLR_POSTS_URL_PATTERN,
  TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
  TUMBLR_TOKEN_URL,
  TUMBLR_USER_INFO_URL,
} from './oauth2-providers';

/** Kompatibilitas pilot: egress Tumblr kini memakai mesin terpin generik 4al. */
export type TumblrEgressDeps = ProviderEgressDeps;
export class TumblrHttpError extends ProviderHttpError {
  constructor(status: number) {
    super(status, 'Layanan Tumblr sementara tidak tersedia.');
    this.name = 'TumblrHttpError';
  }
}

const STATIC_URLS = [TUMBLR_TOKEN_URL, TUMBLR_USER_INFO_URL];
const POSTS_PATTERN = /^https:\/\/api\.tumblr\.com\/v2\/blog\/[a-z0-9][a-z0-9-]{0,127}\/posts$/;

/** `allowedPatterns` hanya host literal + segmen blog tervalidasi (P1-2/M5). */
function tumblrEgress(deps: TumblrEgressDeps = {}): PinnedEgress {
  return createPinnedEgress(
    {
      identifier: 'tumblr',
      allowedUrls: STATIC_URLS,
      allowedPatterns: [POSTS_PATTERN],
      authResponseMaxBytes: TUMBLR_AUTH_RESPONSE_MAX_BYTES,
      publishResponseMaxBytes: TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
      errorClass: TumblrHttpError,
    },
    deps,
  );
}

function assertTumblrEndpoint(url: string, maxBytes: number): void {
  if (!STATIC_URLS.includes(url)) {
    const match = TUMBLR_POSTS_URL_PATTERN.exec(url);
    if (!match || !POSTS_PATTERN.test(url)) throw new Error('invalid tumblr endpoint');
  }
  if (!(Number.isFinite(maxBytes) && maxBytes > 0)) throw new Error('invalid max bytes');
}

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
  assertTumblrEndpoint(url, init.maxBytes ?? TUMBLR_AUTH_RESPONSE_MAX_BYTES);
  return tumblrEgress(deps).jsonFetch<T>(url, init);
}

export { TUMBLR_AUTH_RESPONSE_MAX_BYTES, TUMBLR_PUBLISH_RESPONSE_MAX_BYTES };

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
  const ext = input.mimeType === 'image/png' ? 'png' : input.mimeType === 'image/gif' ? 'gif' : 'jpg';
  return buildMultipartBytes({
    bytes: input.bytes,
    mimeType: input.mimeType,
    fieldName: 'media-0',
    filename: `media-0.${ext}`,
    trailingFields: [
      { name: 'json', value: JSON.stringify(input.payload), contentType: 'application/json' },
    ],
  });
}

/**
 * Egress publish multipart (M4/M8): URL literal terpin, `followRedirects: false`
 * (semua 3xx = gagal, leg kedua tidak pernah menerima request), body Uint8Array
 * bukan stream, `timeoutMs` proporsional eksplisit, `maxBytes` respons 2 MiB.
 */
export function tumblrMultipartFetch<T>(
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
  assertTumblrEndpoint(url, init.maxBytes ?? TUMBLR_PUBLISH_RESPONSE_MAX_BYTES);
  return tumblrEgress(deps).multipartFetch<T>(url, init);
}
