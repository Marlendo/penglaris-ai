import { AppError, type CacheStore } from '@penglaris/domain';
import { randomToken } from './crypto';

/**
 * Spesifikasi provider OAuth2 host-tetap (SA §6 G1a; 4al).
 * Semua endpoint adalah URL literal HTTPS; tidak ada satu pun base URL
 * yang berasal dari input user/org. `callbackPath` mengikuti pola legacy
 * `/integrations/social/<identifier>`.
 */
export interface ProviderIdentity {
  internalId: unknown;
  name?: unknown;
  picture?: unknown;
  profile?: unknown;
}

export interface HostPinnedOAuthProviderSpec {
  readonly identifier: string;
  readonly displayName: string;
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  readonly userInfoUrl: string;
  readonly callbackPath: string;
  readonly scopes: readonly string[];
  readonly scopeSeparator: string;
  readonly stateTtlSeconds: number;
  readonly stateKeyPrefix: string;
  readonly authResponseMaxBytes: number;
  readonly publishResponseMaxBytes: number;
  readonly tokenAuth: 'body' | 'basic';
  readonly tokenContentType: 'form' | 'json';
  readonly pkce: boolean;
  readonly authorizeParams?: Readonly<Record<string, string>>;
  /** FB Login for Business (FBfB): config_id menggantikan scope saat tersedia. */
  readonly configIdParam?: string;
  readonly tokenScopeOnRefresh?: boolean;
  readonly userInfoExtraHeaders?: (clientId: string) => Record<string, string>;
  readonly parseUserInfo: (info: unknown) => ProviderIdentity;
  readonly assertInternalId: (id: unknown) => string;
  readonly errorText: string;
}

export interface OAuth2State {
  orgId: string;
  userId: string;
  providerConfigId: string;
  createdAt: number;
  /** Hanya untuk provider PKCE; disimpan apa adanya di CacheStore bersama (TANPA enkripsi). */
  codeVerifier?: string;
}

/** Bagian state machine yang dipakai bersama OAuth2 satu-langkah & dua-langkah. */
export interface OAuth2StateContract {
  readonly stateTtlSeconds: number;
  readonly stateKeyPrefix: string;
  readonly errorText: string;
  readonly pkce?: boolean;
}

export const SHARED_AUTH_RESPONSE_MAX_BYTES = 64 * 1024;
export const SHARED_PUBLISH_RESPONSE_MAX_BYTES = 2 * 1024 * 1024;

/** `redirect_uri` HANYA turunan origin operator + path suffix provider (P1-2). */
export function resolveHostPinnedRedirectUri(
  spec: Pick<HostPinnedOAuthProviderSpec, 'callbackPath'>,
  configRedirectUri?: string | null,
): string {
  const raw = (process.env.PUBLIC_BASE_URL || process.env.FRONTEND_URL || '').trim();
  let origin: string;
  try {
    const parsed = new URL(raw);
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.username || parsed.password || parsed.search || parsed.hash ||
      (parsed.pathname !== '/' && parsed.pathname !== '')
    ) {
      throw new Error('invalid operator origin');
    }
    origin = parsed.origin;
  } catch {
    throw new AppError(409, 'CONFLICT', 'Konfigurasi URL publik belum tersedia.');
  }
  const expected = `${origin}${spec.callbackPath}`;
  if (configRedirectUri !== undefined && configRedirectUri !== null && configRedirectUri !== '') {
    if (configRedirectUri !== expected) {
      throw new AppError(409, 'CONFLICT', 'Konfigurasi redirect URI tidak diizinkan.');
    }
  }
  return expected;
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function pkceS256(verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return base64Url(digest);
}

/** State CSPRNG 128-bit + TTL eksplisit; PKCE verifier opsional terikat state. */
export async function createOAuth2State(
  cache: CacheStore,
  spec: OAuth2StateContract,
  orgId: string,
  userId: string,
  providerConfigId: string,
): Promise<{ state: string; codeVerifier?: string }> {
  const state = randomToken(16);
  const codeVerifier = spec.pkce ? randomToken(48) : undefined;
  const stored: OAuth2State = {
    orgId,
    userId,
    providerConfigId,
    createdAt: Date.now(),
    ...(codeVerifier ? { codeVerifier } : {}),
  };
  await cache.set(`${spec.stateKeyPrefix}${state}`, stored, spec.stateTtlSeconds);
  return { state, codeVerifier };
}

/**
 * Callback gate: ikat org + user sesi, lalu hasil `delete()` adalah gerbang
 * single-use atomik SEBELUM exchange (P1-1a/b/c).
 */
export async function consumeOAuth2State(
  cache: CacheStore,
  spec: OAuth2StateContract,
  orgId: string,
  userId: string,
  state: string,
): Promise<OAuth2State> {
  if (!/^[a-f0-9]{32,128}$/.test(state)) {
    throw new AppError(400, 'VALIDATION_ERROR', spec.errorText);
  }
  const key = `${spec.stateKeyPrefix}${state}`;
  const stored = await cache.get<OAuth2State>(key);
  if (!stored || typeof stored.orgId !== 'string' || typeof stored.userId !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', spec.errorText);
  }
  if (stored.orgId !== orgId || stored.userId !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'State OAuth tidak cocok dengan sesi ini.');
  }
  if (!(await cache.delete(key))) {
    throw new AppError(400, 'VALIDATION_ERROR', spec.errorText);
  }
  return stored;
}

/** Authorize URL dengan parameter terurut stabil (identik pilot untuk Tumblr). */
export async function buildOAuth2AuthorizeUrl(
  spec: Pick<HostPinnedOAuthProviderSpec, 'authorizeUrl' | 'scopes' | 'scopeSeparator' | 'authorizeParams' | 'configIdParam' | 'pkce'>,
  input: {
    clientId: string;
    redirectUri: string;
    scope?: string | null;
    state: string;
    codeVerifier?: string;
    configId?: string | null;
  },
): Promise<string> {
  const params = new URLSearchParams();
  params.set('client_id', input.clientId);
  params.set('response_type', 'code');
  if (spec.configIdParam && input.configId) {
    // FBfB (legacy social.adapter.ts:286-297): config_id menggantikan scope.
    params.set(spec.configIdParam, input.configId);
  } else {
    params.set('scope', input.scope || spec.scopes.join(spec.scopeSeparator));
  }
  params.set('state', input.state);
  params.set('redirect_uri', input.redirectUri);
  if (spec.pkce) {
    if (!input.codeVerifier) throw new Error('missing PKCE verifier');
    params.set('code_challenge', await pkceS256(input.codeVerifier));
    params.set('code_challenge_method', 'S256');
  }
  for (const [key, value] of Object.entries(spec.authorizeParams ?? {})) params.set(key, value);
  return `${spec.authorizeUrl}?${params.toString()}`;
}

/** Body/header token exchange & refresh, diparameterisasi per provider. */
export function buildOAuth2TokenRequest(
  spec: HostPinnedOAuthProviderSpec,
  input: {
    grantType: 'authorization_code' | 'refresh_token';
    clientId: string;
    clientSecret: string;
    code?: string;
    refreshToken?: string;
    redirectUri?: string;
    codeVerifier?: string;
    scope?: string;
  },
): { body: string; contentType: string; headers: Record<string, string> } {
  const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (spec.tokenAuth === 'basic') {
    headers.Authorization = `Basic ${btoa(`${input.clientId}:${input.clientSecret}`)}`;
  }
  const includeSecretsInBody = spec.tokenAuth !== 'basic';

  if (spec.tokenContentType === 'json') {
    const payload: Record<string, string> = { grant_type: input.grantType };
    if (input.code) payload.code = input.code;
    if (input.refreshToken) payload.refresh_token = input.refreshToken;
    if (includeSecretsInBody) {
      payload.client_id = input.clientId;
      payload.client_secret = input.clientSecret;
    }
    if (input.redirectUri) payload.redirect_uri = input.redirectUri;
    if (input.codeVerifier) payload.code_verifier = input.codeVerifier;
    if (input.scope && spec.tokenScopeOnRefresh) payload.scope = input.scope;
    headers['Content-Type'] = 'application/json';
    return {
      body: JSON.stringify(payload),
      contentType: 'application/json',
      headers,
    };
  }

  const form = new URLSearchParams();
  form.set('grant_type', input.grantType);
  if (input.code) form.set('code', input.code);
  if (input.refreshToken) form.set('refresh_token', input.refreshToken);
  if (includeSecretsInBody) {
    form.set('client_id', input.clientId);
    form.set('client_secret', input.clientSecret);
  }
  if (input.redirectUri) form.set('redirect_uri', input.redirectUri);
  if (input.codeVerifier) form.set('code_verifier', input.codeVerifier);
  if (input.scope && spec.tokenScopeOnRefresh) form.set('scope', input.scope);
  return {
    body: form.toString(),
    contentType: 'application/x-www-form-urlencoded',
    headers,
  };
}
