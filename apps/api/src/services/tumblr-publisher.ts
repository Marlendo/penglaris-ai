import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrations } from '@penglaris/db';
import { getMaxFileSizeBytes } from '../lib/media-storage';
import { decryptSecret } from '../lib/encryption';
import {
  TumblrHttpError,
  buildTumblrMultipart,
  buildTumblrNpfPayload,
  tumblrJsonFetch,
  tumblrMultipartFetch,
  type TumblrEgressDeps,
} from '../lib/tumblr-egress';
import {
  TUMBLR_ALLOWED_PHOTO_MIME,
  TUMBLR_MAX_CAPTION_CHARS,
  TUMBLR_MAX_ALT_CHARS,
  TUMBLR_MEDIA_FIELD,
  parseTumblrMediaField,
  sniffTumblrPhotoMime,
  tumblrMultipartTimeoutMs,
  tumblrPhotoSizeLimit,
  type TumblrMediaAttachment,
} from '../lib/tumblr-media';
import {
  TUMBLR_AUTH_RESPONSE_MAX_BYTES,
  TUMBLR_BLOG_NAME_PATTERN,
  TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
  TUMBLR_TOKEN_URL,
  assertTumblrPostId,
} from '../lib/tumblr-oauth';
import { webhookTimeoutMs } from '../lib/safe-fetch';
import { ChannelCredentialsService } from './channel-credentials-service';
import { FileService } from './file-service';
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
  fileService?: FileService;
}

interface ParsedPostPayload {
  caption: string;
  media: TumblrMediaAttachment | null;
}
interface ResolvedPhoto {
  bytes: Uint8Array;
  mimeType: 'image/jpeg' | 'image/png' | 'image/gif';
}
interface PublishRequest {
  body: string | Uint8Array;
  contentType: string;
  timeoutMs: number;
}

/**
 * Publisher Tumblr teks + foto tunggal (SA §3.3, security P1/P1-1…P1-7,
 * milestone M1–M8). Format kanonik `posts.image` = JSON array ≤1 entri
 * `["<fileId>"]` atau `[{id, alt?}]` (sumber alt tunggal = entri post).
 * - Mutex per-integration + re-read DB; refresh sekali + CAS ciphertext.
 * - M8 no-follow: semua 3xx pada publish = ERROR, leg kedua 0 request.
 * - Runbook duplikat (M7): bila respons hilang setelah Tumblr memproses POST,
 *   post jatuh ERROR dan requeue manual dapat menggandakan foto. Operator
 *   WAJIB memeriksa blog Tumblr terlebih dahulu (ledger `running` dari
 *   `job-runner.ts:74-105` adalah jejak intent). Tidak ada header idempotency
 *   yang dikarang; crash di jendela sama meninggalkan `PUBLISHING` menggantung.
 * - Tidak pernah meng-log state/code/URL/token/snippet bytes foto.
 */
export class TumblrPublisher implements PostPublisher {
  private readonly db: LocalDbClient;
  private readonly encryptionKey?: string;
  private readonly credentials: ChannelCredentialsService;
  private readonly integrationService: IntegrationService;
  private readonly fileService: FileService;
  private readonly egress: TumblrEgressDeps;
  private readonly locks = new Map<string, Promise<void>>();

  constructor(deps: TumblrPublisherDeps) {
    this.db = deps.db;
    this.encryptionKey = deps.encryptionKey;
    this.credentials = deps.credentialsService ?? new ChannelCredentialsService(deps.db, deps.encryptionKey);
    this.integrationService = deps.integrationService ?? new IntegrationService(deps.db, deps.encryptionKey);
    this.fileService = deps.fileService ?? new FileService(deps.db);
    this.egress = {
      ...(deps.env ? { env: deps.env } : {}),
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
      ...(deps.timeoutSignalFactory ? { timeoutSignalFactory: deps.timeoutSignalFactory } : {}),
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

  /** M1/M6: fail-fast tanpa baca blob maupun egress. */
  private parsePayload(post: { content: string; image?: string | null; settings?: string | null }): ParsedPostPayload {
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
      }
    }
    const caption = (post.content ?? '').trim();
    if (caption.length > TUMBLR_MAX_CAPTION_CHARS) throw new PublisherUnavailableError(UNAVAILABLE);

    let media: TumblrMediaAttachment | null;
    try {
      media = parseTumblrMediaField(post.image);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (media?.alt !== undefined &&
        (typeof media.alt !== 'string' || media.alt.length > TUMBLR_MAX_ALT_CHARS)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!media && !caption) throw new PublisherUnavailableError(UNAVAILABLE);
    return { caption, media };
  }

  /** M1/M2/M3: metadata scoped org dulu, plafon pre-read, equality, sniffing segitiga. */
  private async resolvePhoto(orgId: string, media: TumblrMediaAttachment): Promise<ResolvedPhoto> {
    let loaded: Awaited<ReturnType<FileService['loadScopedBytesForPublish']>>;
    try {
      loaded = await this.fileService.loadScopedBytesForPublish(
        orgId, media.fileId, tumblrPhotoSizeLimit(getMaxFileSizeBytes()),
      );
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const { row, bytes } = loaded;
    const sniffed = sniffTumblrPhotoMime(bytes);
    const declared = (row.metadata ?? {}) as Record<string, unknown>;
    if (
      !sniffed ||
      !TUMBLR_ALLOWED_PHOTO_MIME.has(sniffed) ||
      sniffed !== row.type ||
      sniffed !== declared.mimeType
    ) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { bytes, mimeType: sniffed };
  }

  /** M4/M6: body bytes manual atau JSON string; tidak pernah stream. */
  private buildRequest(payload: ParsedPostPayload, photo: ResolvedPhoto | null): PublishRequest {
    if (photo) {
      const npf = buildTumblrNpfPayload({
        caption: payload.caption,
        photo: {
          mimeType: photo.mimeType,
          identifier: TUMBLR_MEDIA_FIELD,
          ...(payload.media?.alt ? { alt: payload.media.alt } : {}),
        },
      });
      const multipart = buildTumblrMultipart({
        bytes: photo.bytes, mimeType: photo.mimeType, payload: npf,
      });
      return {
        body: multipart.body,
        contentType: multipart.contentType,
        timeoutMs: tumblrMultipartTimeoutMs(photo.bytes.byteLength),
      };
    }
    return {
      body: JSON.stringify(buildTumblrNpfPayload({ caption: payload.caption })),
      contentType: 'application/json',
      timeoutMs: webhookTimeoutMs(this.egress.env ?? process.env),
    };
  }

  private async publishOnce(
    accessToken: string,
    blog: string,
    request: PublishRequest,
  ): Promise<PublishResult> {
    const url = `https://api.tumblr.com/v2/blog/${blog}/posts`;
    const headers = { Authorization: `Bearer ${accessToken}` };
    const data =
      request.contentType === 'application/json'
        ? await tumblrJsonFetch<{ response?: { id_string?: unknown; id?: unknown } }>(
            url,
            {
              method: 'POST',
              headers: { ...headers, 'Content-Type': request.contentType },
              body: request.body as string,
              timeoutMs: request.timeoutMs,
              maxBytes: TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
            },
            this.egress,
          )
        : await tumblrMultipartFetch<{ response?: { id_string?: unknown; id?: unknown } }>(
            url,
            {
              body: request.body as Uint8Array,
              contentType: request.contentType,
              headers,
              timeoutMs: request.timeoutMs,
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
    const payload = this.parsePayload(post);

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
      // Resolusi bytes final di dalam lock, sebelum egress apa pun.
      const photo = payload.media ? await this.resolvePhoto(orgId, payload.media) : null;
      const request = this.buildRequest(payload, photo);
      let token: string;
      try {
        token = await decryptSecret(row.token, this.encryptionKey);
      } catch {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }

      try {
        return await this.publishOnce(token, row.internalId, request);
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
        // M4c: bangun ulang body penuh dari bytes yang sama (bukan stream terkonsumsi).
        const retryRequest = this.buildRequest(payload, photo);
        try {
          return await this.publishOnce(freshToken, fresh.internalId, retryRequest);
        } catch {
          throw new PublisherUnavailableError(UNAVAILABLE);
        }
      }
    });
  }
}
