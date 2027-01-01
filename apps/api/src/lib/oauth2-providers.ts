import { AppError } from '@penglaris/domain';
import {
  SHARED_AUTH_RESPONSE_MAX_BYTES,
  SHARED_PUBLISH_RESPONSE_MAX_BYTES,
  type HostPinnedOAuthProviderSpec,
} from './oauth2-provider-spec';

/** Host-literal & segment validation untuk pilot Tumblr (P1-2). */
export const TUMBLR_AUTHORIZE_URL = 'https://www.tumblr.com/oauth2/authorize';
export const TUMBLR_TOKEN_URL = 'https://api.tumblr.com/v2/oauth2/token';
export const TUMBLR_USER_INFO_URL = 'https://api.tumblr.com/v2/user/info';
export const TUMBLR_SCOPES = 'basic offline_access';
export const TUMBLR_STATE_TTL_SECONDS = 3600;
export const TUMBLR_STATE_KEY_PREFIX = 'oauth:state:tumblr:';
export const TUMBLR_CALLBACK_PATH = '/integrations/social/tumblr';
export const TUMBLR_BLOG_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,127}$/;
export const TUMBLR_POST_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
export const TUMBLR_AUTH_RESPONSE_MAX_BYTES = SHARED_AUTH_RESPONSE_MAX_BYTES;
export const TUMBLR_PUBLISH_RESPONSE_MAX_BYTES = SHARED_PUBLISH_RESPONSE_MAX_BYTES;
export const TUMBLR_POSTS_URL_PATTERN = /^https:\/\/api\.tumblr\.com\/v2\/blog\/([a-z0-9-]+)\/posts$/;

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

/** Host-literal & segment validation untuk channel bukti G1a Kick. */
export const KICK_AUTHORIZE_URL = 'https://id.kick.com/oauth/authorize';
export const KICK_TOKEN_URL = 'https://id.kick.com/oauth/token';
export const KICK_USER_INFO_URL = 'https://api.kick.com/public/v1/users';
export const KICK_CHAT_URL = 'https://api.kick.com/public/v1/chat';
export const KICK_SCOPES = 'chat:write user:read channel:read';
export const KICK_STATE_TTL_SECONDS = 3600;
export const KICK_STATE_KEY_PREFIX = 'oauth:state:kick:';
export const KICK_CALLBACK_PATH = '/integrations/social/kick';
export const KICK_USER_ID_PATTERN = /^[0-9]{1,32}$/;
export const KICK_CHANNEL_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const KICK_MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
export const KICK_AUTH_RESPONSE_MAX_BYTES = SHARED_AUTH_RESPONSE_MAX_BYTES;
export const KICK_PUBLISH_RESPONSE_MAX_BYTES = SHARED_PUBLISH_RESPONSE_MAX_BYTES;
export const KICK_MAX_MESSAGE_CHARS = 500;

export function assertKickUserId(id: unknown): string {
  const text = typeof id === 'number' && Number.isFinite(id) ? String(id) : id;
  if (typeof text !== 'string' || !KICK_USER_ID_PATTERN.test(text)) {
    throw new AppError(409, 'CONFLICT', 'Identitas akun Kick tidak valid.');
  }
  return text;
}

export function assertKickChannel(name: unknown): string {
  if (typeof name !== 'string' || !KICK_CHANNEL_PATTERN.test(name)) {
    throw new Error('invalid kick channel');
  }
  return name;
}

export function assertKickMessageId(id: unknown): string {
  const text = typeof id === 'number' && Number.isFinite(id) ? String(id) : id;
  if (typeof text !== 'string' || !KICK_MESSAGE_ID_PATTERN.test(text)) {
    throw new Error('invalid kick message id');
  }
  return text;
}

export const TUMBLR_OAUTH_SPEC: HostPinnedOAuthProviderSpec = {
  identifier: 'tumblr',
  displayName: 'Tumblr',
  authorizeUrl: TUMBLR_AUTHORIZE_URL,
  tokenUrl: TUMBLR_TOKEN_URL,
  userInfoUrl: TUMBLR_USER_INFO_URL,
  callbackPath: TUMBLR_CALLBACK_PATH,
  scopes: ['basic', 'offline_access'],
  scopeSeparator: ' ',
  stateTtlSeconds: TUMBLR_STATE_TTL_SECONDS,
  stateKeyPrefix: TUMBLR_STATE_KEY_PREFIX,
  authResponseMaxBytes: TUMBLR_AUTH_RESPONSE_MAX_BYTES,
  publishResponseMaxBytes: TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
  tokenAuth: 'body',
  tokenContentType: 'form',
  pkce: false,
  parseUserInfo(info) {
    const blog = (info as any)?.response?.user?.blogs?.[0];
    return {
      internalId: blog?.name,
      name: typeof blog?.title === 'string' && blog.title.trim()
        ? blog.title.slice(0, 128)
        : blog?.name,
      picture: typeof blog?.avatar?.[0]?.url === 'string'
        ? blog.avatar[0].url.slice(0, 2048)
        : undefined,
    };
  },
  assertInternalId: assertTumblrBlogName,
  errorText: 'Autentikasi Tumblr tidak berhasil. Silakan coba lagi.',
};

export const KICK_OAUTH_SPEC: HostPinnedOAuthProviderSpec = {
  identifier: 'kick',
  displayName: 'Kick',
  authorizeUrl: KICK_AUTHORIZE_URL,
  tokenUrl: KICK_TOKEN_URL,
  userInfoUrl: KICK_USER_INFO_URL,
  callbackPath: KICK_CALLBACK_PATH,
  scopes: ['chat:write', 'user:read', 'channel:read'],
  scopeSeparator: ' ',
  stateTtlSeconds: KICK_STATE_TTL_SECONDS,
  stateKeyPrefix: KICK_STATE_KEY_PREFIX,
  authResponseMaxBytes: KICK_AUTH_RESPONSE_MAX_BYTES,
  publishResponseMaxBytes: KICK_PUBLISH_RESPONSE_MAX_BYTES,
  tokenAuth: 'body',
  tokenContentType: 'form',
  pkce: true,
  parseUserInfo(info) {
    const raw = (info as any)?.data;
    const user = Array.isArray(raw) ? raw[0] : raw;
    return {
      internalId: user?.user_id ?? user?.id,
      name: typeof user?.name === 'string' && user.name.trim() ? user.name.slice(0, 128) : undefined,
      picture: typeof user?.profile_picture === 'string'
        ? user.profile_picture.slice(0, 2048)
        : undefined,
      profile: user?.name,
    };
  },
  assertInternalId: assertKickUserId,
  errorText: 'Autentikasi Kick tidak berhasil. Silakan coba lagi.',
};

/** Daftar provider G1a yang sudah diregistrasi di framework host-tetap. */
/** Host-literal & segment validation untuk Reddit self-post (4an). */
export const REDDIT_AUTHORIZE_URL = 'https://www.reddit.com/api/v1/authorize';
export const REDDIT_TOKEN_URL = 'https://www.reddit.com/api/v1/access_token';
export const REDDIT_USER_INFO_URL = 'https://oauth.reddit.com/api/v1/me';
export const REDDIT_SUBMIT_URL = 'https://oauth.reddit.com/api/submit';
export const REDDIT_SCOPES = 'read identity submit flair';
export const REDDIT_STATE_TTL_SECONDS = 3600;
export const REDDIT_STATE_KEY_PREFIX = 'oauth:state:reddit:';
export const REDDIT_CALLBACK_PATH = '/integrations/social/reddit';
export const REDDIT_ACCOUNT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const REDDIT_POST_ID_PATTERN = /^[A-Za-z0-9]{1,32}$/;
export const REDDIT_SUBREDDIT_PATTERN = /^[A-Za-z0-9_]{3,21}$/;
export const REDDIT_AUTH_RESPONSE_MAX_BYTES = SHARED_AUTH_RESPONSE_MAX_BYTES;
export const REDDIT_PUBLISH_RESPONSE_MAX_BYTES = SHARED_PUBLISH_RESPONSE_MAX_BYTES;

export function assertRedditAccountId(id: unknown): string {
  const text = typeof id === 'number' && Number.isFinite(id) ? String(id) : id;
  if (typeof text !== 'string' || !REDDIT_ACCOUNT_ID_PATTERN.test(text)) {
    throw new AppError(409, 'CONFLICT', 'Identitas akun Reddit tidak valid.');
  }
  return text;
}

export const REDDIT_OAUTH_SPEC: HostPinnedOAuthProviderSpec = {
  identifier: 'reddit',
  displayName: 'Reddit',
  authorizeUrl: REDDIT_AUTHORIZE_URL,
  tokenUrl: REDDIT_TOKEN_URL,
  userInfoUrl: REDDIT_USER_INFO_URL,
  callbackPath: REDDIT_CALLBACK_PATH,
  scopes: ['read', 'identity', 'submit', 'flair'],
  scopeSeparator: ' ',
  stateTtlSeconds: REDDIT_STATE_TTL_SECONDS,
  stateKeyPrefix: REDDIT_STATE_KEY_PREFIX,
  authResponseMaxBytes: REDDIT_AUTH_RESPONSE_MAX_BYTES,
  publishResponseMaxBytes: REDDIT_PUBLISH_RESPONSE_MAX_BYTES,
  // Legacy `social.adapter.ts:168-171,109-112`: Basic client_id:client_secret di header.
  tokenAuth: 'basic',
  tokenContentType: 'form',
  // Legacy `makeId(30)` (:141) adalah dummy (tidak pernah dikirim); PKCE palsu TIDAK diport.
  pkce: false,
  // Legacy `:146` mewajibkan duration=permanent agar refresh_token tersedia (:103-118).
  authorizeParams: { duration: 'permanent' },
  parseUserInfo(info) {
    const user = info as any;
    return {
      internalId: user?.id,
      name: user?.name,
      picture: typeof user?.icon_img === 'string'
        ? user.icon_img.split('?')[0].slice(0, 2048)
        : undefined,
      profile: user?.name,
    };
  },
  assertInternalId: assertRedditAccountId,
  errorText: 'Autentikasi Reddit tidak berhasil. Silakan coba lagi.',
};

/** Host-literal & segment validation untuk Slack (G1b satu-langkah, 4aq). */
export const SLACK_AUTHORIZE_URL = 'https://slack.com/oauth/v2/authorize';
export const SLACK_TOKEN_URL = 'https://slack.com/api/oauth.v2.access';
// auth.test (Bearer, tanpa query dinamis) mengembalikan team_id = legacy team.id.
export const SLACK_USER_INFO_URL = 'https://slack.com/api/auth.test';
export const SLACK_CONVERSATIONS_JOIN_URL = 'https://slack.com/api/conversations.join';
export const SLACK_POST_MESSAGE_URL = 'https://slack.com/api/chat.postMessage';
export const SLACK_GET_PERMALINK_URL_PREFIX =
  'https://slack.com/api/chat.getPermalink?channel=';
export const SLACK_SCOPES =
  'channels:read,chat:write,users:read,groups:read,channels:join,chat:write.customize';
export const SLACK_STATE_TTL_SECONDS = 3600;
export const SLACK_STATE_KEY_PREFIX = 'oauth:state:slack:';
export const SLACK_CALLBACK_PATH = '/integrations/social/slack';
export const SLACK_TEAM_ID_PATTERN = /^T[A-Z0-9]{8,31}$/;
export const SLACK_CHANNEL_PATTERN = /^[CGD][A-Z0-9]{8,31}$/;
export const SLACK_TS_PATTERN = /^\d{10,20}\.\d{1,12}$/;
export const SLACK_PERMALINK_URL_PATTERN =
  /^https:\/\/slack\.com\/api\/chat\.getPermalink\?channel=([CGD][A-Z0-9]{8,31})&message_ts=(\d{10,20}\.\d{1,12})$/;
export const SLACK_AUTH_RESPONSE_MAX_BYTES = SHARED_AUTH_RESPONSE_MAX_BYTES;
export const SLACK_PUBLISH_RESPONSE_MAX_BYTES = SHARED_PUBLISH_RESPONSE_MAX_BYTES;
export const SLACK_MAX_MESSAGE_CHARS = 400_000;

export function assertSlackTeamId(id: unknown): string {
  const text = typeof id === 'number' && Number.isFinite(id) ? String(id) : id;
  if (typeof text !== 'string' || !SLACK_TEAM_ID_PATTERN.test(text)) {
    throw new AppError(409, 'CONFLICT', 'Identitas workspace Slack tidak valid.');
  }
  return text;
}

/** URL permalink HANYA dari `channel` + `ts` tervalidasi pada respons chat.postMessage. */
export function buildSlackPermalinkUrl(channel: string, ts: string): string {
  if (!SLACK_CHANNEL_PATTERN.test(channel) || !SLACK_TS_PATTERN.test(ts)) {
    throw new Error('invalid slack permalink inputs');
  }
  return `https://slack.com/api/chat.getPermalink?channel=${channel}&message_ts=${ts}`;
}

/** `releaseURL` wajib https host Slack dari data respons chat.getPermalink, bukan root template. */
export function assertSlackPermalinkUrl(url: unknown): string {
  if (typeof url !== 'string') throw new Error('invalid slack permalink');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('invalid slack permalink');
  }
  if (
    parsed.protocol !== 'https:' ||
    !/^(?:[a-z0-9-]+\.)?slack\.com$/.test(parsed.hostname) ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error('invalid slack permalink');
  }
  return parsed.toString();
}

export const SLACK_OAUTH_SPEC: HostPinnedOAuthProviderSpec = {
  identifier: 'slack',
  displayName: 'Slack',
  authorizeUrl: SLACK_AUTHORIZE_URL,
  tokenUrl: SLACK_TOKEN_URL,
  userInfoUrl: SLACK_USER_INFO_URL,
  callbackPath: SLACK_CALLBACK_PATH,
  scopes: SLACK_SCOPES.split(','),
  scopeSeparator: ',',
  stateTtlSeconds: SLACK_STATE_TTL_SECONDS,
  stateKeyPrefix: SLACK_STATE_KEY_PREFIX,
  authResponseMaxBytes: SLACK_AUTH_RESPONSE_MAX_BYTES,
  publishResponseMaxBytes: SLACK_PUBLISH_RESPONSE_MAX_BYTES,
  // Legacy `social.adapter.ts:166-175`: client_id/client_secret di form body; PKCE palsu :152 tidak diport.
  tokenAuth: 'body',
  tokenContentType: 'form',
  pkce: false,
  parseUserInfo(info) {
    const auth = info as any;
    return {
      internalId: auth?.team_id,
      name: typeof auth?.team === 'string' && auth.team.trim() ? auth.team.slice(0, 128) : undefined,
      profile: typeof auth?.user === 'string' ? auth.user.slice(0, 128) : undefined,
    };
  },
  assertInternalId: assertSlackTeamId,
  errorText: 'Autentikasi Slack tidak berhasil. Silakan coba lagi.',
};

export const HOST_PINNED_PROVIDERS: Readonly<Record<string, HostPinnedOAuthProviderSpec>> = {
  tumblr: TUMBLR_OAUTH_SPEC,
  kick: KICK_OAUTH_SPEC,
  reddit: REDDIT_OAUTH_SPEC,
  slack: SLACK_OAUTH_SPEC,
};
