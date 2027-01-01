import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrations } from '@penglaris/db';
import { decryptSecret } from '../lib/encryption';
import {
  MEDIUM_ACCOUNT_ID_PATTERN,
  MEDIUM_AUTH_HEADER,
  MEDIUM_AUTH_RESPONSE_MAX_BYTES,
  MEDIUM_BODY_MAX_CHARS,
  MEDIUM_POST_ID_PATTERN,
  MEDIUM_PUBLISH_RESPONSE_MAX_BYTES,
  MEDIUM_PUBLISH_STATUS_VALUES,
  MEDIUM_TITLE_MAX_CHARS,
  MEDIUM_USER_POSTS_URL_PATTERN,
  MEDIUM_USER_POSTS_URL_PREFIX,
} from '../lib/direct-providers';
import { createPinnedEgress, type PinnedEgress, type ProviderEgressDeps } from '../lib/oauth2-egress';
import { webhookTimeoutMs } from '../lib/safe-fetch';
import {
  PublisherUnavailableError,
  type PostPublisher,
  type PublishResult,
} from './post-publisher';

const UNAVAILABLE = 'Channel Medium tidak tersedia untuk publikasi ini.';
const MEDIUM_PUBLIC_HOST = 'medium.com';

interface MediumPayload {
  title: string;
  content: string;
}

/**
 * Channel G3 Medium (4at; paritas
 * `libraries/providers/medium/src/v1/social.adapter.ts:174-214`).
 * - Token integrasi statis per-org `integrations.token` v2: via jalur 4c,
 *   dikirim HANYA sebagai `Authorization: Bearer <token>` (:199);
 *   `refreshToken` kosong (:55-65) → tanpa refresh/mutex, 401 → satu egress.
 * - REM JEBAKAN DRAFT: legacy menentukan `publishStatus: settings?.publication
 *   ? 'draft' : 'public'` (:196) dan TIDAK membaca status dari respons. Port
 *   mewajibkan opt-in EKSPLISIT `settings.publishStatus === 'public'` (enum
 *   persis adapter) sebelum egress; ketiadaan / nilai lain / `settings.publication`
 *   → ERROR 0 egress, tidak pernah default diam-diam ke draft maupun public.
 * - Cabang publication (`/v1/publications/<id>/posts` :184, yang selalu draft)
 *   DITOLAK di fase ini (butuh pemilihan publikasi via endpoint tambahan).
 * - Bukti fail-closed: 2xx + `data.id` heks + `data.url` https host medium.com
 *   memuat id + `data.publishStatus === 'public'` dari respons (status tidak
 *   dibaca legacy, diwajibkan port agar tidak menandai draft sebagai PUBLISHED).
 * - `errors` array/object provider → ERROR generik tanpa body mentah.
 * - Media, tags, canonical, publication → ditolak ERROR 0 egress.
 */
export class MediumPublisher implements PostPublisher {
  private readonly db: LocalDbClient;
  private readonly encryptionKey?: string;
  private readonly pinned: PinnedEgress;
  private readonly egress: ProviderEgressDeps;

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
        identifier: 'medium',
        allowedUrls: [],
        allowedPatterns: [MEDIUM_USER_POSTS_URL_PATTERN],
        authResponseMaxBytes: MEDIUM_AUTH_RESPONSE_MAX_BYTES,
        publishResponseMaxBytes: MEDIUM_PUBLISH_RESPONSE_MAX_BYTES,
      },
      this.egress,
    );
  }

  /** Whitelist ketat: `settings.publishStatus:'public'` dan `settings.title` wajib (adapter :189,:196), `post.content`. */
  private parsePayload(post: {
    content: string;
    image?: string | null;
    settings?: string | null;
  }): MediumPayload {
    if (post.image !== undefined && post.image !== null && post.image !== '') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!post.settings) throw new PublisherUnavailableError(UNAVAILABLE); // opt-in eksplisit wajib
    let parsed: unknown;
    try {
      parsed = JSON.parse(post.settings);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const settings = parsed as Record<string, unknown>;
    for (const key of Object.keys(settings)) {
      // `__type` = discriminator DTO; `subtitle` = field DTO yang tidak dipakai endpoint post.
      if (key !== 'title' && key !== 'publishStatus' && key !== '__type' && key !== 'subtitle') {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
    }
    if (settings.publishStatus !== MEDIUM_PUBLISH_STATUS_VALUES[0]) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const rawTitle = settings.title;
    if (typeof rawTitle !== 'string') throw new PublisherUnavailableError(UNAVAILABLE);
    const title = rawTitle.trim();
    if (!title || title.length > MEDIUM_TITLE_MAX_CHARS) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const content = (post.content ?? '').trim();
    if (!content || content.length > MEDIUM_BODY_MAX_CHARS) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { title, content };
  }

  private async publishOnce(
    accessToken: string,
    authorId: string,
    payload: MediumPayload,
  ): Promise<PublishResult> {
    const url = `${MEDIUM_USER_POSTS_URL_PREFIX}${authorId}/posts`;
    const data = await this.pinned.jsonFetch<{
      data?: { id?: unknown; url?: unknown; publishStatus?: unknown };
      errors?: unknown;
      error?: unknown;
    }>(
      url,
      {
        method: 'POST',
        headers: {
          [MEDIUM_AUTH_HEADER]: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: payload.title,
          contentFormat: 'markdown',
          content: payload.content,
          publishStatus: MEDIUM_PUBLISH_STATUS_VALUES[0],
        }),
        timeoutMs: webhookTimeoutMs(this.egress.env ?? process.env),
        maxBytes: MEDIUM_PUBLISH_RESPONSE_MAX_BYTES,
        followRedirects: false,
      },
    );
    if (
      (data?.error !== undefined && data.error !== null && data.error !== '') ||
      (Array.isArray(data?.errors) && data.errors.length > 0) ||
      (data?.errors !== undefined && data.errors !== null && !Array.isArray(data.errors))
    ) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const postData = data?.data;
    if (!postData || typeof postData !== 'object') throw new PublisherUnavailableError(UNAVAILABLE);
    // Status publikasi dari respons WAJIB 'public' — jangan pernah PUBLISHED untuk draft.
    if (postData.publishStatus !== MEDIUM_PUBLISH_STATUS_VALUES[0]) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const rawId = postData.id;
    if (typeof rawId !== 'string' || !MEDIUM_POST_ID_PATTERN.test(rawId)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const rawUrl = postData.url;
    if (typeof rawUrl !== 'string') throw new PublisherUnavailableError(UNAVAILABLE);
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== MEDIUM_PUBLIC_HOST ||
      parsed.username || parsed.password ||
      !(parsed.pathname.endsWith(`-${rawId}`) || parsed.pathname.endsWith(`/${rawId}`))
    ) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { releaseURL: parsed.toString(), externalId: rawId };
  }

  async publish(post: Parameters<PostPublisher['publish']>[0], integration: Parameters<PostPublisher['publish']>[1]): Promise<PublishResult> {
    if (integration.providerIdentifier !== 'medium') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const payload = this.parsePayload(post);

    const row = this.db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, integration.id),
          eq(integrations.organizationId, post.organizationId),
          eq(integrations.providerIdentifier, 'medium'),
          isNull(integrations.deletedAt),
        ),
      )
      .get();
    if (!row || row.disabled || row.refreshNeeded || !MEDIUM_ACCOUNT_ID_PATTERN.test(row.internalId)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let accessToken: string;
    try {
      accessToken = await decryptSecret(row.token, this.encryptionKey);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!accessToken) throw new PublisherUnavailableError(UNAVAILABLE);
    try {
      return await this.publishOnce(accessToken, row.internalId, payload);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
  }
}
