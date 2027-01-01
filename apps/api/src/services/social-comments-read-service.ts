import { and, desc, eq, gt, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import {
  integrations,
  postCommentReads,
  posts,
  socialComments,
  type LocalDbClient,
} from '@penglaris/db';

export const VALID_COMMENT_STATUSES = ['needs_reply', 'handled', 'ignored'] as const;
export type CommentStatus = (typeof VALID_COMMENT_STATUSES)[number];

export interface InboxFilters {
  status?: CommentStatus;
  assigneeId?: string;
  cursor?: string;
  unreadOnly?: boolean;
  campaignIds?: string[];
  integrationIds?: string[];
  limit?: number;
  sentiment?: 'positive' | 'neutral' | 'negative';
  priority?: 'high' | 'medium' | 'low';
  sortBy?: 'priority';
}

type JoinedRow = {
  comment: typeof socialComments.$inferSelect;
  postId: string;
  postContent: string | null;
  integrationName: string | null;
  providerIdentifier: string | null;
  integrationPicture: string | null;
};

/**
 * Whitelist `InboxComment` (comment.card.tsx:17-41) — data tampilan eksternal
 * apa adanya. Sengaja TIDAK mengembalikan `raw`, `postId`, `integrationId`,
 * `authorId`, `platformCommentId`, `parentPlatformCommentId`, timestamps internal,
 * atau `token`/`refreshToken` integrasi. `assigneeId` dipertahankan karena
 * memang kontrak UI lama.
 */
function shape(row: JoinedRow) {
  const c = row.comment;
  return {
    id: c.id,
    content: c.content,
    authorName: c.authorName,
    authorUsername: c.authorUsername,
    authorPicture: c.authorPicture,
    platformCreatedAt: c.platformCreatedAt.toISOString(),
    status: c.status,
    isOwn: Boolean(c.isOwn),
    likeCount: c.likeCount,
    likedByMe: c.likedByMe,
    assigneeId: c.assigneeId,
    sentiment: c.sentiment,
    priority: c.priority,
    sentimentConfidence: c.sentimentConfidence,
    post: {
      id: row.postId,
      content: row.postContent,
      integration: {
        name: row.integrationName ?? '',
        providerIdentifier: row.providerIdentifier ?? '',
        picture: row.integrationPicture,
      },
    },
  };
}

const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };

/**
 * Read DB lokal komentar sosial (phase 4ae). Port `SocialCommentsController`
 * (`social-comments.controller.ts:23-35,42-46,68-76,148-155`) dan
 * `social.comments.repository.ts:17-105,121-143,347-359`.
 *
 * Controller lama memasang `@RequirePermission` / `@CheckPolicies` HANYA pada
 * mutasi; keempat GET ini auth + org context saja. Tidak ada sync/fetch provider,
 * reply/like/assign/status-change, maupun outbound apa pun.
 */
export class SocialCommentsReadService {
  constructor(private readonly db: LocalDbClient) {}

  /** `GET /posts/inbox` — `organizationId`, `deletedAt: null`, cursor desc, limit 1..50. */
  getInbox(orgId: string, filters: InboxFilters) {
    const conditions = [
      eq(socialComments.organizationId, orgId),
      isNull(socialComments.deletedAt),
    ];
    if (filters.status) conditions.push(eq(socialComments.status, filters.status));
    if (filters.assigneeId) conditions.push(eq(socialComments.assigneeId, filters.assigneeId));
    if (filters.integrationIds?.length) {
      conditions.push(inArray(socialComments.integrationId, filters.integrationIds));
    }
    if (filters.campaignIds?.length) {
      conditions.push(inArray(posts.campaignId, filters.campaignIds));
    }
    if (filters.unreadOnly) {
      conditions.push(eq(socialComments.isOwn, false));
      conditions.push(ne(socialComments.status, 'handled'));
      if (filters.status) conditions.push(eq(socialComments.status, filters.status));
    }
    if (filters.sentiment) conditions.push(eq(socialComments.sentiment, filters.sentiment));
    if (filters.priority) conditions.push(eq(socialComments.priority, filters.priority));
    if (filters.cursor) {
      const ts = new Date(filters.cursor);
      if (Number.isNaN(ts.getTime())) throw new AppError(400, 'VALIDATION_ERROR', 'Cursor tidak valid.');
      conditions.push(lt(socialComments.platformCreatedAt, ts));
    }

    const pageSize = Math.min(Math.max(filters.limit ?? 50, 1), 50);
    const rows = this.db
      .select({
        comment: socialComments,
        postId: posts.id,
        postContent: posts.content,
        integrationName: integrations.name,
        providerIdentifier: integrations.providerIdentifier,
        integrationPicture: integrations.picture,
      })
      .from(socialComments)
      .innerJoin(posts, eq(socialComments.postId, posts.id))
      .innerJoin(integrations, eq(socialComments.integrationId, integrations.id))
      .where(and(...conditions))
      .orderBy(desc(socialComments.platformCreatedAt), desc(socialComments.id))
      .limit(pageSize + 1)
      .all() as JoinedRow[];

    const hasMore = rows.length > pageSize;
    const items = (hasMore ? rows.slice(0, pageSize) : rows).map(shape);
    if (filters.sortBy === 'priority' && filters.status !== 'handled') {
      items.sort((a, b) => {
        const rankA = a.priority != null ? PRIORITY_RANK[a.priority] ?? 3 : 3;
        const rankB = b.priority != null ? PRIORITY_RANK[b.priority] ?? 3 : 3;
        if (rankA !== rankB) return rankA - rankB;
        return b.platformCreatedAt.localeCompare(a.platformCreatedAt);
      });
    }
    const last = rows[pageSize - 1];
    return {
      comments: items,
      nextCursor: hasMore && last ? last.comment.platformCreatedAt.toISOString() : undefined,
    };
  }

  /** `GET /posts/inbox/unread-count` (repository :121-130). */
  getInboxUnreadCount(orgId: string) {
    const row = this.db
      .select({ count: sql<number>`count(*)` })
      .from(socialComments)
      .where(and(
        eq(socialComments.organizationId, orgId),
        isNull(socialComments.deletedAt),
        eq(socialComments.isOwn, false),
        ne(socialComments.status, 'handled'),
      ))
      .get();
    return { unreadCount: row?.count ?? 0 };
  }

  private assertPost(orgId: string, postId: string) {
    const post = this.db
      .select({ id: posts.id, releaseId: posts.releaseId })
      .from(posts)
      .where(and(eq(posts.id, postId), eq(posts.organizationId, orgId), isNull(posts.deletedAt)))
      .get();
    if (!post) throw new AppError(404, 'NOT_FOUND', 'Postingan tidak ditemukan.');
    return post;
  }

  private unreadCount(orgId: string, userId: string, postId: string, lastReadAt: Date | null): number {
    const row = this.db
      .select({ count: sql<number>`count(*)` })
      .from(socialComments)
      .where(and(
        eq(socialComments.organizationId, orgId),
        eq(socialComments.postId, postId),
        isNull(socialComments.deletedAt),
        eq(socialComments.isOwn, false),
        ...(lastReadAt ? [gt(socialComments.platformCreatedAt, lastReadAt)] : []),
      ))
      .get();
    return row?.count ?? 0;
  }

  /** `GET /posts/:id/social-comments` (service :273-289, repository :132-143,347-359). */
  getComments(orgId: string, userId: string, postId: string, cursor?: string) {
    const post = this.assertPost(orgId, postId);
    if (!post.releaseId || post.releaseId === 'missing') {
      return { comments: [], nextCursor: undefined, unreadCount: 0 };
    }
    const conditions = [
      eq(socialComments.organizationId, orgId),
      eq(socialComments.postId, postId),
      isNull(socialComments.deletedAt),
    ];
    if (cursor) {
      const ts = new Date(cursor);
      if (Number.isNaN(ts.getTime())) throw new AppError(400, 'VALIDATION_ERROR', 'Cursor tidak valid.');
      conditions.push(lt(socialComments.platformCreatedAt, ts));
    }
    const rows = this.db
      .select({
        comment: socialComments,
        postId: posts.id,
        postContent: posts.content,
        integrationName: integrations.name,
        providerIdentifier: integrations.providerIdentifier,
        integrationPicture: integrations.picture,
      })
      .from(socialComments)
      .innerJoin(posts, eq(socialComments.postId, posts.id))
      .innerJoin(integrations, eq(socialComments.integrationId, integrations.id))
      .where(and(...conditions))
      .orderBy(desc(socialComments.platformCreatedAt), desc(socialComments.id))
      .limit(51)
      .all() as JoinedRow[];

    const hasMore = rows.length > 50;
    const items = (hasMore ? rows.slice(0, 50) : rows).map(shape);
    const last = rows[49];
    const readState = this.db
      .select({ lastReadAt: postCommentReads.lastReadAt })
      .from(postCommentReads)
      .where(and(
        eq(postCommentReads.userId, userId),
        eq(postCommentReads.postId, postId),
      ))
      .get();
    return {
      comments: items,
      nextCursor: hasMore && last ? last.comment.platformCreatedAt.toISOString() : undefined,
      unreadCount: this.unreadCount(orgId, userId, postId, readState?.lastReadAt ?? null),
    };
  }

  /** `GET /posts/:id/social-comments/unread-count` (service :435-444). */
  getUnreadCount(orgId: string, userId: string, postId: string) {
    this.assertPost(orgId, postId);
    const readState = this.db
      .select({ lastReadAt: postCommentReads.lastReadAt })
      .from(postCommentReads)
      .where(and(
        eq(postCommentReads.userId, userId),
        eq(postCommentReads.postId, postId),
      ))
      .get();
    return { unreadCount: this.unreadCount(orgId, userId, postId, readState?.lastReadAt ?? null) };
  }
}
