import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrations } from '@penglaris/db';
import { decryptSecret } from '../lib/encryption';
import { TumblrHttpError, tumblrJsonFetch, type TumblrEgressDeps } from '../lib/tumblr-egress';
import {
  TUMBLR_AUTH_RESPONSE_MAX_BYTES,
  TUMBLR_BLOG_NAME_PATTERN,
  TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
  TUMBLR_TOKEN_URL,
  assertTumblrPostId,
} from '../lib/tumblr-oauth';
import { ChannelCredentialsService } from './channel-credentials-service';
import {
  PublisherUnavailableError,
  type PostPublisher,
  type PublishResult,
} from './post-publisher';
import { IntegrationService } from './integration-service';

const UNAVAILABLE = 'Channel Tumblr tidak tersedia untuk publikasi ini.';

export interface TumblrPublisherDeps extends TumblrEgressDeps {
  db: LocalDbClient;
  encryptionKey?: string;
  credentialsService?: ChannelCredentialsService;
  integrationService?: IntegrationService;
}

/**
 * Publisher Tumblr teks-saja (SA §3.3, security P1-2/P1-3/P1-4/P1-5/P1-7).
 * - Mutex per-integration menutupi seluruh publish; penunggu membaca ulang DB.
 * - Refresh sekali per publish: persist-sebelum-retry + CAS atas ciphertext
 *   refresh lama (bukan updatedAt); CAS-0 = abort + re-read, tanpa retry.
 * - Media/empty postId/3xx/non-2xx = ERROR jujur, tidak ada PUBLISHED parsial.
 * - Tidak pernah meng-log state/code/URL/token/body provider.
 */
export class TumblrPublisher implements PostPublisher {
  private readonly db: LocalDbClient;
  private readonly encryptionKey?: string;
  private readonly credentials: ChannelCredentialsService;
  private readonly integrationService: IntegrationService;
  private readonly egress: TumblrEgressDeps;
  private readonly locks = new Map<string, Promise<void>>();

  constructor(deps: TumblrPublisherDeps) {
    this.db = deps.db;
    this.encryptionKey = deps.encryptionKey;
    this.credentials = deps.credentialsService ?? new ChannelCredentialsService(deps.db, deps.encryptionKey);
    this.integrationService = deps.integrationService ?? new IntegrationService(deps.db, deps.encryptionKey);
    this.egress = {
      ...(deps.env ? { env: deps.env } : {}),
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
    };
  }

  private async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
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

  private loadIntegration(orgId: string, id: string): typeof integrations.$inferSelect | undefined {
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

  private assertTextOnly(post: { content: string; image?: string | null; settings?: string | null }): string {
    const image = (post.image ?? '').trim();
    if (image && image !== '[]' && image !== '{}') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (post.settings) {
      try {
        const parsed = JSON.parse(post.settings);
        if (parsed && typeof parsed === 'object') {
          for (const key of ['media', 'images', 'video', 'videos', 'files', 'attachments']) {
            const value = (parsed as Record<string, unknown>)[key];
            if (Array.isArray(value) ? value.length > 0 : Boolean(value)) {
              throw new PublisherUnavailableError(UNAVAILABLE);
            }
          }
        }
      } catch (err) {
        if (err instanceof PublisherUnavailableError) throw err;
        // settings tidak valid JSON: abaikan (kunci selain media tidak dipakai).
      }
    }
    const text = (post.content ?? '').trim();
    if (!text) throw new PublisherUnavailableError(UNAVAILABLE);
    return text;
  }

  private async publishOnce(accessToken: string, blog: string, text: string): Promise<PublishResult> {
    const url = `https://api.tumblr.com/v2/blog/${blog}/posts`;
    const body = JSON.stringify({ content: [{ type: 'text', text }], state: 'published' });
    const data = await tumblrJsonFetch<{ response?: { id_string?: unknown; id?: unknown } }>(
      url,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body,
        maxBytes: TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
      },
      this.egress,
    );
    const rawId = data?.response?.id_string ?? data?.response?.id;
    const postId = assertTumblrPostId(rawId);
    return {
      releaseURL: `https://${blog}.tumblr.com/post/${encodeURIComponent(postId)}`,
      externalId: postId,
    };
  }

  async publish(post: Parameters<PostPublisher['publish']>[0], integration: Parameters<PostPublisher['publish']>[1]): Promise<PublishResult> {
    if (integration.providerIdentifier !== 'tumblr') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const orgId = post.organizationId;
    const text = this.assertTextOnly(post);

    // Mutex menutupi seluruh operasi publish per-integration (P1-4 butir 1).
    return this.withLock(`${orgId}:${integration.id}`, async () => {
      // Penunggu WAJIB membaca ulang baris DB terkini setelah lock.
      const row = this.loadIntegration(orgId, integration.id);
      if (
        !row ||
        row.providerIdentifier !== 'tumblr' ||
        row.disabled ||
        row.refreshNeeded ||
        !TUMBLR_BLOG_NAME_PATTERN.test(row.internalId)
      ) {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
      let token: string;
      try {
        token = await decryptSecret(row.token, this.encryptionKey);
      } catch {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }

      try {
        return await this.publishOnce(token, row.internalId, text);
      } catch (err) {
        if (!(err instanceof TumblrHttpError) || err.status !== 401 || !row.refreshToken) {
          throw new PublisherUnavailableError(UNAVAILABLE);
        }
        // Refresh tepat satu kali per publish (P1-4).
        let oldRefreshPlain: string;
        try {
          oldRefreshPlain = await decryptSecret(row.refreshToken, this.encryptionKey);
        } catch {
          this.integrationService.casMarkRefreshNeeded(orgId, row.id, row.refreshToken);
          throw new PublisherUnavailableError(UNAVAILABLE);
        }

        let grant: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
        try {
          const config = await this.credentials.resolveOrgOAuthConfig(orgId, row.providerConfigId ?? '', 'tumblr');
          grant = await tumblrJsonFetch<typeof grant>(
            TUMBLR_TOKEN_URL,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({
                grant_type: 'refresh_token',
                refresh_token: oldRefreshPlain,
                client_id: config.clientId,
                client_secret: config.clientSecret,
              }).toString(),
              maxBytes: TUMBLR_AUTH_RESPONSE_MAX_BYTES,
            },
            this.egress,
          );
          if (typeof grant.access_token !== 'string' || !grant.access_token) {
            throw new TumblrHttpError(0);
          }
        } catch {
          this.integrationService.casMarkRefreshNeeded(orgId, row.id, row.refreshToken);
          throw new PublisherUnavailableError(UNAVAILABLE);
        }

        const nextRefresh = typeof grant.refresh_token === 'string' && grant.refresh_token
          ? grant.refresh_token
          : oldRefreshPlain;
        const expiresIn = typeof grant.expires_in === 'number' && Number.isFinite(grant.expires_in)
          ? Math.min(Math.max(grant.expires_in, 60), 31_536_000)
          : 3600;
        // Persist SEBELUM retry, CAS atas ciphertext refresh lama (P1-4 butir 2-3).
        const persisted = await this.integrationService.casRotateTokens(orgId, row.id, row.refreshToken, {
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
        try {
          return await this.publishOnce(freshToken, fresh.internalId, text);
        } catch {
          throw new PublisherUnavailableError(UNAVAILABLE);
        }
      }
    });
  }
}
