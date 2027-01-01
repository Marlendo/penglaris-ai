/**
 * Konstanta Bluesky ATProto XRPC teks-saja (4aw;
 * `libraries/providers/bluesky/src/v1/social.adapter.ts:258-282,303-325,366-426,477-510`).
 * Host LITERAL `https://bsky.social` untuk sesi & publish — tidak ada entryway
 * dinamis dari respons/konfigurasi user.
 */
export const BLUESKY_SERVICE_URL = 'https://bsky.social';
export const BLUESKY_CREATE_SESSION_URL = `${BLUESKY_SERVICE_URL}/xrpc/com.atproto.server.createSession`;
export const BLUESKY_CREATE_RECORD_URL = `${BLUESKY_SERVICE_URL}/xrpc/com.atproto.repo.createRecord`;
export const BLUESKY_AUTH_HEADER = 'Authorization';
export const BLUESKY_COLLECTION = 'app.bsky.feed.post';
export const BLUESKY_MAX_GRAPHEMES = 300; // legacy maxLength() :280-282
export const BLUESKY_DID_PATTERN = /^did:[a-z0-9]+:[A-Za-z0-9._:%-]{1,256}$/;
export const BLUESKY_RKEY_PATTERN = /^[A-Za-z0-9._~-]{1,128}$/;
export const BLUESKY_URI_PATTERN =
  /^at:\/\/(did:[a-z0-9]+:[A-Za-z0-9._:%-]{1,256})\/app\.bsky\.feed\.post\/([A-Za-z0-9._~-]{1,128})$/;
export const BLUESKY_AUTH_RESPONSE_MAX_BYTES = 64 * 1024;
export const BLUESKY_PUBLISH_RESPONSE_MAX_BYTES = 256 * 1024;

/** Hitung grapheme sesuai batas ATProto/Bluesky (Intl.Segmenter, tanpa dependensi baru). */
export function countBlueskyGraphemes(text: string): number {
  if (typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
    let count = 0;
    for (const _ of segmenter.segment(text)) count++;
    return count;
  }
  return Array.from(text).length;
}

/**
 * `releaseURL` HANYA dari `uri` at:// pada respons createRecord: did + rkey
 * diekstrak & divalidasi, lalu dibangun `https://bsky.app/profile/<did>/post/<rkey>`.
 * Template profil lokal / internalId TIDAK pernah dipakai (pelajaran Twitch).
 */
export function buildBlueskyReleaseUrl(uri: unknown, expectedDid?: string): {
  releaseURL: string;
  externalId: string;
} {
  if (typeof uri !== 'string') throw new Error('invalid bluesky uri');
  const match = BLUESKY_URI_PATTERN.exec(uri);
  if (!match) throw new Error('invalid bluesky uri');
  const [, did, rkey] = match;
  if (!BLUESKY_DID_PATTERN.test(did) || !BLUESKY_RKEY_PATTERN.test(rkey)) {
    throw new Error('invalid bluesky uri');
  }
  if (expectedDid !== undefined && did !== expectedDid) throw new Error('invalid bluesky uri');
  return {
    releaseURL: `https://bsky.app/profile/${did}/post/${rkey}`,
    externalId: uri,
  };
}
