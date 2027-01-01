import { AppError } from '@penglaris/domain';

/**
 * Konstanta host literal & validasi pilot Tumblr (SA §3.2-3.4,
 * security P1-2/P1-3). Tidak satu pun URL berasal dari input user/org selain
 * path blog yang divalidasi ketat.
 */
export const TUMBLR_AUTHORIZE_URL = 'https://www.tumblr.com/oauth2/authorize';
export const TUMBLR_TOKEN_URL = 'https://api.tumblr.com/v2/oauth2/token';
export const TUMBLR_USER_INFO_URL = 'https://api.tumblr.com/v2/user/info';
export const TUMBLR_SCOPES = 'basic offline_access';
export const TUMBLR_STATE_TTL_SECONDS = 3600;
export const TUMBLR_STATE_KEY_PREFIX = 'oauth:state:tumblr:';
export const TUMBLR_CALLBACK_PATH = '/integrations/social/tumblr';
export const TUMBLR_BLOG_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,127}$/;
export const TUMBLR_POST_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/** Batas respons eksplisit per panggilan (S7): 64 KiB untuk token/user-info, 2 MiB untuk publish. */
export const TUMBLR_AUTH_RESPONSE_MAX_BYTES = 64 * 1024;
export const TUMBLR_PUBLISH_RESPONSE_MAX_BYTES = 2 * 1024 * 1024;

export interface TumblrOAuthState {
  orgId: string;
  userId: string;
  providerConfigId: string;
  createdAt: number;
}

/**
 * `redirect_uri` HANYA turunan origin operator (`PUBLIC_BASE_URL` atau
 * `FRONTEND_URL`) + path persis `/integrations/social/tumblr` (P1-2).
 * Bila config org mengisi `redirectUri`, nilainya wajib identik persis —
 * selain itu 409 generik tanpa menerbitkan authorize URL. Tidak pernah
 * di-fetch atau dipakai sebagai base URL.
 */
export function resolveTumblrRedirectUri(configRedirectUri?: string | null): string {
  const raw = (process.env.PUBLIC_BASE_URL || process.env.FRONTEND_URL || '').trim();
  let origin: string;
  try {
    const parsed = new URL(raw);
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.username || parsed.password || parsed.search || parsed.hash ||
      parsed.pathname !== '/' && parsed.pathname !== ''
    ) {
      throw new Error('invalid operator origin');
    }
    origin = parsed.origin;
  } catch {
    throw new AppError(409, 'CONFLICT', 'Konfigurasi URL publik belum tersedia.');
  }
  const expected = `${origin}${TUMBLR_CALLBACK_PATH}`;
  if (configRedirectUri !== undefined && configRedirectUri !== null && configRedirectUri !== '') {
    if (configRedirectUri !== expected) {
      throw new AppError(409, 'CONFLICT', 'Konfigurasi redirect URI tidak diizinkan.');
    }
  }
  return expected;
}

/** Validasi segmen path blog (P1-2): menolak `/`, `?`, `%2f`, spasi, dll. */
export function assertTumblrBlogName(name: unknown): string {
  if (typeof name !== 'string' || !TUMBLR_BLOG_NAME_PATTERN.test(name)) {
    throw new AppError(409, 'CONFLICT', 'Identitas blog Tumblr tidak valid.');
  }
  return name;
}

export function assertTumblrPostId(id: unknown): string {
  const text = typeof id === 'number' && Number.isFinite(id) ? String(id) : id;
  if (typeof text !== 'string' || !TUMBLR_POST_ID_PATTERN.test(text)) {
    throw new Error('invalid provider post id');
  }
  return text;
}
