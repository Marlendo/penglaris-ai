import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrations } from '@penglaris/db';
import { decryptSecret } from '../lib/encryption';
import { createPinnedEgress, type ProviderEgressDeps } from '../lib/oauth2-egress';
import {
  FACEBOOK_FEED_URL_PATTERN,
  FACEBOOK_FEED_URL_PREFIX,
  FACEBOOK_MAX_MESSAGE_CHARS,
  FACEBOOK_PAGE_ID_PATTERN,
  FACEBOOK_POST_ID_PATTERN,
  FACEBOOK_PUBLISH_RESPONSE_MAX_BYTES,
} from '../lib/facebook-two-step';
import { webhookTimeoutMs } from '../lib/safe-fetch';
import {
  PublisherUnavailableError,
  type PostPublisher,
  type PublishResult,
} from './post-publisher';

const UNAVAILABLE = 'Channel Facebook tidak tersedia untuk publikasi ini.';
const MEDIA_KEYS = ['media', 'images', 'image', 'video', 'videos', 'files', 'attachments', 'photo', 'photos', 'attached_media', 'file_url'];

/**
 * Publisher teks-saja Facebook (T8/T12; legacy social.adapter.ts:683-710):
 * - tolak baris inBetweenSteps/disabled/internalId tak berpola sebelum egress
 *   (defense-in-depth T8 atas baris manual/lama);
 * - body whitelist `{message, published:true}` ke literal `/v20.0/<pageId>/feed`,
 *   Bearer page token dari `integrations.token` v2: scoped org, TANPA query token;
 * - media → ERROR 0 egress; `link`/settings lain diabaikan milestone ini;
 * - bukti: `id` Graph `<pageId>_<postNumeric>` tervalidasi → releaseURL DIBANGUN
 *   dari pageId+postNumeric, TIDAK memakai `permalink_url` respons (T12);
 * - `error` object provider → ERROR generik tanpa body mentah; tanpa refresh.
 */
export class FacebookPublisher implements PostPublisher {
  private readonly db: LocalDbClient;
  private readonly encryptionKey?: string;
  private readonly egress: ProviderEgressDeps;
  private readonly pinned: ReturnType<typeof createPinnedEgress>;

  constructor(deps: ProviderEgressDeps & { db: LocalDbClient; encryptionKey?: string }) {
    this.db = deps.db;
    this.encryptionKey = deps.encryptionKey;
    this.egress = {
      ...(deps.env ? { env: deps.env } : {}),
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
      ...(deps.timeoutSignalFactory ? { timeoutSignalFactory: deps.timeoutSignalFactory } : {}),
    };
    this.pinned = createPinnedEgress(
      {
        identifier: 'facebook',
        allowedUrls: [],
        allowedPatterns: [FACEBOOK_FEED_URL_PATTERN],
        authResponseMaxBytes: FACEBOOK_PUBLISH_RESPONSE_MAX_BYTES,
        publishResponseMaxBytes: FACEBOOK_PUBLISH_RESPONSE_MAX_BYTES,
      },
      this.egress,
    );
  }

  private parseMessage(post: { content: string; image?: string | null; settings?: string | null }): string {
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
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const key of Object.keys(parsed as Record<string, unknown>)) {
          if (MEDIA_KEYS.includes(key)) throw new PublisherUnavailableError(UNAVAILABLE);
        }
      }
    }
    const message = (post.content ?? '').trim();
    if (!message || message.length > FACEBOOK_MAX_MESSAGE_CHARS) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return message;
  }

  async publish(
    post: Parameters<PostPublisher['publish']>[0],
    integration: Parameters<PostPublisher['publish']>[1],
    _credentials: Parameters<PostPublisher['publish']>[2],
  ): Promise<PublishResult> {
    if (integration.providerIdentifier !== 'facebook' || integration.inBetweenSteps || integration.disabled) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!FACEBOOK_PAGE_ID_PATTERN.test(integration.internalId)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const message = this.parseMessage(post);

    const row = this.db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, integration.id),
          eq(integrations.organizationId, post.organizationId),
          eq(integrations.providerIdentifier, 'facebook'),
          isNull(integrations.deletedAt),
        ),
      )
      .get();
    if (
      !row || row.disabled || row.inBetweenSteps || row.refreshNeeded ||
      !FACEBOOK_PAGE_ID_PATTERN.test(row.internalId)
    ) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let accessToken: string;
    try {
      accessToken = await decryptSecret(row.token, this.encryptionKey);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!accessToken) throw new PublisherUnavailableError(UNAVAILABLE);

    const pageId = row.internalId;
    const url = `${FACEBOOK_FEED_URL_PREFIX}${encodeURIComponent(pageId)}/feed`;
    let data: unknown;
    try {
      data = await this.pinned.jsonFetch<{
        id?: unknown;
        permalink_url?: unknown;
        error?: unknown;
      }>(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message, published: true }),
        timeoutMs: webhookTimeoutMs(this.egress.env ?? process.env),
        maxBytes: FACEBOOK_PUBLISH_RESPONSE_MAX_BYTES,
        followRedirects: false,
      });
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (data && typeof data === 'object' && (data as Record<string, unknown>).error !== undefined) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const rawId = data && typeof data === 'object' ? (data as Record<string, unknown>).id : undefined;
    if (typeof rawId !== 'string' || !FACEBOOK_POST_ID_PATTERN.test(rawId)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let postNumeric: string;
    const [idPage, idPost] = rawId.split('_');
    if (idPost !== undefined) {
      if (idPage !== pageId) throw new PublisherUnavailableError(UNAVAILABLE);
      postNumeric = idPost;
    } else {
      postNumeric = rawId;
    }
    return {
      releaseURL: `https://www.facebook.com/${pageId}/posts/${postNumeric}`,
      externalId: rawId,
    };
  }
}
