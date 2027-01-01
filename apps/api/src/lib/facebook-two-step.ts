import { createPinnedEgress, ProviderHttpError, type PinnedEgress, type ProviderEgressDeps } from './oauth2-egress';
import {
  buildOAuth2AuthorizeUrl,
  SHARED_AUTH_RESPONSE_MAX_BYTES,
  SHARED_PUBLISH_RESPONSE_MAX_BYTES,
  type HostPinnedOAuthProviderSpec,
} from './oauth2-provider-spec';
import type {
  TwoStepAssetRecord,
  TwoStepExchangeInput,
  TwoStepProviderSpec,
} from './two-step-provider-spec';
import { webhookTimeoutMs } from './safe-fetch';

/** Host-literal Graph v20.0 + dialog (legacy social.adapter.ts:289,331,345,407,689). */
export const FACEBOOK_AUTHORIZE_URL = 'https://www.facebook.com/v20.0/dialog/oauth';
export const FACEBOOK_TOKEN_URL = 'https://graph.facebook.com/v20.0/oauth/access_token';
/** URL literal ter-encode kanonis (tanpa token); `after` ditambah server. */
export const FACEBOOK_ACCOUNTS_URL =
  'https://graph.facebook.com/v20.0/me/accounts?fields=id%2Cusername%2Cname%2Caccess_token%2Cpicture.type%28large%29&limit=100';
export const FACEBOOK_ACCOUNTS_URL_PATTERN =
  /^https:\/\/graph\.facebook\.com\/v20\.0\/me\/accounts\?fields=id%2Cusername%2Cname%2Caccess_token%2Cpicture\.type%28large%29&limit=100(&after=[A-Za-z0-9_-]{1,512})?$/;
export const FACEBOOK_FEED_URL_PREFIX = 'https://graph.facebook.com/v20.0/';
export const FACEBOOK_FEED_URL_PATTERN =
  /^https:\/\/graph\.facebook\.com\/v20\.0\/([0-9]{1,32})\/feed$/;

export const FACEBOOK_SCOPES = [
  'pages_show_list',
  'business_management',
  'pages_manage_posts',
  'pages_manage_engagement',
  'pages_read_engagement',
  'read_insights',
] as const;
export const FACEBOOK_CONFIG_ID_PARAM = 'config_id';
export const FACEBOOK_CONFIG_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
export const FACEBOOK_STATE_TTL_SECONDS = 3600;
export const FACEBOOK_STATE_KEY_PREFIX = 'oauth:state:facebook:';
export const FACEBOOK_INTERMEDIATE_TTL_SECONDS = 3600;
export const FACEBOOK_INTERMEDIATE_KEY_PREFIX = 'oauth:between:facebook:';
export const FACEBOOK_CALLBACK_PATH = '/integrations/social/facebook';
export const FACEBOOK_PAGE_ID_PATTERN = /^[0-9]{1,32}$/;
export const FACEBOOK_POST_ID_PATTERN = /^[0-9]{1,32}(_[0-9]{1,32})?$/;
export const FACEBOOK_CURSOR_PATTERN = /^[A-Za-z0-9_-]{1,512}$/;
export const FACEBOOK_TOKEN_MAX_CHARS = 4096;
/** Cap terukur T10 (bukan loop tanpa batas); me/accounts saja, business di luar scope. */
export const FACEBOOK_MAX_LIST_DEPTH = 10;
export const FACEBOOK_MAX_LIST_RECORDS = 500;
export const FACEBOOK_ACCOUNTS_RESPONSE_MAX_BYTES = 1024 * 1024;
export const FACEBOOK_AUTH_RESPONSE_MAX_BYTES = SHARED_AUTH_RESPONSE_MAX_BYTES;
export const FACEBOOK_PUBLISH_RESPONSE_MAX_BYTES = SHARED_PUBLISH_RESPONSE_MAX_BYTES;
export const FACEBOOK_MAX_MESSAGE_CHARS = 63206; // legacy maxLength() :45-47

export const FACEBOOK_AUTHORIZE_SPEC = {
  identifier: 'facebook',
  displayName: 'Facebook Page',
  authorizeUrl: FACEBOOK_AUTHORIZE_URL,
  tokenUrl: FACEBOOK_TOKEN_URL,
  userInfoUrl: FACEBOOK_TOKEN_URL,
  callbackPath: FACEBOOK_CALLBACK_PATH,
  scopes: FACEBOOK_SCOPES,
  scopeSeparator: ',',
  stateTtlSeconds: FACEBOOK_STATE_TTL_SECONDS,
  stateKeyPrefix: FACEBOOK_STATE_KEY_PREFIX,
  authResponseMaxBytes: FACEBOOK_AUTH_RESPONSE_MAX_BYTES,
  publishResponseMaxBytes: FACEBOOK_PUBLISH_RESPONSE_MAX_BYTES,
  tokenAuth: 'body',
  tokenContentType: 'form',
  pkce: false,
  configIdParam: FACEBOOK_CONFIG_ID_PARAM,
  errorText: 'Autentikasi Facebook tidak berhasil. Silakan coba lagi.',
} as const satisfies Pick<HostPinnedOAuthProviderSpec,
  'identifier' | 'displayName' | 'authorizeUrl' | 'tokenUrl' | 'userInfoUrl' |
  'callbackPath' | 'scopes' | 'scopeSeparator' | 'stateTtlSeconds' |
  'stateKeyPrefix' | 'authResponseMaxBytes' | 'publishResponseMaxBytes' |
  'tokenAuth' | 'tokenContentType' | 'pkce' | 'configIdParam' | 'errorText'>;

function form(extra: Record<string, string>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(extra)) params.set(k, v);
  return params.toString();
}

function assertAccessToken(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > FACEBOOK_TOKEN_MAX_CHARS) {
    throw new ProviderHttpError(0);
  }
  return value;
}

/**
 * Tukar dua tahap sesuai legacy (:329-351), namun POST form & tanpa query
 * secret/token: code → short-lived → fb_exchange_token → long-lived user token.
 * `me/permissions` (P2-2) tidak dipanggil milestone ini.
 */
async function exchangeUserToken(input: TwoStepExchangeInput): Promise<{ accessToken: string }> {
  const egress = input.egress;
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const maxBytes = FACEBOOK_AUTH_RESPONSE_MAX_BYTES;
  const common = {
    client_id: input.clientId,
    client_secret: input.clientSecret,
    redirect_uri: input.redirectUri,
  };
  const short = await egress.jsonFetch<{ access_token?: unknown }>(
    FACEBOOK_TOKEN_URL,
    {
      method: 'POST',
      headers,
      body: form({ ...common, grant_type: 'authorization_code', code: input.code }),
      timeoutMs: webhookTimeoutMs(),
      maxBytes,
      followRedirects: false,
    },
  );
  const shortToken = assertAccessToken(short?.access_token);
  const long = await egress.jsonFetch<{ access_token?: unknown; expires_in?: unknown }>(
    FACEBOOK_TOKEN_URL,
    {
      method: 'POST',
      headers,
      body: form({
        grant_type: 'fb_exchange_token',
        client_id: input.clientId,
        client_secret: input.clientSecret,
        fb_exchange_token: shortToken,
        fields: 'access_token,expires_in',
      }),
      timeoutMs: webhookTimeoutMs(),
      maxBytes,
      followRedirects: false,
    },
  );
  return { accessToken: assertAccessToken(long?.access_token) };
}

function whitelistPicture(value: unknown): string | undefined {
  const raw = value && typeof value === 'object'
    ? (value as Record<string, unknown>).data
    : undefined;
  const url = raw && typeof raw === 'object'
    ? (raw as Record<string, unknown>).url
    : value;
  if (typeof url !== 'string' || !url.startsWith('https://') || url.length > 2048) {
    return undefined;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Paginasi aman T10: hanya `paging.cursors.after` tervalidasi yang dipakai
 * membangun ulang URL literal; `paging.next` TIDAK PERNAH di-fetch.
 * Cap: ≤10 halaman, ≤500 record; maxBytes 1 MiB; header Bearer (T9).
 * Business Manager (/me/businesses, owned_pages, client_pages) di luar scope.
 */
async function listAssets(input: { egress: PinnedEgress; token: string }): Promise<TwoStepAssetRecord[]> {
  const egress = input.egress;
  const records: TwoStepAssetRecord[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;

  for (let depth = 0; depth < FACEBOOK_MAX_LIST_DEPTH && records.length < FACEBOOK_MAX_LIST_RECORDS; depth++) {
    const url = new URL(FACEBOOK_ACCOUNTS_URL);
    if (cursor) url.searchParams.set('after', cursor);
    const data = await egress.jsonFetch<{
      data?: unknown;
      paging?: { cursors?: { after?: unknown }; next?: unknown };
    }>(url.toString(), {
      method: 'GET',
      headers: { Authorization: `Bearer ${input.token}` },
      timeoutMs: webhookTimeoutMs(),
      maxBytes: FACEBOOK_ACCOUNTS_RESPONSE_MAX_BYTES,
      followRedirects: false,
    });
    const rows = Array.isArray(data?.data) ? data.data : [];
    for (const row of rows) {
      if (records.length >= FACEBOOK_MAX_LIST_RECORDS) break;
      if (!row || typeof row !== 'object') continue;
      const raw = row as Record<string, unknown>;
      const id = typeof raw.id === 'number' && Number.isFinite(raw.id) ? String(raw.id) : raw.id;
      const pageToken = raw.access_token;
      const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 128) : '';
      if (
        typeof id !== 'string' || !FACEBOOK_PAGE_ID_PATTERN.test(id) || seen.has(id) ||
        typeof pageToken !== 'string' || !pageToken.trim() ||
        pageToken.length > FACEBOOK_TOKEN_MAX_CHARS || !name
      ) {
        continue;
      }
      seen.add(id);
      records.push({
        id,
        name,
        ...(whitelistPicture(raw.picture) ? { picture: whitelistPicture(raw.picture) } : {}),
        ...(typeof raw.username === 'string' && raw.username.trim()
          ? { username: raw.username.trim().slice(0, 128) }
          : {}),
        finalToken: pageToken,
      });
    }
    const nextCursor = data?.paging?.cursors?.after;
    if (typeof nextCursor !== 'string' || !FACEBOOK_CURSOR_PATTERN.test(nextCursor) || nextCursor === cursor) {
      break;
    }
    cursor = nextCursor;
  }
  return records;
}

/** Egress Facebook-spesifik yang dipakai callback & /select (T9/T10). */
export function createFacebookAssetEgress(deps: ProviderEgressDeps) {
  return createPinnedEgress(
    {
      identifier: 'facebook',
      allowedUrls: [FACEBOOK_TOKEN_URL],
      allowedPatterns: [FACEBOOK_ACCOUNTS_URL_PATTERN],
      authResponseMaxBytes: FACEBOOK_AUTH_RESPONSE_MAX_BYTES,
      publishResponseMaxBytes: FACEBOOK_PUBLISH_RESPONSE_MAX_BYTES,
    },
    deps,
  );
}

export const FACEBOOK_TWO_STEP_SPEC: TwoStepProviderSpec = {
  identifier: FACEBOOK_AUTHORIZE_SPEC.identifier,
  displayName: FACEBOOK_AUTHORIZE_SPEC.displayName,
  authorizeUrl: FACEBOOK_AUTHORIZE_URL,
  tokenUrl: FACEBOOK_TOKEN_URL,
  callbackPath: FACEBOOK_CALLBACK_PATH,
  scopes: FACEBOOK_SCOPES,
  scopeSeparator: ',',
  configIdParam: FACEBOOK_CONFIG_ID_PARAM,
  stateTtlSeconds: FACEBOOK_STATE_TTL_SECONDS,
  stateKeyPrefix: FACEBOOK_STATE_KEY_PREFIX,
  intermediateTtlSeconds: FACEBOOK_INTERMEDIATE_TTL_SECONDS,
  intermediateKeyPrefix: FACEBOOK_INTERMEDIATE_KEY_PREFIX,
  authResponseMaxBytes: FACEBOOK_AUTH_RESPONSE_MAX_BYTES,
  assetResponseMaxBytes: FACEBOOK_ACCOUNTS_RESPONSE_MAX_BYTES,
  publishResponseMaxBytes: FACEBOOK_PUBLISH_RESPONSE_MAX_BYTES,
  assetIdPattern: FACEBOOK_PAGE_ID_PATTERN,
  tokenMode: 'exchange',
  errorText: FACEBOOK_AUTHORIZE_SPEC.errorText,
  parseConfigId(additionalConfig) {
    const raw = additionalConfig?.configId;
    if (typeof raw !== 'string' || !FACEBOOK_CONFIG_ID_PATTERN.test(raw)) return null;
    return raw;
  },
  buildAuthorizeUrl(input) {
    return buildFacebookAuthorizeUrl(input);
  },
  exchangeUserToken,
  listAssets,
};

export function buildFacebookAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  scope?: string | null;
  state: string;
  configId?: string | null;
}): Promise<string> {
  return buildOAuth2AuthorizeUrl(FACEBOOK_AUTHORIZE_SPEC, input);
}
