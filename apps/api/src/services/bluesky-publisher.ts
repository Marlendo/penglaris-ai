import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrations } from '@penglaris/db';
import { decryptSecret } from '../lib/encryption';
import { createPinnedEgress, type PinnedEgress, type ProviderEgressDeps } from '../lib/oauth2-egress';
import {
  BLUESKY_AUTH_HEADER,
  BLUESKY_AUTH_RESPONSE_MAX_BYTES,
  BLUESKY_COLLECTION,
  BLUESKY_CREATE_RECORD_URL,
  BLUESKY_CREATE_SESSION_URL,
  BLUESKY_DID_PATTERN,
  BLUESKY_MAX_GRAPHEMES,
  BLUESKY_PUBLISH_RESPONSE_MAX_BYTES,
  buildBlueskyReleaseUrl,
  countBlueskyGraphemes,
} from '../lib/bluesky';
import { webhookTimeoutMs } from '../lib/safe-fetch';
import {
  PublisherUnavailableError,
  type PostPublisher,
  type PublishResult,
} from './post-publisher';

const UNAVAILABLE = 'Channel Bluesky tidak tersedia untuk publikasi ini.';
const MEDIA_KEYS = [
  'media', 'images', 'image', 'video', 'videos', 'files', 'attachments',
  'embed', 'embedCard', 'linkCard', 'card', 'facets', 'link', 'url', 'alt',
];

interface StoredCredentials {
  identifier: string;
  password: string;
}

/**
 * Pilot Bluesky teks-saja (G5, 4aw; legacy social.adapter.ts:303-325,348-426,477-510):
 * - Kredensial per-org: `integrations.token` v2: = ciphertext JSON
 *   `{identifier, password}` (handle/identifier + app password). Satu-satunya
 *   penyimpanan rahasia; TANPA env fallback (`channel-env-map.ts` tak memuat
 *   bluesky), tanpa plaintext di kolom lain.
 * - Siklus sesi mengikuti adapter AKTUAL: `refreshToken()` adalah stub kosong
 *   (:327-337) dan `getAgent()` (:396-426) melakukan `createSession` baru dengan
 *   identifier+password pada SETIAP publish (accessJwt & refreshJwt tidak
 *   dipersist). Karena itu tidak ada refreshJwt rotation/CAS; risiko app-password
 *   dipakai tiap publish dimitigasi v2:, host literal terpin, no-follow,
 *   timeout/maxBytes, header Bearer episodik, tanpa log/query secret.
 * - `createRecord` `app.bsky.feed.post` `{text, createdAt}` (tanpa embed/facet
 *   karangan); batas 300 grapheme (:280-282) sebelum transport.
 * - Bukti: `uri` at:// dari respons createRecord + `cid` hadir → releaseURL
 *   DIBANGUN dari did+rkey pada uri tersebut, bukan dari internalId/template.
 */
export class BlueskyPublisher implements PostPublisher {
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
        identifier: 'bluesky',
        allowedUrls: [BLUESKY_CREATE_SESSION_URL, BLUESKY_CREATE_RECORD_URL],
        authResponseMaxBytes: BLUESKY_AUTH_RESPONSE_MAX_BYTES,
        publishResponseMaxBytes: BLUESKY_PUBLISH_RESPONSE_MAX_BYTES,
      },
      this.egress,
    );
  }

  private gqlLike<T>(url: string, body: unknown, headers: Record<string, string>, maxBytes: number): Promise<T> {
    return this.pinned.jsonFetch<T>(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      timeoutMs: webhookTimeoutMs(this.egress.env ?? process.env),
      maxBytes,
      followRedirects: false,
    });
  }

  private parseStored(raw: string): StoredCredentials {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const keys = Object.keys(parsed);
    if (keys.length !== 2 || !keys.includes('identifier') || !keys.includes('password')) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const creds = parsed as Record<string, unknown>;
    if (
      typeof creds.identifier !== 'string' || !creds.identifier.trim() || creds.identifier.length > 256 ||
      typeof creds.password !== 'string' || !creds.password.trim() || creds.password.length > 1024
    ) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { identifier: creds.identifier, password: creds.password };
  }

  private parseText(post: { content: string; image?: string | null; settings?: string | null }): string {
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
    const text = (post.content ?? '').trim();
    if (!text || countBlueskyGraphemes(text) > BLUESKY_MAX_GRAPHEMES) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return text;
  }

  async publish(
    post: Parameters<PostPublisher['publish']>[0],
    integration: Parameters<PostPublisher['publish']>[1],
    _credentials: Parameters<PostPublisher['publish']>[2],
  ): Promise<PublishResult> {
    if (integration.providerIdentifier !== 'bluesky' || integration.inBetweenSteps || integration.disabled) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const text = this.parseText(post);

    const row = this.db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, integration.id),
          eq(integrations.organizationId, post.organizationId),
          eq(integrations.providerIdentifier, 'bluesky'),
          isNull(integrations.deletedAt),
        ),
      )
      .get();
    // Satu sumber kredensial: token v2:; customInstanceDetails tidak dipakai.
    if (!row || row.disabled || row.inBetweenSteps || row.refreshNeeded || row.customInstanceDetails) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let creds: StoredCredentials;
    try {
      creds = this.parseStored(await decryptSecret(row.token, this.encryptionKey));
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }

    let session: { accessJwt?: unknown; did?: unknown; error?: unknown; errors?: unknown };
    let record: { uri?: unknown; cid?: unknown; error?: unknown; errors?: unknown };
    let sessionDid = '';
    try {
      // createSession dengan app password tiap publish (paritas getAgent legacy :396-426).
      session = await this.gqlLike<typeof session>(
        BLUESKY_CREATE_SESSION_URL,
        { identifier: creds.identifier, password: creds.password },
        {},
        BLUESKY_AUTH_RESPONSE_MAX_BYTES,
      );
      const accessJwt = session?.accessJwt;
      const did = session?.did;
      if (
        typeof accessJwt !== 'string' || !accessJwt.trim() || accessJwt.length > 8192 ||
        typeof did !== 'string' || !BLUESKY_DID_PATTERN.test(did) ||
        session.error !== undefined || session.errors !== undefined
      ) {
        throw new Error('invalid session');
      }
      sessionDid = did;
      record = await this.gqlLike<typeof record>(
        BLUESKY_CREATE_RECORD_URL,
        {
          repo: did,
          collection: BLUESKY_COLLECTION,
          record: {
            $type: BLUESKY_COLLECTION,
            text,
            createdAt: new Date().toISOString(),
          },
        },
        { [BLUESKY_AUTH_HEADER]: `Bearer ${accessJwt}` },
        BLUESKY_PUBLISH_RESPONSE_MAX_BYTES,
      );
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (record?.error !== undefined || record?.errors !== undefined) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const cid = record?.cid;
    if (typeof cid !== 'string' || !cid.trim() || cid.length > 256) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    try {
      // did pada uri wajib sama dengan did sesi; releaseURL dari data respons.
      return buildBlueskyReleaseUrl(record?.uri, sessionDid);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
  }
}
