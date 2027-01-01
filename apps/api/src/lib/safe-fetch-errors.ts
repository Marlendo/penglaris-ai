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

export const blocked = () =>
  new SafeFetchError('BLOCKED_URL', 'safeFetch: tujuan diblokir oleh kebijakan alamat.');
export const tooManyRedirects = () =>
  new SafeFetchError('TOO_MANY_REDIRECTS', 'safeFetch: terlalu banyak redirect.');
export const tooLarge = () =>
  new SafeFetchError('RESPONSE_TOO_LARGE', 'safeFetch: respons melebihi batas ukuran.');
export const timeoutError = () =>
  new SafeFetchError('TIMEOUT', 'safeFetch: permintaan melebihi batas waktu atau dibatalkan.');
export const upstreamError = () =>
  new SafeFetchError('UPSTREAM_ERROR', 'safeFetch: permintaan upstream gagal.');
