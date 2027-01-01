import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrations } from '@penglaris/db';
import { decryptSecret } from '../lib/encryption';
import { createG2InstanceEgress, type G2EgressDeps } from '../lib/g2-egress';
import { normalizeG2InstanceHost } from '../lib/g2-instance-host';
import {
  G2_MASTODON_ACCOUNT_ID_PATTERN,
  G2_MASTODON_CLIENT_MAX_CHARS,
  G2_MASTODON_MAX_LENGTH,
  G2_MASTODON_PATHS,
  G2_MASTODON_PUBLISH_RESPONSE_MAX_BYTES,
  G2_MASTODON_TOKEN_MAX_CHARS,
  isG2MastodonIdentifier,
} from '../lib/g2-mastodon';
import {
  PublisherUnavailableError,
  type PostPublisher,
  type PublishResult,
} from './post-publisher';

const UNAVAILABLE = 'Channel instance tidak tersedia untuk publikasi ini.';
const MEDIA_KEYS = ['media', 'images', 'video', 'videos', 'files', 'attachments', 'media_ids'];
const HOST_KEYS = [
  'instance', 'instanceUrl', 'instance_url', 'url', 'host', 'domain',
  'externalUrl', 'baseUrl', 'origin', 'endpoint', 'website',
];

/**
 * Publisher keluarga Mastodon-API G2a (A2/A3/A8/A10/A11/A12; laporan §3.5):
 * - SATU publisher untuk mastodon/akkoma/friendica/gotosocial dengan batas teks
 *   per identifier (`mastodon-base.ts:44-46`, masing-masing adapter :18-20).
 * - Kredensial dinamis satu-satunya sumber: parameter `credentials` dari
 *   job-runner DIABAIKAN; host/token dibaca ulang dari baris integrasi milik
 *   `post.organizationId`, blob `customInstanceDetails` v2: divalidasi ulang G2-H.
 * - Satu POST form string ke `{origin}/api/v1/statuses` dengan Bearer,
 *   `followRedirects:false`, timeout/maxBytes eksplisit.
 * - `externalId` = id digit dari respons; `releaseURL` = `{origin}/statuses/<id>`
 *   dari origin TERSIMPAN, BUKAN URL dari respons instance.
 * - Tanpa refresh/mutex CAS (token Mastodon abadi, `mastodon-base.ts:64-74`);
 *   401 → ERROR jujur satu egress. Media ditolak sebelum egress.
 */
export class MastodonFamilyPublisher implements PostPublisher {
  private readonly db: LocalDbClient;
  private readonly encryptionKey?: string;
  private readonly pinned: ReturnType<typeof createG2InstanceEgress>;

  constructor(deps: G2EgressDeps & { db: LocalDbClient; encryptionKey?: string }) {
    this.db = deps.db;
    this.encryptionKey = deps.encryptionKey;
    this.pinned = createG2InstanceEgress(
      'g2-mastodon',
      [G2_MASTODON_PATHS.statuses],
      deps,
    );
  }

  private parsePayload(post: {
    content: string;
    image?: string | null;
    settings?: string | null;
  }, maxLength: number): string {
    if (post.image !== undefined && post.image !== null && post.image !== '') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (post.settings) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(post.settings);
      } catch {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
      for (const key of Object.keys(parsed as Record<string, unknown>)) {
        if (MEDIA_KEYS.includes(key) || HOST_KEYS.includes(key)) {
          throw new PublisherUnavailableError(UNAVAILABLE);
        }
      }
    }
    const text = (post.content ?? '').trim();
    if (!text || text.length > maxLength) throw new PublisherUnavailableError(UNAVAILABLE);
    return text;
  }

  /** A8: hanya blob terenkripsi pada baris integrasi; tidak ada env/config fallback. */
  private async resolveStored(row: typeof integrations.$inferSelect): Promise<{
    hostname: string;
    accessToken: string;
  }> {
    if (!row.customInstanceDetails || !row.token) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let accessToken: string;
    let hostname: string;
    try {
      const parsed = JSON.parse(await decryptSecret(row.customInstanceDetails, this.encryptionKey));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('invalid blob');
      }
      const keys = Object.keys(parsed).sort();
      if (
        keys.length !== 3 ||
        keys.join(',') !== 'client_id,client_secret,instanceUrl'
      ) {
        throw new Error('invalid blob keys');
      }
      const obj = parsed as Record<string, unknown>;
      if (
        typeof obj.client_id !== 'string' || !obj.client_id || obj.client_id.length > G2_MASTODON_CLIENT_MAX_CHARS ||
        typeof obj.client_secret !== 'string' || !obj.client_secret || obj.client_secret.length > G2_MASTODON_CLIENT_MAX_CHARS
      ) {
        throw new Error('invalid client credentials');
      }
      // Re-validasi G2-H pada hostname dari blob setiap kali dibaca (A1/A2).
      hostname = normalizeG2InstanceHost(obj.instanceUrl);
      accessToken = await decryptSecret(row.token, this.encryptionKey);
      if (!accessToken || accessToken.length > G2_MASTODON_TOKEN_MAX_CHARS) {
        throw new Error('invalid access token');
      }
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { hostname, accessToken };
  }

  async publish(
    post: Parameters<PostPublisher['publish']>[0],
    integration: Parameters<PostPublisher['publish']>[1],
    _credentials: Parameters<PostPublisher['publish']>[2],
  ): Promise<PublishResult> {
    if (!isG2MastodonIdentifier(integration.providerIdentifier)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const maxLength = G2_MASTODON_MAX_LENGTH[integration.providerIdentifier];
    const text = this.parsePayload(post, maxLength);

    // Baca ulang baris scoped klaim post; jangan percaya host/token dari input lain.
    const row = this.db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, integration.id),
          eq(integrations.organizationId, post.organizationId),
          eq(integrations.providerIdentifier, integration.providerIdentifier),
          isNull(integrations.deletedAt),
        ),
      )
      .get();
    if (!row || row.disabled || row.refreshNeeded) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const { hostname, accessToken } = await this.resolveStored(row);
    const { origin } = this.pinned.buildUrl(hostname, G2_MASTODON_PATHS.statuses);

    let data: unknown;
    try {
      data = await this.pinned.jsonFetch<unknown>(hostname, G2_MASTODON_PATHS.statuses, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ status: text, visibility: 'public' }).toString(),
        maxBytes: G2_MASTODON_PUBLISH_RESPONSE_MAX_BYTES,
      });
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const rawId = data && typeof data === 'object'
      ? (data as Record<string, unknown>).id
      : undefined;
    if (typeof rawId !== 'string' || !G2_MASTODON_ACCOUNT_ID_PATTERN.test(rawId)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { releaseURL: `${origin}/statuses/${rawId}`, externalId: rawId };
  }
}
