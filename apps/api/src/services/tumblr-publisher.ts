import { eq } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { getMaxFileSizeBytes } from '../lib/media-storage';
import { createPinnedEgress, type PinnedEgress, type ProviderEgressDeps } from '../lib/oauth2-egress';
import { TUMBLR_OAUTH_SPEC } from '../lib/oauth2-providers';
import {
  TumblrHttpError,
  buildTumblrMultipart,
  buildTumblrNpfPayload,
  TUMBLR_AUTH_RESPONSE_MAX_BYTES,
  TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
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
import { TUMBLR_BLOG_NAME_PATTERN, assertTumblrPostId } from '../lib/tumblr-oauth';
import { webhookTimeoutMs } from '../lib/safe-fetch';
import { ChannelCredentialsService } from './channel-credentials-service';
import { FileService } from './file-service';
import { IntegrationService } from './integration-service';
import { OAuth2PublisherSupport } from './oauth2-publisher-support';
import {
  PublisherUnavailableError,
  type PostPublisher,
  type PublishResult,
} from './post-publisher';

const UNAVAILABLE = 'Channel Tumblr tidak tersedia untuk publikasi ini.';
const POSTS_PATTERN = /^https:\/\/api\.tumblr\.com\/v2\/blog\/[a-z0-9][a-z0-9-]{0,127}\/posts$/;

export interface TumblrPublisherDeps extends ProviderEgressDeps {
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
 * milestone M1–M8) di atas framework 4al. Mutex/CAS-refresh dipakai bersama
 * lewat `OAuth2PublisherSupport`; seluruh validasi M1–M8 tidak berubah.
 * - M8 no-follow: semua 3xx pada publish = ERROR, leg kedua 0 request.
 * - Runbook duplikat (M7): bila respons hilang setelah Tumblr memproses POST,
 *   post jatuh ERROR dan requeue manual dapat menggandakan foto. Operator
 *   WAJIB memeriksa blog Tumblr terlebih dahulu (ledger `running` dari
 *   `job-runner.ts:74-105` adalah jejak intent). Tidak ada header idempotency
 *   yang dikarang; crash di jendela sama meninggalkan `PUBLISHING` menggantung.
 * - Tidak pernah meng-log state/code/URL/token/snippet bytes foto.
 */
export class TumblrPublisher implements PostPublisher {
  private readonly support: OAuth2PublisherSupport;
  private readonly fileService: FileService;
  private readonly egress: ProviderEgressDeps;
  private readonly pinned: PinnedEgress;

  constructor(deps: TumblrPublisherDeps) {
    this.support = new OAuth2PublisherSupport(deps);
    this.fileService = deps.fileService ?? new FileService(deps.db);
    this.egress = {
      ...(deps.env ? { env: deps.env } : {}),
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
      ...(deps.timeoutSignalFactory ? { timeoutSignalFactory: deps.timeoutSignalFactory } : {}),
    };
    this.pinned = createPinnedEgress(
      {
        identifier: 'tumblr',
        allowedUrls: [TUMBLR_OAUTH_SPEC.tokenUrl],
        allowedPatterns: [POSTS_PATTERN],
        authResponseMaxBytes: TUMBLR_AUTH_RESPONSE_MAX_BYTES,
        publishResponseMaxBytes: TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
        errorClass: TumblrHttpError,
      },
      this.egress,
    );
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
        ? await this.pinned.jsonFetch<{ response?: { id_string?: unknown; id?: unknown } }>(
            url,
            {
              method: 'POST',
              headers: { ...headers, 'Content-Type': request.contentType },
              body: request.body as string,
              timeoutMs: request.timeoutMs,
              maxBytes: TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
              followRedirects: false,
            },
          )
        : await this.pinned.multipartFetch<{ response?: { id_string?: unknown; id?: unknown } }>(
            url,
            {
              body: request.body as Uint8Array,
              contentType: request.contentType,
              headers,
              timeoutMs: request.timeoutMs,
              maxBytes: TUMBLR_PUBLISH_RESPONSE_MAX_BYTES,
            },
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
    return this.support.withLock(`${orgId}:${integration.id}`, async () => {
      // Penunggu WAJIB membaca ulang baris DB terkini setelah lock.
      const row = this.support.loadIntegration(orgId, integration.id);
      if (
        !row ||
        row.providerIdentifier !== 'tumblr' ||
        row.disabled ||
        row.refreshNeeded ||
        !TUMBLR_BLOG_NAME_PATTERN.test(row.internalId)
      ) {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
      const photo = payload.media ? await this.resolvePhoto(orgId, payload.media) : null;
      const request = this.buildRequest(payload, photo);
      let token: string;
      try {
        token = await this.support.decrypt(row.token);
      } catch {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }

      try {
        return await this.publishOnce(token, row.internalId, request);
      } catch (err) {
        if (!(err instanceof TumblrHttpError) || err.status !== 401) {
          throw new PublisherUnavailableError(UNAVAILABLE);
        }
        // Refresh tepat satu kali per publish (P1-4); CAS ciphertext + persist-sebelum-retry.
        const refreshed = await this.support.refreshAfter401(orgId, row, TUMBLR_OAUTH_SPEC, this.egress);
        // M4c: bangun ulang body penuh dari bytes yang sama (bukan stream terkonsumsi).
        const retryRequest = this.buildRequest(payload, photo);
        try {
          return await this.publishOnce(refreshed.accessToken, refreshed.integration.internalId, retryRequest);
        } catch {
          throw new PublisherUnavailableError(UNAVAILABLE);
        }
      }
    });
  }
}
