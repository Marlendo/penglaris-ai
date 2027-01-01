/** Konstanta Hashnode GraphQL (4av; adapter legacy `libraries/providers/hashnode/src/v1/social.adapter.ts`). */
export const HASHNODE_GQL_URL = 'https://gql.hashnode.com';
export const HASHNODE_AUTH_HEADER = 'Authorization';
export const HASHNODE_TITLE_MIN_CHARS = 6; // legacy HashnodeSettingsDto :28-31
export const HASHNODE_TITLE_MAX_CHARS = 255;
export const HASHNODE_BODY_MAX_CHARS = 10_000; // legacy maxLength() :26-28
export const HASHNODE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
export const HASHNODE_AUTH_RESPONSE_MAX_BYTES = 64 * 1024;
export const HASHNODE_PUBLISH_RESPONSE_MAX_BYTES = 256 * 1024;

/** Query daftar publikasi milik token itu sendiri (legacy :307-347, first:50). */
export const HASHNODE_PUBLICATIONS_QUERY =
  'query { me { publications (first: 50) { edges { node { id title } } } } }';

/** Mutasi teks dengan variables tervalidasi (kolom :362,:367,:383-386). */
export const HASHNODE_PUBLISH_MUTATION =
  'mutation PublishPost($input: CreatePostInput!) { publishPost(input: $input) { post { id url } } }';

/** Host Hashnode (`hashnode.com` / `hashnode.dev` dan subdomainnya), https, tanpa userinfo. */
export function isHashnodeReleaseUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  const host = parsed.hostname;
  const hashnodeHost = ['hashnode.com', 'hashnode.dev'].some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
  return parsed.protocol === 'https:' && hashnodeHost && !parsed.username && !parsed.password;
}
