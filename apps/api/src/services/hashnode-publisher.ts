import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { integrations } from '@penglaris/db';
import { decryptSecret } from '../lib/encryption';
import { createPinnedEgress, type PinnedEgress, type ProviderEgressDeps } from '../lib/oauth2-egress';
import {
  HASHNODE_AUTH_HEADER,
  HASHNODE_AUTH_RESPONSE_MAX_BYTES,
  HASHNODE_BODY_MAX_CHARS,
  HASHNODE_GQL_URL,
  HASHNODE_ID_PATTERN,
  HASHNODE_PUBLICATIONS_QUERY,
  HASHNODE_PUBLISH_MUTATION,
  HASHNODE_PUBLISH_RESPONSE_MAX_BYTES,
  HASHNODE_TITLE_MAX_CHARS,
  HASHNODE_TITLE_MIN_CHARS,
  isHashnodeReleaseUrl,
} from '../lib/hashnode';
import { webhookTimeoutMs } from '../lib/safe-fetch';
import {
  PublisherUnavailableError,
  type PostPublisher,
  type PublishResult,
} from './post-publisher';

const UNAVAILABLE = 'Channel Hashnode tidak tersedia untuk publikasi ini.';

interface GraphQLResponse {
  data?: unknown;
  errors?: unknown;
}

/**
 * Channel G3 Hashnode GraphQL teks-saja (4av; legacy social.adapter.ts:349-420):
 * - token personal access per-org `integrations.token` v2: via jalur 4c,
 *   dikirim HANYA sebagai header `Authorization: <token>` (:404), tanpa env
 *   fallback (`channel-env-map.ts` tak memuat hashnode) & tanpa refresh (:56-66);
 * - `publicationId` TIDAK diambil dari settings post klien (:363): diambil
 *   server-side dari `me { publications(first:50) }` milik token (:307-347);
 *   hanya bila ada TEPAT SATU publikasi tervalidasi (0/>>1 → ERROR jujur);
 * - payload mutasi teks variables `{title, contentMarkdown, publicationId}`
 *   (title dari settings.title :362, content dari post.content :367);
 *   cover/media/tags/canonical/subtitle/settings asing → ERROR 0 egress;
 * - GraphQL `errors` pada HTTP 200 → ERROR generik tanpa body mentah;
 * - bukti: `post.id` tervalidasi + `post.url` https host hashnode yang
 *   memuat id itu dari respons (bukan template, bukan internalId).
 */
export class HashnodePublisher implements PostPublisher {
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
        identifier: 'hashnode',
        allowedUrls: [HASHNODE_GQL_URL],
        authResponseMaxBytes: HASHNODE_AUTH_RESPONSE_MAX_BYTES,
        publishResponseMaxBytes: HASHNODE_PUBLISH_RESPONSE_MAX_BYTES,
      },
      this.egress,
    );
  }

  private gql<T>(token: string, body: { query: string; variables?: unknown }, maxBytes: number): Promise<GraphQLResponse & T> {
    return this.pinned.jsonFetch<GraphQLResponse & T>(HASHNODE_GQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [HASHNODE_AUTH_HEADER]: token,
      },
      body: JSON.stringify(body),
      timeoutMs: webhookTimeoutMs(this.egress.env ?? process.env),
      maxBytes,
      followRedirects: false,
    });
  }

  private hasGraphQlErrors(json: GraphQLResponse): boolean {
    return (
      (Array.isArray(json?.errors) && json.errors.length > 0) ||
      (json?.errors !== undefined && json.errors !== null && !Array.isArray(json.errors))
    );
  }

  /** Bukti daftar server-side: tepat satu publikasi milik token yang valid. */
  private async resolveSinglePublicationId(token: string): Promise<string> {
    const json = await this.gql<{
      data?: { me?: { publications?: { edges?: unknown } } };
    }>(token, { query: HASHNODE_PUBLICATIONS_QUERY }, HASHNODE_AUTH_RESPONSE_MAX_BYTES);
    if (this.hasGraphQlErrors(json)) throw new PublisherUnavailableError(UNAVAILABLE);
    const edges = json.data?.me?.publications?.edges;
    if (!Array.isArray(edges)) throw new PublisherUnavailableError(UNAVAILABLE);
    const ids = new Set<string>();
    for (const edge of edges) {
      const node = edge && typeof edge === 'object' ? (edge as Record<string, unknown>).node : undefined;
      const rawId = node && typeof node === 'object' ? (node as Record<string, unknown>).id : undefined;
      // Fail-closed: satu pun node tak tervalidasi ⇒ seluruh daftar ditolak.
      if (typeof rawId !== 'string' || !HASHNODE_ID_PATTERN.test(rawId)) {
        throw new PublisherUnavailableError(UNAVAILABLE);
      }
      ids.add(rawId);
    }
    if (ids.size !== 1) throw new PublisherUnavailableError(UNAVAILABLE);
    return [...ids][0];
  }

  private parsePayload(post: {
    content: string;
    image?: string | null;
    settings?: string | null;
  }): { title: string; contentMarkdown: string } {
    if (post.image !== undefined && post.image !== null && post.image !== '') {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!post.settings) throw new PublisherUnavailableError(UNAVAILABLE); // title wajib eksplisit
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
      if (key !== 'title' && key !== '__type') throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const title = typeof settings.title === 'string' ? settings.title.trim() : '';
    if (title.length < HASHNODE_TITLE_MIN_CHARS || title.length > HASHNODE_TITLE_MAX_CHARS) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const contentMarkdown = (post.content ?? '').trim();
    if (!contentMarkdown || contentMarkdown.length > HASHNODE_BODY_MAX_CHARS) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    return { title, contentMarkdown };
  }

  async publish(
    post: Parameters<PostPublisher['publish']>[0],
    integration: Parameters<PostPublisher['publish']>[1],
    _credentials: Parameters<PostPublisher['publish']>[2],
  ): Promise<PublishResult> {
    if (integration.providerIdentifier !== 'hashnode' || integration.inBetweenSteps || integration.disabled) {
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
          eq(integrations.providerIdentifier, 'hashnode'),
          isNull(integrations.deletedAt),
        ),
      )
      .get();
    if (!row || row.disabled || row.inBetweenSteps || row.refreshNeeded) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    let accessToken: string;
    try {
      accessToken = await decryptSecret(row.token, this.encryptionKey);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (!accessToken) throw new PublisherUnavailableError(UNAVAILABLE);

    // publicationId bersumber dari daftar server milik token; 0/>1 → ERROR 0 mutasi.
    const publicationId = await this.resolveSinglePublicationId(accessToken);

    let json: GraphQLResponse & {
      data?: { publishPost?: { post?: { id?: unknown; url?: unknown } } };
    };
    try {
      json = await this.gql(
        accessToken,
        {
          query: HASHNODE_PUBLISH_MUTATION,
          variables: { input: { title: payload.title, contentMarkdown: payload.contentMarkdown, publicationId } },
        },
        HASHNODE_PUBLISH_RESPONSE_MAX_BYTES,
      );
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    if (this.hasGraphQlErrors(json)) throw new PublisherUnavailableError(UNAVAILABLE);
    const postResult = json.data?.publishPost?.post;
    const rawId = postResult?.id;
    if (typeof rawId !== 'string' || !HASHNODE_ID_PATTERN.test(rawId)) {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    const rawUrl = postResult?.url;
    if (!isHashnodeReleaseUrl(rawUrl)) throw new PublisherUnavailableError(UNAVAILABLE);
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new PublisherUnavailableError(UNAVAILABLE);
    }
    // Konsisten dengan id respons: URL tanpa id → ERROR (bukan template/root).
    if (!parsed.pathname.includes(rawId)) throw new PublisherUnavailableError(UNAVAILABLE);
    return { releaseURL: parsed.toString(), externalId: rawId };
  }
}
