import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrations } from '@penglaris/db';
import { decryptSecret } from '../lib/encryption';
import { createG2InstanceEgress, type G2EgressDeps } from '../lib/g2-egress';
import { normalizeG2InstanceHost } from '../lib/g2-instance-host';
import {
  G2_MISSKEY_MAX_LENGTH,
  G2_MISSKEY_NOTE_ID_PATTERN,
  G2_MISSKEY_PATHS,
  G2_MISSKEY_PUBLISH_RESPONSE_MAX_BYTES,
  G2_MISSKEY_TOKEN_MAX_CHARS,
  isG2MisskeyIdentifier,
} from '../lib/g2-misskey';
import {
  PublisherUnavailableError,
  type PostPublisher,
  type PublishResult,
} from './post-publisher';

const UNAVAILABLE = 'Channel instance tidak tersedia untuk publikasi ini.';
const MEDIA_KEYS = ['media', 'images', 'video', 'videos', 'files', 'attachments', 'fileIds'];
const HOST_KEYS = [
  'instance', 'instanceUrl', 'instance_url', 'url', 'host', 'domain',
  'externalUrl', 'baseUrl', 'origin', 'endpoint', 'website',
];

/**
 * Publisher keluarga Misskey-API G2b (A2/A3/A8/A10/A11/A12/A13):
 * - token Misskey di field `i` body JSON (`misskey-base.ts:303-315`), BUKAN
 *   Bearer; tidak pernah di URL, log, atau pesan error;
 * - kredensial dinamis satu-satunya sumber: `_credentials` runner diabaikan,
 *   host/token dibaca ulang dari baris integrasi scoped `post.organizationId`,
 *   blob `{instanceUrl}` v2: divalidasi ulang G2-H;
 * - `POST {origin}/api/notes/create` body whitelist `{i, text, visibility:'public'}`,
 *   no-follow 3xx, timeout/maxBytes eksplisit;
 * - `createdNote.id` tervalidasi `/^[A-Za-z0-9_-]{1,64}$/` → `releaseURL`
 *   dibangun dari origin TERSIMPAN + id, URL respons tidak dipakai;
 * - tanpa refresh/mutex CAS (`misskey-base.ts:118-129`); 401 → ERROR satu egress.
 */
export class MisskeyFamilyPublisher implements PostPublisher {
  private readonly db: LocalDbClient;
  private readonly encryptionKey?: string;
  private readonly pinned: ReturnType<typeof createG2InstanceEgress>;

  constructor(deps: G2EgressDeps & { db: LocalDbClient; encryptionKey?: string }) {
    this.db = deps.db;
    this.encryptionKey = deps.encryptionKey;
    this.pinned = createG2InstanceEgress(
      'g2-misskey',
      [G2_MISSKEY_PATHS.notesCreate],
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

  private async resolveStored(row: typeof integrations.$inferSelect): Promise<{
    hostname: string;
    accessToken: string;
  }> {
    if (!row.customInstanceDetails || !row.token) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let hostname: string;
    let accessToken: string;
    try {
      const parsed = JSON.parse(await decryptSecret(row.customInstanceDetails, this.encryptionKey));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('invalid blob');
      }
      const keys = Object.keys(parsed);
      if (keys.length !== 1 || keys[0] !== 'instanceUrl') throw new Error('invalid blob keys');
      hostname = normalizeG2InstanceHost((parsed as Record<string, unknown>).instanceUrl);
      accessToken = await decryptSecret(row.token, this.encryptionKey);
      if (!accessToken || accessToken.length > G2_MISSKEY_TOKEN_MAX_CHARS) {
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
    if (!isG2MisskeyIdentifier(integration.providerIdentifier)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const text = this.parsePayload(post, G2_MISSKEY_MAX_LENGTH[integration.providerIdentifier]);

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
    const { origin } = this.pinned.buildUrl(hostname, G2_MISSKEY_PATHS.notesCreate);

    let data: unknown;
    try {
      data = await this.pinned.jsonFetch<unknown>(hostname, G2_MISSKEY_PATHS.notesCreate, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ i: accessToken, text, visibility: 'public' }),
        maxBytes: G2_MISSKEY_PUBLISH_RESPONSE_MAX_BYTES,
      });
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const createdNote = data && typeof data === 'object'
      ? (data as Record<string, unknown>).createdNote
      : undefined;
    const rawId = createdNote && typeof createdNote === 'object'
      ? (createdNote as Record<string, unknown>).id
      : undefined;
    if (typeof rawId !== 'string' || !G2_MISSKEY_NOTE_ID_PATTERN.test(rawId)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { releaseURL: `${origin}/notes/${rawId}`, externalId: rawId };
  }
}
