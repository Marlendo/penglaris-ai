import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrations } from '@penglaris/db';
import { decryptSecret } from '../lib/encryption';
import { createPinnedEgress, type ProviderEgressDeps } from '../lib/oauth2-egress';
import {
  buildOAuth2TokenRequest,
  type HostPinnedOAuthProviderSpec,
} from '../lib/oauth2-provider-spec';
import { ChannelCredentialsService } from './channel-credentials-service';
import { IntegrationService } from './integration-service';
import { PublisherUnavailableError } from './post-publisher';

type IntegrationRow = typeof integrations.$inferSelect;

export interface OAuth2PublisherSupportDeps {
  db: LocalDbClient;
  encryptionKey?: string;
  credentialsService?: ChannelCredentialsService;
  integrationService?: IntegrationService;
}

/**
 * Dukungan publisher bersama untuk G1a (pola pilot P1-4, provider-agnostik):
 * - mutex per-integration + wajib re-read DB di dalam lock;
 * - refresh TEPAT SATU kali pasca-401, CAS ciphertext refresh lama,
 *   persist SEBELUM retry, abort pada CAS-0;
 * - tidak pernah meng-log token, code, atau detail provider.
 */
export class OAuth2PublisherSupport {
  private readonly db: LocalDbClient;
  private readonly encryptionKey?: string;
  readonly credentials: ChannelCredentialsService;
  readonly integrations: IntegrationService;
  private readonly locks = new Map<string, Promise<void>>();

  constructor(deps: OAuth2PublisherSupportDeps) {
    this.db = deps.db;
    this.encryptionKey = deps.encryptionKey;
    this.credentials = deps.credentialsService ?? new ChannelCredentialsService(deps.db, deps.encryptionKey);
    this.integrations = deps.integrationService ?? new IntegrationService(deps.db, deps.encryptionKey);
  }

  async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.then(() => gate);
    this.locks.set(key, tail);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(key) === tail) this.locks.delete(key);
    }
  }

  loadIntegration(orgId: string, id: string): IntegrationRow | undefined {
    return this.db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, id),
          eq(integrations.organizationId, orgId),
          isNull(integrations.deletedAt),
        ),
      )
      .get();
  }

  async decrypt(secret: string): Promise<string> {
    return decryptSecret(secret, this.encryptionKey);
  }

  /**
   * Satu refresh grant pasca-401 dengan CAS ciphertext + persist-before-retry.
   * Melempar `PublisherUnavailableError` generik untuk setiap kegagalan.
   */
  async refreshAfter401(
    orgId: string,
    row: IntegrationRow,
    spec: HostPinnedOAuthProviderSpec,
    egress: ProviderEgressDeps,
  ): Promise<{ accessToken: string; integration: IntegrationRow }> {
    const UNAVAILABLE = 'Channel tidak tersedia untuk publikasi ini.';
    if (!row.refreshToken) throw new PublisherUnavailableError(UNAVAILABLE);

    let oldRefreshPlain: string;
    try {
      oldRefreshPlain = await decryptSecret(row.refreshToken, this.encryptionKey);
    } catch {
      this.integrations.casMarkRefreshNeeded(orgId, row.id, row.refreshToken);
      throw new PublisherUnavailableError(UNAVAILABLE);
    }

    let grant: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
    try {
      const config = await this.credentials.resolveOrgOAuthConfig(
        orgId, row.providerConfigId ?? '', spec.identifier,
      );
      const tokenReq = buildOAuth2TokenRequest(spec, {
        grantType: 'refresh_token',
        clientId: config.clientId,
        clientSecret: config.clientSecret,
        refreshToken: oldRefreshPlain,
        scope: config.scopes ?? undefined,
      });
      const pinned = createPinnedEgress(
        {
          identifier: spec.identifier,
          allowedUrls: [spec.tokenUrl],
          authResponseMaxBytes: spec.authResponseMaxBytes,
          publishResponseMaxBytes: spec.publishResponseMaxBytes,
        },
        egress,
      );
      grant = await pinned.jsonFetch<typeof grant>(
        spec.tokenUrl,
        {
          method: 'POST',
          headers: tokenReq.headers,
          body: tokenReq.body,
          maxBytes: spec.authResponseMaxBytes,
        },
      );
      if (typeof grant.access_token !== 'string' || !grant.access_token) {
        throw new Error('missing access token');
      }
    } catch {
      this.integrations.casMarkRefreshNeeded(orgId, row.id, row.refreshToken);
      throw new PublisherUnavailableError(UNAVAILABLE);
    }

    const nextRefresh = typeof grant.refresh_token === 'string' && grant.refresh_token
      ? grant.refresh_token
      : oldRefreshPlain;
    const expiresIn = typeof grant.expires_in === 'number' && Number.isFinite(grant.expires_in)
      ? Math.min(Math.max(grant.expires_in, 60), 31_536_000)
      : 3600;
    // Persist SEBELUM retry, CAS atas ciphertext refresh lama (P1-4 butir 2-3).
    const persisted = await this.integrations.casRotateTokens(orgId, row.id, row.refreshToken, {
      accessToken: grant.access_token,
      refreshToken: nextRefresh,
      expiresAt: new Date(Date.now() + expiresIn * 1000),
    });
    if (!persisted) {
      // CAS-0: abort + re-read, jangan publish dengan grant tak terpersist.
      this.loadIntegration(orgId, row.id);
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const fresh = this.loadIntegration(orgId, row.id);
    if (!fresh || fresh.refreshNeeded || fresh.disabled) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let freshToken: string;
    try {
      freshToken = await decryptSecret(fresh.token, this.encryptionKey);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { accessToken: freshToken, integration: fresh };
  }
}
