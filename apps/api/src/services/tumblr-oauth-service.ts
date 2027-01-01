import { AppError, type CacheStore } from '@penglaris/domain';
import { randomToken } from '../lib/crypto';
import { TumblrHttpError, tumblrJsonFetch, type TumblrEgressDeps } from '../lib/tumblr-egress';
import {
  TUMBLR_AUTHORIZE_URL,
  TUMBLR_AUTH_RESPONSE_MAX_BYTES,
  TUMBLR_SCOPES,
  TUMBLR_STATE_KEY_PREFIX,
  TUMBLR_STATE_TTL_SECONDS,
  TUMBLR_TOKEN_URL,
  TUMBLR_USER_INFO_URL,
  assertTumblrBlogName,
  resolveTumblrRedirectUri,
  type TumblrOAuthState,
} from '../lib/tumblr-oauth';
import { ChannelCredentialsService } from './channel-credentials-service';
import { IntegrationService } from './integration-service';

const GENERIC_OAUTH_ERROR = 'Autentikasi Tumblr tidak berhasil. Silakan coba lagi.';

export interface TumblrOAuthServiceDeps extends TumblrEgressDeps {
  credentials: ChannelCredentialsService;
  integrations: IntegrationService;
  /** Satu instance bersama dari wiring aplikasi (P1-1c). */
  cache: CacheStore;
}

/**
 * Pilot OAuth2 Tumblr (SA §3.2, security P1-1/P1-2/P1-3/P1-6).
 * State CSPRNG 128-bit berikat `{orgId, userId, providerConfigId, createdAt}`,
 * TTL 3600 dtk eksplisit; callback memakai hasil `delete()` sebagai gerbang
 * exchange atomik dan menghapus state SEBELUM exchange. Kredensial BYO org
 * terenkripsi, tanpa env fallback Tumblr.
 */
export class TumblrOAuthService {
  private readonly credentials: ChannelCredentialsService;
  private readonly integrations: IntegrationService;
  private readonly cache: CacheStore;
  private readonly egress: TumblrEgressDeps;

  constructor(deps: TumblrOAuthServiceDeps) {
    this.credentials = deps.credentials;
    this.integrations = deps.integrations;
    this.cache = deps.cache;
    this.egress = {
      ...(deps.env ? { env: deps.env } : {}),
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
    };
  }

  async authorize(orgId: string, userId: string, configId?: string): Promise<{ url: string }> {
    if (!configId) {
      throw new AppError(409, 'CONFLICT', 'Konfigurasi channel belum tersedia.');
    }
    const config = await this.credentials.resolveOrgOAuthConfig(orgId, configId, 'tumblr');
    const redirectUri = resolveTumblrRedirectUri(config.redirectUri);
    const state = randomToken(16); // 128-bit CSPRNG
    const stored: TumblrOAuthState = {
      orgId,
      userId,
      providerConfigId: config.configId,
      createdAt: Date.now(),
    };
    await this.cache.set(
      `${TUMBLR_STATE_KEY_PREFIX}${state}`,
      stored,
      TUMBLR_STATE_TTL_SECONDS,
    );
    const params = new URLSearchParams({
      client_id: config.clientId,
      response_type: 'code',
      scope: config.scopes || TUMBLR_SCOPES,
      state,
      redirect_uri: redirectUri,
    });
    return { url: `${TUMBLR_AUTHORIZE_URL}?${params.toString()}` };
  }

  async callback(orgId: string, userId: string, code: string, state: string) {
    if (!/^[a-f0-9]{32,128}$/.test(state)) {
      throw new AppError(400, 'VALIDATION_ERROR', GENERIC_OAUTH_ERROR);
    }
    const key = `${TUMBLR_STATE_KEY_PREFIX}${state}`;
    const stored = await this.cache.get<TumblrOAuthState>(key);
    if (!stored || typeof stored.orgId !== 'string' || typeof stored.userId !== 'string') {
      throw new AppError(400, 'VALIDATION_ERROR', GENERIC_OAUTH_ERROR);
    }
    // P1-1a: ikat org DAN user sesi (anti account-linking CSRF se-org).
    if (stored.orgId !== orgId || stored.userId !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'State OAuth tidak cocok dengan sesi ini.');
    }
    // P1-1b: hasil delete() adalah gerbang single-use atomik, SEBELUM exchange.
    if (!(await this.cache.delete(key))) {
      throw new AppError(400, 'VALIDATION_ERROR', GENERIC_OAUTH_ERROR);
    }

    const config = await this.credentials.resolveOrgOAuthConfig(orgId, stored.providerConfigId, 'tumblr');
    const redirectUri = resolveTumblrRedirectUri(config.redirectUri);

    let exchange: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
    let info: { response?: { user?: { blogs?: Array<{ name?: unknown; title?: unknown; avatar?: Array<{ url?: unknown }> }> } } };
    try {
      exchange = await tumblrJsonFetch<typeof exchange>(
        TUMBLR_TOKEN_URL,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            client_id: config.clientId,
            client_secret: config.clientSecret,
            redirect_uri: redirectUri,
          }).toString(),
          maxBytes: TUMBLR_AUTH_RESPONSE_MAX_BYTES,
        },
        this.egress,
      );
      if (typeof exchange.access_token !== 'string' || !exchange.access_token) {
        throw new TumblrHttpError(0);
      }
      info = await tumblrJsonFetch<typeof info>(
        TUMBLR_USER_INFO_URL,
        {
          headers: { Authorization: `Bearer ${exchange.access_token}` },
          maxBytes: TUMBLR_AUTH_RESPONSE_MAX_BYTES,
        },
        this.egress,
      );
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(502, 'INTERNAL_ERROR', GENERIC_OAUTH_ERROR);
    }

    const blog = info?.response?.user?.blogs?.[0];
    const internalId = assertTumblrBlogName(blog?.name);
    const title = typeof blog?.title === 'string' && blog.title.trim()
      ? blog.title.slice(0, 128)
      : internalId;
    const avatar = typeof blog?.avatar?.[0]?.url === 'string' ? blog.avatar[0].url.slice(0, 2048) : undefined;
    const expiresIn = typeof exchange.expires_in === 'number' && Number.isFinite(exchange.expires_in)
      ? Math.min(Math.max(exchange.expires_in, 60), 31_536_000)
      : 3600;
    const result = await this.integrations.upsertOAuthIntegration(orgId, {
      providerIdentifier: 'tumblr',
      internalId,
      name: title,
      token: exchange.access_token,
      ...(typeof exchange.refresh_token === 'string' && exchange.refresh_token
        ? { refreshToken: exchange.refresh_token }
        : {}),
      tokenExpiration: new Date(Date.now() + expiresIn * 1000),
      providerConfigId: config.configId,
      providerVersion: config.version,
      ...(avatar ? { picture: avatar } : {}),
    });
    return { integration: result.integration, created: result.created };
  }
}
