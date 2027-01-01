import { TUMBLR_OAUTH_SPEC } from './oauth2-providers';
import { resolveHostPinnedRedirectUri, type OAuth2State } from './oauth2-provider-spec';

/**
 * Kompatibilitas pilot Tumblr (SA §3.2-3.4, P1-2/P1-3): seluruh konstanta
 * & validator kini berasal dari spesifikasi framework host-tetap 4al.
 */
export {
  TUMBLR_AUTHORIZE_URL,
  TUMBLR_TOKEN_URL,
  TUMBLR_USER_INFO_URL,
  TUMBLR_SCOPES,
  TUMBLR_STATE_TTL_SECONDS,
  TUMBLR_STATE_KEY_PREFIX,
  TUMBLR_CALLBACK_PATH,
  TUMBLR_BLOG_NAME_PATTERN,
  TUMBLR_POST_ID_PATTERN,
  TUMBLR_AUTH_RESPONSE_MAX_BYTES,
  TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
  assertTumblrBlogName,
  assertTumblrPostId,
} from './oauth2-providers';

export type TumblrOAuthState = OAuth2State;

export function resolveTumblrRedirectUri(configRedirectUri?: string | null): string {
  return resolveHostPinnedRedirectUri(TUMBLR_OAUTH_SPEC, configRedirectUri);
}
