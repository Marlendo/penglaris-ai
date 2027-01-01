/** Konstanta host-literal & validasi untuk channel direct G3 (API-key statis). */
export const DEVTO_ARTICLES_URL = 'https://dev.to/api/articles';
export const DEVTO_USERS_ME_URL = 'https://dev.to/api/users/me';
export const DEVTO_API_KEY_HEADER = 'api-key';
export const DEVTO_STATELESS = true; // authType:'direct', refreshToken kosong (legacy :33,:65-75)
export const DEVTO_ACCOUNT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const DEVTO_POST_ID_PATTERN = /^[0-9]{1,32}$/;
export const DEVTO_TITLE_MAX_CHARS = 255;
export const DEVTO_BODY_MAX_CHARS = 100_000; // legacy maxLength() :24-26
export const DEVTO_AUTH_RESPONSE_MAX_BYTES = 64 * 1024;
export const DEVTO_PUBLISH_RESPONSE_MAX_BYTES = 2 * 1024 * 1024;

/** Konstanta host-literal & enum untuk Medium (G3, 4at; adapter :140,:183-211). */
export const MEDIUM_ME_URL = 'https://api.medium.com/v1/me';
export const MEDIUM_USER_POSTS_URL_PREFIX = 'https://api.medium.com/v1/users/';
export const MEDIUM_USER_POSTS_URL_PATTERN =
  /^https:\/\/api\.medium\.com\/v1\/users\/([A-Za-z0-9_-]{1,64})\/posts$/;
export const MEDIUM_AUTH_HEADER = 'Authorization';
export const MEDIUM_ACCOUNT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const MEDIUM_POST_ID_PATTERN = /^[a-f0-9]{8,64}$/;
export const MEDIUM_PUBLISH_STATUS_VALUES = ['public', 'draft'] as const;
export const MEDIUM_TITLE_MAX_CHARS = 255;
export const MEDIUM_BODY_MAX_CHARS = 100_000; // legacy maxLength() :42-44
export const MEDIUM_AUTH_RESPONSE_MAX_BYTES = 64 * 1024;
export const MEDIUM_PUBLISH_RESPONSE_MAX_BYTES = 2 * 1024 * 1024;
