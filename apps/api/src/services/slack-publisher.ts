import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrations } from '@penglaris/db';
import { decryptSecret } from '../lib/encryption';
import {
  SLACK_CHANNEL_PATTERN,
  SLACK_CONVERSATIONS_JOIN_URL,
  SLACK_MAX_MESSAGE_CHARS,
  SLACK_PERMALINK_URL_PATTERN,
  SLACK_POST_MESSAGE_URL,
  SLACK_PUBLISH_RESPONSE_MAX_BYTES,
  SLACK_TEAM_ID_PATTERN,
  SLACK_TS_PATTERN,
  assertSlackPermalinkUrl,
  assertSlackTeamId,
  buildSlackPermalinkUrl,
} from '../lib/oauth2-providers';
import { createPinnedEgress, type PinnedEgress, type ProviderEgressDeps } from '../lib/oauth2-egress';
import { webhookTimeoutMs } from '../lib/safe-fetch';
import {
  PublisherUnavailableError,
  type PostPublisher,
  type PublishResult,
} from './post-publisher';

const UNAVAILABLE = 'Channel Slack tidak tersedia untuk publikasi ini.';

interface SlackPayload {
  channel: string;
  text: string;
}

/**
 * Pilot G1b satu-langkah — Slack OAuth2 host-tetap, teks-saja
 * (paritas `libraries/providers/slack/src/v1/social.adapter.ts:227-300`).
 * - `isBetweenSteps=false` (:22): TANPA state machine pemilihan aset; kanal
 *   tujuan dibaca dari `settings.channel` post tervalidasi pola ID Slack
 *   (`SlackDto`, kernel `slack.dto.ts`), bukan URL/host dari user.
 * - Connect memakai factory generik 4al (`/integrations/social/slack/*
 *   {authorize,callback}`) + state bind + BYO per-org tanpa env fallback.
 * - Publish 3 egress literal: `conversations.join` → `chat.postMessage` →
 *   `chat.getPermalink`; `externalId` = `ts` dari respons postMessage dan
 *   `releaseURL` = `permalink` dari respons getPermalink (BUKAN template).
 * - Semua respons dicek `ok === true` (fail-closed terhadap HTTP 200 error
 *   khas Slack API); 3xx no-follow; token Bearer hanya di header, tidak
 *   pernah di log/error/URL.
 * - Token Slack tidak punya refresh (`:132-142,:197`): mutex/CAS refresh
 *   `OAuth2PublisherSupport` TIDAK dipakai; 401 → satu kali egress → ERROR jujur.
 * - Media & kunci settings asing ditolak ERROR 0 egress.
 */
export class SlackPublisher implements PostPublisher {
  private readonly db: LocalDbClient;
  private readonly encryptionKey?: string;
  private readonly egress: ProviderEgressDeps;
  private readonly pinned: PinnedEgress;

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
        identifier: 'slack',
        allowedUrls: [SLACK_CONVERSATIONS_JOIN_URL, SLACK_POST_MESSAGE_URL],
        allowedPatterns: [SLACK_PERMALINK_URL_PATTERN],
        authResponseMaxBytes: 64 * 1024,
        publishResponseMaxBytes: SLACK_PUBLISH_RESPONSE_MAX_BYTES,
      },
      this.egress,
    );
  }

  /** Whitelist ketat: hanya `settings.channel` (discriminator `__type` diizinkan) + `post.content`. */
  private parsePayload(post: {
    content: string;
    image?: string | null;
    settings?: string | null;
  }): SlackPayload {
    if (post.image !== undefined && post.image !== null && post.image !== '') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let channel: unknown;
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
      for (const key of Object.keys(settings)) {
        if (key !== 'channel' && key !== '__type') throw new PublisherUnavailableError(UNAVAILABLE);
      }
      channel = settings.channel;
    }
    if (typeof channel !== 'string' || !SLACK_CHANNEL_PATTERN.test(channel)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const text = (post.content ?? '').trim();
    if (!text || text.length > SLACK_MAX_MESSAGE_CHARS) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { channel, text };
  }

  private async publishOnce(
    accessToken: string,
    payload: SlackPayload,
    username?: string,
  ): Promise<PublishResult> {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    };
    const opts = {
      method: 'POST',
      headers,
      timeoutMs: webhookTimeoutMs(this.egress.env ?? process.env),
      maxBytes: SLACK_PUBLISH_RESPONSE_MAX_BYTES,
      followRedirects: false,
    };

    // 1) conversations.join (`already_in_channel` bukan kegagalan).
    const joined = await this.pinned.jsonFetch<{ ok?: unknown; error?: unknown }>(
      SLACK_CONVERSATIONS_JOIN_URL,
      { ...opts, body: JSON.stringify({ channel: payload.channel }) },
    );
    if (joined?.ok !== true && joined?.error !== 'already_in_channel') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }

    // 2) chat.postMessage — teks mrkdwn saja, tanpa media/cosmetic icon_url.
    const posted = await this.pinned.jsonFetch<{
      ok?: unknown;
      ts?: unknown;
      channel?: unknown;
    }>(SLACK_POST_MESSAGE_URL, {
      ...opts,
      body: JSON.stringify({
        channel: payload.channel,
        ...(username ? { username } : {}),
        blocks: [{ type: 'section', text: { type: 'mrkdwn', text: payload.text } }],
      }),
    });
    if (posted?.ok !== true) throw new PublisherUnavailableError(UNAVAILABLE);
    if (typeof posted.ts !== 'string' || !SLACK_TS_PATTERN.test(posted.ts)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (typeof posted.channel !== 'string' || !SLACK_CHANNEL_PATTERN.test(posted.channel)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const ts = posted.ts;
    const responseChannel = posted.channel;

    // 3) chat.getPermalink — URL dari DATA RESPONS, bukan template root.
    const url = buildSlackPermalinkUrl(responseChannel, ts);
    const permalinkResponse = await this.pinned.jsonFetch<{ ok?: unknown; permalink?: unknown }>(
      url,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeoutMs: webhookTimeoutMs(this.egress.env ?? process.env),
        maxBytes: SLACK_PUBLISH_RESPONSE_MAX_BYTES,
        followRedirects: false,
      },
    );
    if (permalinkResponse?.ok !== true) throw new PublisherUnavailableError(UNAVAILABLE);
    const releaseURL = assertSlackPermalinkUrl(permalinkResponse.permalink);
    if (
      !releaseURL.includes(responseChannel) ||
      !releaseURL.includes(ts.replace('.', ''))
    ) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { releaseURL, externalId: ts };
  }

  async publish(post: Parameters<PostPublisher['publish']>[0], integration: Parameters<PostPublisher['publish']>[1]): Promise<PublishResult> {
    if (integration.providerIdentifier !== 'slack') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const orgId = post.organizationId;
    const payload = this.parsePayload(post);

    const row = this.db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, integration.id),
          eq(integrations.organizationId, orgId),
          eq(integrations.providerIdentifier, 'slack'),
          isNull(integrations.deletedAt),
        ),
      )
      .get();
    if (!row || row.disabled || row.refreshNeeded || !SLACK_TEAM_ID_PATTERN.test(row.internalId)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let accessToken: string;
    try {
      accessToken = await decryptSecret(row.token, this.encryptionKey);
      assertSlackTeamId(row.internalId);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!accessToken) throw new PublisherUnavailableError(UNAVAILABLE);
    const username = typeof row.name === 'string' && row.name.trim()
      ? row.name.trim().slice(0, 128)
      : undefined;
    try {
      return await this.publishOnce(accessToken, payload, username);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
  }
}
