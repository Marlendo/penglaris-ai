import type { LocalDbClient } from '@penglaris/db';
import { createPinnedEgress, type PinnedEgress, type ProviderEgressDeps } from '../lib/oauth2-egress';
import {
  KICK_CHAT_URL,
  KICK_MAX_MESSAGE_CHARS,
  KICK_OAUTH_SPEC,
  KICK_PUBLISH_RESPONSE_MAX_BYTES,
  assertKickChannel,
  assertKickMessageId,
  assertKickUserId,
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

const UNAVAILABLE = 'Channel Kick tidak tersedia untuk publikasi ini.';

export interface KickPublisherDeps extends ProviderEgressDeps {
  db: LocalDbClient;
  encryptionKey?: string;
  credentialsService?: ChannelCredentialsService;
  integrationService?: IntegrationService;
}

/**
 * Channel bukti G1a (4al): Kick OAuth2 host-tetap, teks-saja.
 * Paritas `libraries/providers/kick/src/v1/social.adapter.ts:197-227`:
 * POST literal `https://api.kick.com/public/v1/chat` JSON `{type:'user',
 * content, broadcaster_user_id}` + Bearer; `releaseURL` dari channel tervalidasi,
 * `externalId` dari `message_id` nyata 2xx.
 * Media DITUNDA eksplisit: adapter legacy menyatakan chat tidak mendukung
 * lampiran media (`:199`), sehingga M1–M8 tidak diterapkan untuk Kick.
 * Runbook duplikat (M7): tanpa idempotency key yang dikarang; bila respons
 * hilang sesudah pesan terkirim, requeue manual wajib cek chat channel lebih
 * dulu (ledger `running` dari `job-runner.ts:74-105` = jejak intent).
 * Tanpa env fallback: BYO per-org `OrgProviderConfiguration` saja.
 */
export class KickPublisher implements PostPublisher {
  private readonly support: OAuth2PublisherSupport;
  private readonly egress: ProviderEgressDeps;
  private readonly pinned: PinnedEgress;

  constructor(deps: KickPublisherDeps) {
    this.support = new OAuth2PublisherSupport(deps);
    this.egress = {
      ...(deps.env ? { env: deps.env } : {}),
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
      ...(deps.timeoutSignalFactory ? { timeoutSignalFactory: deps.timeoutSignalFactory } : {}),
    };
    this.pinned = createPinnedEgress(
      {
        identifier: 'kick',
        allowedUrls: [KICK_CHAT_URL, KICK_OAUTH_SPEC.tokenUrl],
        authResponseMaxBytes: KICK_OAUTH_SPEC.authResponseMaxBytes,
        publishResponseMaxBytes: KICK_PUBLISH_RESPONSE_MAX_BYTES,
      },
      this.egress,
    );
  }

  /** Whitelist payload teks; menolak media & caption di luar batas tanpa egress. */
  private parsePayload(post: { content: string; image?: string | null; settings?: string | null }): string {
    if (post.image !== undefined && post.image !== null && post.image !== '') {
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
      }
    }
    const caption = (post.content ?? '').trim();
    if (!caption || caption.length > KICK_MAX_MESSAGE_CHARS) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return caption;
  }

  private buildBody(caption: string, userId: string): string {
    return JSON.stringify({
      type: 'user',
      content: caption,
      broadcaster_user_id: Number(userId),
    });
  }

  private async publishOnce(
    accessToken: string,
    userId: string,
    channel: string,
    body: string,
  ): Promise<PublishResult> {
    const data = await this.pinned.jsonFetch<{ data?: { message_id?: unknown }; message_id?: unknown }>(
      KICK_CHAT_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body,
        timeoutMs: webhookTimeoutMs(this.egress.env ?? process.env),
        maxBytes: KICK_PUBLISH_RESPONSE_MAX_BYTES,
        followRedirects: false,
      },
    );
    const messageId = assertKickMessageId(data?.data?.message_id ?? data?.message_id);
    return {
      releaseURL: `https://kick.com/${channel}`,
      externalId: messageId,
    };
  }

  async publish(post: Parameters<PostPublisher['publish']>[0], integration: Parameters<PostPublisher['publish']>[1]): Promise<PublishResult> {
    if (integration.providerIdentifier !== 'kick') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const orgId = post.organizationId;
    const caption = this.parsePayload(post);

    return this.support.withLock(`${orgId}:${integration.id}`, async () => {
      const row = this.support.loadIntegration(orgId, integration.id);
      if (
        !row ||
        row.providerIdentifier !== 'kick' ||
        row.disabled ||
        row.refreshNeeded
      ) {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
      let userId: string;
      try {
        userId = assertKickUserId(row.internalId);
      } catch {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
      let channel: string;
      try {
        channel = assertKickChannel(row.profile || userId);
      } catch {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
      let token: string;
      try {
        token = await this.support.decrypt(row.token);
      } catch {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
      const body = this.buildBody(caption, userId);

      try {
        return await this.publishOnce(token, userId, channel, body);
      } catch (err) {
        const status = err instanceof Error && 'status' in err ? (err as { status: number }).status : 0;
        if (status !== 401) throw new PublisherUnavailableError(UNAVAILABLE);
        // Refresh tepat satu kali + CAS ciphertext + persist-sebelum-retry (P1-4).
        const refreshed = await this.support.refreshAfter401(orgId, row, KICK_OAUTH_SPEC, this.egress);
        const refreshedUserId = assertKickUserId(refreshed.integration.internalId);
        const refreshedChannel = assertKickChannel(refreshed.integration.profile || refreshedUserId);
        try {
          return await this.publishOnce(
            refreshed.accessToken,
            refreshedUserId,
            refreshedChannel,
            this.buildBody(caption, refreshedUserId),
          );
        } catch {
          throw new PublisherUnavailableError(UNAVAILABLE);
        }
      }
    });
  }
}
