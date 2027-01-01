/**
 * Kontrak konstanta keluarga Mastodon-API (G2a):
 * `mastodon-base.ts:31-46`, `akkoma/src/v1/social.adapter.ts:18-20`,
 * `friendica/src/v1/social.adapter.ts:18-20`,
 * `gotosocial/src/v1/social.adapter.ts:18-20`.
 * Semua endpoint adalah path konstan di atas hostname kanonis tersimpan —
 * TIDAK ADA discovery URL dari respons instance.
 */
export const G2_MASTODON_IDENTIFIERS = ['mastodon', 'akkoma', 'friendica', 'gotosocial'] as const;
export type G2MastodonIdentifier = (typeof G2_MASTODON_IDENTIFIERS)[number];

export const G2_MASTODON_MAX_LENGTH: Readonly<Record<G2MastodonIdentifier, number>> = {
  mastodon: 500,
  akkoma: 5000,
  friendica: 5000,
  gotosocial: 5000,
};

export function isG2MastodonIdentifier(value: unknown): value is G2MastodonIdentifier {
  return typeof value === 'string' &&
    (G2_MASTODON_IDENTIFIERS as readonly string[]).includes(value);
}

/** Subset teks dari scopes granular legacy (`mastodon-base.ts:31-38`): tanpa write:media & write:favourites. */
export const G2_MASTODON_SCOPES = [
  'read:statuses',
  'read:accounts',
  'write:statuses',
  'profile',
] as const;
export const G2_MASTODON_SCOPE_FORM = G2_MASTODON_SCOPES.join(' ');
export const G2_MASTODON_SCOPE_QUERY = G2_MASTODON_SCOPES.join('+');

export const G2_MASTODON_PATHS = {
  apps: '/api/v1/apps',
  authorize: '/oauth/authorize',
  token: '/oauth/token',
  verify: '/api/v1/accounts/verify_credentials',
  statuses: '/api/v1/statuses',
} as const;

export const G2_MASTODON_STATE_TTL_SECONDS = 3600;
export const G2_MASTODON_STATE_KEY_PREFIX = 'g2:state:mastodon:';
export const G2_MASTODON_CLIENT_MAX_CHARS = 256;
export const G2_MASTODON_TOKEN_MAX_CHARS = 4096;
export const G2_MASTODON_ACCOUNT_ID_PATTERN = /^[0-9]{1,64}$/;
export const G2_MASTODON_AUTH_RESPONSE_MAX_BYTES = 64 * 1024;
export const G2_MASTODON_PUBLISH_RESPONSE_MAX_BYTES = 256 * 1024;
export const G2_MASTODON_APP_NAME = 'Penglaris AI';
