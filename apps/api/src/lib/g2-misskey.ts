/**
 * Kontrak konstanta keluarga Misskey-API (G2b, A13):
 * `kernel/src/domains/social-families/misskey-base.ts:53,70-72,144-148,201-207,230-259,303-316`
 * + `providers/misskey` (:15-17) + `providers/sharkey` (:15-18).
 * Keduanya memakai API yang sama (MiAuth + notes/create); tanpa app registration.
 */
export const G2_MISSKEY_IDENTIFIERS = ['misskey', 'sharkey'] as const;
export type G2MisskeyIdentifier = (typeof G2_MISSKEY_IDENTIFIERS)[number];

export const G2_MISSKEY_MAX_LENGTH: Readonly<Record<G2MisskeyIdentifier, number>> = {
  misskey: 3000,
  sharkey: 3000,
};

export function isG2MisskeyIdentifier(value: unknown): value is G2MisskeyIdentifier {
  return typeof value === 'string' &&
    (G2_MISSKEY_IDENTIFIERS as readonly string[]).includes(value);
}

/** Subset teks dari scopes legacy (`write:notes, write:drive, read:account`) — tanpa write:drive. */
export const G2_MISSKEY_SCOPES = ['write:notes', 'read:account'] as const;
export const G2_MISSKEY_APP_NAME = 'Penglaris AI';

export const G2_MISSKEY_PATHS = {
  meta: '/api/meta',
  notesCreate: '/api/notes/create',
} as const;
/** Path dinamis HANYA dari state CSPRNG 128-bit yang dibuat server (A13). */
export const G2_MISSKEY_CHECK_PATH_PATTERN = /^\/api\/miauth\/([a-f0-9]{32})\/check$/;

export const G2_MISSKEY_STATE_TTL_SECONDS = 3600;
export const G2_MISSKEY_STATE_KEY_PREFIX = 'g2:state:misskey:';
export const G2_MISSKEY_META_VERSION_MAX_CHARS = 64;
export const G2_MISSKEY_TOKEN_MAX_CHARS = 4096;
export const G2_MISSKEY_ACCOUNT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const G2_MISSKEY_NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const G2_MISSKEY_AUTH_RESPONSE_MAX_BYTES = 64 * 1024;
export const G2_MISSKEY_PUBLISH_RESPONSE_MAX_BYTES = 256 * 1024;
