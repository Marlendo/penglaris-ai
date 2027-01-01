import type { LocalDbClient } from '@penglaris/db';
import { createPinnedEgress, type PinnedEgress, type ProviderEgressDeps } from '../lib/oauth2-egress';
import {
  REDDIT_AUTH_RESPONSE_MAX_BYTES,
  REDDIT_OAUTH_SPEC,
  REDDIT_POST_ID_PATTERN,
  REDDIT_PUBLISH_RESPONSE_MAX_BYTES,
  REDDIT_SUBMIT_URL,
  REDDIT_SUBREDDIT_PATTERN,
  REDDIT_TOKEN_URL,
  REDDIT_USER_INFO_URL,
} from '../lib/oauth2-providers';
import { webhookTimeoutMs } from '../lib/safe-fetch';
import { ChannelCredentialsService } from './channel-credentials-service';
import { IntegrationService } from './integration-service';
import { OAuth2PublisherSupport } from './oauth2-publisher-support';
import {
  PublisherUnavailableError,
  type PostPublisher,
  type PublishResult,
} from './post-publisher';

const UNAVAILABLE = 'Channel Reddit tidak tersedia untuk publikasi ini.';
const MAX_TITLE_CHARS = 300;
const MAX_TEXT_CHARS = 10_000;

export interface RedditPublisherDeps extends ProviderEgressDeps {
  db: LocalDbClient;
  encryptionKey?: string;
  credentialsService?: ChannelCredentialsService;
  integrationService?: IntegrationService;
}

interface RedditSelfPost {
  sr: string;
  title: string;
  text: string;
}

/**
 * Reddit self-post teks (4an) berbasis adapter legacy
 * `libraries/providers/reddit/src/v1/social.adapter.ts:250-365`.
 * - SATU POST `https://oauth.reddit.com/api/submit` form `api_type=json`,
 *   `kind=self`, `sr`, `title`, `text` (`:265-308`).
 * - Bukti WAJIB dari data respons submit itu sendiri: `json.data.id` nyata
 *   (`:320-322`) DAN `json.data.url` https `www.reddit.com` yang memuat id itu
 *   (`:314,:349`). Tidak ada fallback `makeId`, tidak ada template root channel,
 *   tidak ada WebSocket fallback (`:324-345`); `json.errors` non-kosong = ERROR.
 * - Media 2-step (`/api/media/asset` + upload_url dinamis, `:201-248`) dan
 *   postingan link/image/video DITUNDA eksplisit; `posts.image` & kunci media
 *   di `settings` ditolak ERROR sebelum egress.
 * - Basic `client_id:client_secret` diparameterisasi framework
 *   (`oauth2-provider-spec.ts:186-225`); header diperlakukan sebagai secret,
 *   tidak pernah di-log. Tanpa User-Agent karangan (legacy tidak menyetelnya).
 * - Runbook duplikat (M7): tanpa idempotency key yang dikarang; bila respons
 *   hilang sesudah submit diproses, requeue manual wajib cek subreddit/blog
 *   terlebih dahulu (ledger `running` dari `job-runner.ts:74-105` = jejak intent).
 * - BYO per-org eksklusif; tanpa env fallback baru.
 */
export class RedditPublisher implements PostPublisher {
  private readonly support: OAuth2PublisherSupport;
  private readonly egress: ProviderEgressDeps;
  private readonly pinned: PinnedEgress;

  constructor(deps: RedditPublisherDeps) {
    this.support = new OAuth2PublisherSupport(deps);
    this.egress = {
      ...(deps.env ? { env: deps.env } : {}),
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
      ...(deps.timeoutSignalFactory ? { timeoutSignalFactory: deps.timeoutSignalFactory } : {}),
    };
    this.pinned = createPinnedEgress(
      {
        identifier: 'reddit',
        allowedUrls: [REDDIT_TOKEN_URL, REDDIT_SUBMIT_URL, REDDIT_USER_INFO_URL],
        authResponseMaxBytes: REDDIT_AUTH_RESPONSE_MAX_BYTES,
        publishResponseMaxBytes: REDDIT_PUBLISH_RESPONSE_MAX_BYTES,
      },
      this.egress,
    );
  }

  /** Whitelist ketat: hanya `settings.subreddit` + `settings.title` opsional; tanpa media/link. */
  private parsePayload(post: {
    content: string;
    image?: string | null;
    settings?: string | null;
  }): RedditSelfPost {
    if (post.image !== undefined && post.image !== null && post.image !== '') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!post.settings) throw new PublisherUnavailableError(UNAVAILABLE);
    let raw: unknown;
    try {
      raw = JSON.parse(post.settings);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const settings = raw as Record<string, unknown>;
    if (Object.keys(settings).some((k) => k !== 'subreddit' && k !== 'title')) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (typeof settings.subreddit !== 'string') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    // Paritas `:297` (`replace('/r/','').toLowerCase()`), tanpa loop multi-subreddit.
    const sr = settings.subreddit.replace(/^\/?r\//i, '').toLowerCase();
    if (!REDDIT_SUBREDDIT_PATTERN.test(sr)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let title = '';
    if (settings.title !== undefined) {
      if (typeof settings.title !== 'string') throw new PublisherUnavailableError(UNAVAILABLE);
      title = settings.title.trim();
      if (!title || title.length > MAX_TITLE_CHARS) throw new PublisherUnavailableError(UNAVAILABLE);
    } else {
      // Reddit self-post mewajibkan judul; tidak mengarang judul dari content.
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const text = (post.content ?? '').trim();
    if (!text || text.length > MAX_TEXT_CHARS) throw new PublisherUnavailableError(UNAVAILABLE);
    return { sr, title, text };
  }

  private async publishOnce(accessToken: string, input: RedditSelfPost): Promise<PublishResult> {
    const body = new URLSearchParams({
      api_type: 'json',
      kind: 'self',
      sr: input.sr,
      title: input.title,
      text: input.text,
    }).toString();
    const data = await this.pinned.jsonFetch<{
      json?: { errors?: unknown; data?: { id?: unknown; url?: unknown } };
    }>(
      REDDIT_SUBMIT_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
        timeoutMs: webhookTimeoutMs(this.egress.env ?? process.env),
        maxBytes: REDDIT_PUBLISH_RESPONSE_MAX_BYTES,
        followRedirects: false,
      },
    );
    const errors = data?.json?.errors;
    if (errors !== undefined && (!Array.isArray(errors) || errors.length > 0)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const rawId = data?.json?.data?.id;
    if (typeof rawId !== 'string' || !REDDIT_POST_ID_PATTERN.test(rawId)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const rawUrl = data?.json?.data?.url;
    if (typeof rawUrl !== 'string') throw new PublisherUnavailableError(UNAVAILABLE);
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'www.reddit.com' ||
      !parsed.pathname.includes(`/comments/${rawId}/`)
    ) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { releaseURL: parsed.toString(), externalId: rawId };
  }

  async publish(post: Parameters<PostPublisher['publish']>[0], integration: Parameters<PostPublisher['publish']>[1]): Promise<PublishResult> {
    if (integration.providerIdentifier !== 'reddit') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const orgId = post.organizationId;
    const input = this.parsePayload(post);

    return this.support.withLock(`${orgId}:${integration.id}`, async () => {
      const row = this.support.loadIntegration(orgId, integration.id);
      if (
        !row ||
        row.providerIdentifier !== 'reddit' ||
        row.disabled ||
        row.refreshNeeded
      ) {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
      let token: string;
      try {
        token = await this.support.decrypt(row.token);
      } catch {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }

      try {
        return await this.publishOnce(token, input);
      } catch (err) {
        const status = err instanceof Error && 'status' in err ? (err as { status: number }).status : 0;
        if (status !== 401) throw new PublisherUnavailableError(UNAVAILABLE);
        // Refresh sekali + CAS ciphertext + persist-sebelum-retry (P1-4).
        const refreshed = await this.support.refreshAfter401(orgId, row, REDDIT_OAUTH_SPEC, this.egress);
        try {
          return await this.publishOnce(refreshed.accessToken, input);
        } catch {
          throw new PublisherUnavailableError(UNAVAILABLE);
        }
      }
    });
  }
}
