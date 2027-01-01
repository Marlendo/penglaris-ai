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
