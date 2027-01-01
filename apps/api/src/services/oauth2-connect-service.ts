import { AppError, type CacheStore } from '@penglaris/domain';
import { createPinnedEgress, ProviderHttpError, type ProviderEgressDeps } from '../lib/oauth2-egress';
import {
  buildOAuth2AuthorizeUrl,
  buildOAuth2TokenRequest,
  consumeOAuth2State,
  createOAuth2State,
  resolveHostPinnedRedirectUri,
  type HostPinnedOAuthProviderSpec,
} from '../lib/oauth2-provider-spec';
import { ChannelCredentialsService } from './channel-credentials-service';
import { IntegrationService } from './integration-service';

export interface HostPinnedOAuth2ServiceDeps extends ProviderEgressDeps {
  spec: HostPinnedOAuthProviderSpec;
  credentials: ChannelCredentialsService;
  integrations: IntegrationService;
  /** Satu instance bersama dari wiring aplikasi (P1-1c). */
  cache: CacheStore;
}

/**
 * OAuth2 connect generik host-tetap (SA §3.2 + §6 G1a; 4al).
 * Satu alur untuk seluruh provider dengan endpoint literal + scope + redirect
 * path suffix + PKCE opsional + parser identitas yang diparameterisasi.
 * State berikat `{orgId,userId,providerConfigId,createdAt}` TTL 3600 dtk,
 * delete-gate atomik sebelum exchange, kredensial BYO per-org terenkripsi v2:,
 * tanpa env fallback untuk provider baru.
 */
export class HostPinnedOAuth2Service {
  readonly spec: HostPinnedOAuthProviderSpec;
  private readonly credentials: ChannelCredentialsService;
  private readonly integrations: IntegrationService;
  private readonly cache: CacheStore;
  private readonly egress: ProviderEgressDeps;

  constructor(deps: HostPinnedOAuth2ServiceDeps) {
    this.spec = deps.spec;
    this.credentials = deps.credentials;
    this.integrations = deps.integrations;
    this.cache = deps.cache;
    this.egress = {
      ...(deps.env ? { env: deps.env } : {}),
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
      ...(deps.timeoutSignalFactory ? { timeoutSignalFactory: deps.timeoutSignalFactory } : {}),
    };
  }

  private pinnedEgress() {
    return createPinnedEgress(
      {
        identifier: this.spec.identifier,
        allowedUrls: [this.spec.tokenUrl, this.spec.userInfoUrl],
        authResponseMaxBytes: this.spec.authResponseMaxBytes,
        publishResponseMaxBytes: this.spec.publishResponseMaxBytes,
      },
      this.egress,
    );
  }

  async authorize(orgId: string, userId: string, configId?: string): Promise<{ url: string }> {
    if (!configId) {
      throw new AppError(409, 'CONFLICT', 'Konfigurasi channel belum tersedia.');
    }
    const config = await this.credentials.resolveOrgOAuthConfig(orgId, configId, this.spec.identifier);
    const redirectUri = resolveHostPinnedRedirectUri(this.spec, config.redirectUri);
    const { state, codeVerifier } = await createOAuth2State(
      this.cache, this.spec, orgId, userId, config.configId,
    );
    const url = await buildOAuth2AuthorizeUrl(this.spec, {
      clientId: config.clientId,
      redirectUri,
      scope: config.scopes,
      state,
      codeVerifier,
    });
    return { url };
  }

  async callback(orgId: string, userId: string, code: string, state: string) {
    const stored = await consumeOAuth2State(this.cache, this.spec, orgId, userId, state);
    const config = await this.credentials.resolveOrgOAuthConfig(
      orgId, stored.providerConfigId, this.spec.identifier,
    );
    const redirectUri = resolveHostPinnedRedirectUri(this.spec, config.redirectUri);
    const egress = this.pinnedEgress();

    let exchange: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
    let info: unknown;
    try {
      const tokenReq = buildOAuth2TokenRequest(this.spec, {
        grantType: 'authorization_code',
        clientId: config.clientId,
        clientSecret: config.clientSecret,
        code,
        redirectUri,
        codeVerifier: stored.codeVerifier,
      });
      exchange = await egress.jsonFetch<typeof exchange>(
        this.spec.tokenUrl,
        {
          method: 'POST',
          headers: tokenReq.headers,
          body: tokenReq.body,
          maxBytes: this.spec.authResponseMaxBytes,
        },
      );
      if (typeof exchange.access_token !== 'string' || !exchange.access_token) {
        throw new ProviderHttpError(0);
      }
      info = await egress.jsonFetch<unknown>(
        this.spec.userInfoUrl,
        {
          headers: {
            Authorization: `Bearer ${exchange.access_token}`,
            ...(this.spec.userInfoExtraHeaders?.(config.clientId) ?? {}),
          },
          maxBytes: this.spec.authResponseMaxBytes,
        },
      );
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(502, 'INTERNAL_ERROR', this.spec.errorText);
    }

    const identity = this.spec.parseUserInfo(info);
    const internalId = this.spec.assertInternalId(identity.internalId);
    const fallbackName = typeof identity.name === 'string' && identity.name.trim()
      ? identity.name.slice(0, 128)
      : internalId;
    const picture = typeof identity.picture === 'string' && identity.picture
      ? identity.picture.slice(0, 2048)
      : undefined;
    const profile = typeof identity.profile === 'string' && identity.profile.trim()
      ? identity.profile.slice(0, 128)
      : undefined;
    const expiresIn = typeof exchange.expires_in === 'number' && Number.isFinite(exchange.expires_in)
      ? Math.min(Math.max(exchange.expires_in, 60), 31_536_000)
      : 3600;
    const result = await this.integrations.upsertOAuthIntegration(orgId, {
      providerIdentifier: this.spec.identifier,
      internalId,
      name: fallbackName,
      token: exchange.access_token,
      ...(typeof exchange.refresh_token === 'string' && exchange.refresh_token
        ? { refreshToken: exchange.refresh_token }
        : {}),
      tokenExpiration: new Date(Date.now() + expiresIn * 1000),
      providerConfigId: config.configId,
      providerVersion: config.version,
      ...(picture ? { picture } : {}),
      ...(profile ? { profile } : {}),
    });
    return { integration: result.integration, created: result.created };
  }
}
