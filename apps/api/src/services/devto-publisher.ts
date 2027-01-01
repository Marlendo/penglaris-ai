import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrations } from '@penglaris/db';
import { decryptSecret } from '../lib/encryption';
import {
  DEVTO_API_KEY_HEADER,
  DEVTO_ARTICLES_URL,
  DEVTO_AUTH_RESPONSE_MAX_BYTES,
  DEVTO_BODY_MAX_CHARS,
  DEVTO_POST_ID_PATTERN,
  DEVTO_PUBLISH_RESPONSE_MAX_BYTES,
  DEVTO_TITLE_MAX_CHARS,
  DEVTO_ACCOUNT_ID_PATTERN,
} from '../lib/direct-providers';
import { createPinnedEgress, type PinnedEgress, type ProviderEgressDeps } from '../lib/oauth2-egress';
import { webhookTimeoutMs } from '../lib/safe-fetch';
import {
  PublisherUnavailableError,
  type PostPublisher,
  type PublishResult,
} from './post-publisher';

const UNAVAILABLE = 'Channel Dev.to tidak tersedia untuk publikasi ini.';

export interface DevToPublisherDeps extends ProviderEgressDeps {
  db: LocalDbClient;
  encryptionKey?: string;
}

interface DevToArticle {
  title: string;
  bodyMarkdown: string;
}

/**
 * Channel G3 pertama — Dev.to direct API-key (paritas
 * `libraries/providers/devto/src/v1/social.adapter.ts:293-333`).
 * - TANPA endpoint OAuth connect baru: kredensial per-org memakai jalur 4c
 *   existing (`POST /integrations` → `integrations.token` terenkripsi v2:),
 *   didekripsi server dan dikirim HANYA sebagai header `api-key`.
 * - API key statis, `refreshToken` kosong (`:65-75`): mutex/CAS refresh
 *   `OAuth2PublisherSupport` TIDAK dipakai; tidak ada env fallback.
 * - SATU POST literal `https://dev.to/api/articles` JSON
 *   `{article:{title, body_markdown, published:true}}` (`:301-322`).
 * - Bukti WAJIB dari respons: `id` nyata (`:300,:329`) DAN `url` https
 *   `dev.to` (`:330`) — tanpa fallback karangan, tanpa template root channel.
 * - Media, tags, main_image, organization, canonical DITUNDA (milestone terpisah);
 *   payload asing ditolak ERROR sebelum egress.
 * - Runbook duplikat: tanpa idempotency key; bila respons hilang sesudah
 *   artikel dibuat, requeue manual wajib cek akun Dev.to terlebih dahulu
 *   (ledger `running` dari `job-runner.ts:74-105` = jejak intent).
 */
export class DevToPublisher implements PostPublisher {
  private readonly db: LocalDbClient;
  private readonly encryptionKey?: string;
  private readonly pinned: PinnedEgress;
  private readonly egress: ProviderEgressDeps;

  constructor(deps: DevToPublisherDeps) {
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
        identifier: 'devto',
        allowedUrls: [DEVTO_ARTICLES_URL],
        authResponseMaxBytes: DEVTO_AUTH_RESPONSE_MAX_BYTES,
        publishResponseMaxBytes: DEVTO_PUBLISH_RESPONSE_MAX_BYTES,
      },
      this.egress,
    );
  }

  /** Whitelist ketat: hanya `settings.title` (atau `post.title` existing) + `post.content`. */
  private parsePayload(post: {
    title?: string | null;
    content: string;
    image?: string | null;
    settings?: string | null;
  }): DevToArticle {
    if (post.image !== undefined && post.image !== null && post.image !== '') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let settingsTitle: unknown;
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
      const settings = parsed as Record<string, unknown>;
      if (Object.keys(settings).some((k) => k !== 'title')) {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
      settingsTitle = settings.title;
    }
    const rawTitle = settingsTitle !== undefined ? settingsTitle : post.title;
    if (typeof rawTitle !== 'string') throw new PublisherUnavailableError(UNAVAILABLE);
    const title = rawTitle.trim();
    if (!title || title.length > DEVTO_TITLE_MAX_CHARS) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const bodyMarkdown = (post.content ?? '').trim();
    if (!bodyMarkdown || bodyMarkdown.length > DEVTO_BODY_MAX_CHARS) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { title, bodyMarkdown };
  }

  private async publishOnce(apiKey: string, article: DevToArticle): Promise<PublishResult> {
    const data = await this.pinned.jsonFetch<{
      id?: unknown;
      url?: unknown;
      error?: unknown;
      errors?: unknown;
    }>(
      DEVTO_ARTICLES_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [DEVTO_API_KEY_HEADER]: apiKey,
        },
        body: JSON.stringify({
          article: {
            title: article.title,
            body_markdown: article.bodyMarkdown,
            published: true,
          },
        }),
        timeoutMs: webhookTimeoutMs(this.egress.env ?? process.env),
        maxBytes: DEVTO_PUBLISH_RESPONSE_MAX_BYTES,
        followRedirects: false,
      },
    );
    if (
      (data?.error !== undefined && data.error !== null && data.error !== '') ||
      (Array.isArray(data?.errors) && data.errors.length > 0)
    ) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const rawId = typeof data?.id === 'number' && Number.isFinite(data.id)
      ? String(data.id)
      : data?.id;
    if (typeof rawId !== 'string' || !DEVTO_POST_ID_PATTERN.test(rawId)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const rawUrl = data?.url;
    if (typeof rawUrl !== 'string') throw new PublisherUnavailableError(UNAVAILABLE);
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'dev.to' ||
      segments.length < 2 ||
      !(segments[segments.length - 1] === rawId || segments[segments.length - 1].endsWith(`-${rawId}`))
    ) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { releaseURL: parsed.toString(), externalId: rawId };
  }

  async publish(post: Parameters<PostPublisher['publish']>[0], integration: Parameters<PostPublisher['publish']>[1]): Promise<PublishResult> {
    if (integration.providerIdentifier !== 'devto') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const orgId = post.organizationId;
    const article = this.parsePayload(post);

    const row = this.db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, integration.id),
          eq(integrations.organizationId, orgId),
          eq(integrations.providerIdentifier, 'devto'),
          isNull(integrations.deletedAt),
        ),
      )
      .get();
    if (!row || row.disabled || row.refreshNeeded || !DEVTO_ACCOUNT_ID_PATTERN.test(row.internalId)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let apiKey: string;
    try {
      apiKey = await decryptSecret(row.token, this.encryptionKey);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!apiKey) throw new PublisherUnavailableError(UNAVAILABLE);
    try {
      return await this.publishOnce(apiKey, article);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
  }
}
