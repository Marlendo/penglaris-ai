import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { comments, postCommentReads, posts, userProfiles } from '@penglaris/db';
import { randomToken } from '../lib/crypto';

type CommentRow = typeof comments.$inferSelect;

const NOT_FOUND_POST = 'Postingan tidak ditemukan.';
const NOT_FOUND_COMMENT = 'Komentar tidak ditemukan.';

export class EngagementService {
  constructor(private readonly db: LocalDbClient) {}

  /** Post orang lain / terhapus → 404 (IDOR resource tunggal pola 4b). */
  private scopedPost(orgId: string, postId: string) {
    const row = this.db
      .select({ id: posts.id })
      .from(posts)
      .where(and(eq(posts.id, postId), eq(posts.organizationId, orgId), isNull(posts.deletedAt)))
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_POST);
    return row;
  }

  private scopedComment(orgId: string, postId: string, commentId: string): CommentRow {
    const row = this.db
      .select()
      .from(comments)
      .where(
        and(
          eq(comments.id, commentId),
          eq(comments.postId, postId),
          eq(comments.organizationId, orgId),
          isNull(comments.deletedAt),
        ),
      )
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_COMMENT);
    return row;
  }

  private shape(orgId: string, postId: string, row: CommentRow, userId: string) {
    const profile = this.db
      .select({ name: userProfiles.name, lastName: userProfiles.lastName, pictureId: userProfiles.pictureId })
      .from(userProfiles)
      .where(eq(userProfiles.userId, row.userId))
      .get();
    const read = this.db
      .select()
      .from(postCommentReads)
      .where(and(eq(postCommentReads.userId, userId), eq(postCommentReads.postId, postId)))
      .get();
    return {
      id: row.id,
      postId: row.postId,
      content: row.content,
      authorId: row.userId,
      authorName: [profile?.name, profile?.lastName].filter(Boolean).join(' ') || null,
      authorPictureId: profile?.pictureId ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      isMine: row.userId === userId,
      // Filter read sederhana dari relasi existing (post_comment_reads), bukan per-komentar.
      readByMe: read ? row.createdAt.getTime() <= read.lastReadAt.getTime() : false,
    };
  }

  /**
   * Inbox komentar internal lintas postingan (phase 4r).
   * Memakai ulang `shape` 4i untuk authorName (user_profiles) dan readByMe
   * (post_comment_reads per (userId, postId)) — tidak ada read-state baru.
   * Hanya post & komentar milik org yang tidak soft-deleted; urutan terbaru dulu,
   * total dihitung setelah filter unread sebelum slice pagination.
   */
  inbox(
    orgId: string,
    userId: string,
    opts: { page: number; limit: number; unread: boolean },
  ) {
    const rows = this.db
      .select({
        comment: comments,
        postTitle: posts.title,
      })
      .from(comments)
      .innerJoin(posts, eq(comments.postId, posts.id))
      .where(
        and(
          eq(comments.organizationId, orgId),
          isNull(comments.deletedAt),
          eq(posts.organizationId, orgId),
          isNull(posts.deletedAt),
        ),
      )
      .orderBy(desc(comments.createdAt), desc(comments.id))
      .all();

    const authorIds = [...new Set(rows.map((r) => r.comment.userId))];
    const profiles = authorIds.length
      ? this.db
          .select({ userId: userProfiles.userId, name: userProfiles.name, lastName: userProfiles.lastName })
          .from(userProfiles)
          .where(inArray(userProfiles.userId, authorIds))
          .all()
      : [];
    const profileByUser = new Map(profiles.map((p) => [p.userId, p]));

    const reads = this.db
      .select({ postId: postCommentReads.postId, lastReadAt: postCommentReads.lastReadAt })
      .from(postCommentReads)
      .where(eq(postCommentReads.userId, userId))
      .all();
    const readByPost = new Map(reads.map((r) => [r.postId, r.lastReadAt]));

    const shaped = rows.map(({ comment: row, postTitle }) => {
      const profile = profileByUser.get(row.userId);
      const read = readByPost.get(row.postId);
      return {
        id: row.id,
        postId: row.postId,
        postTitle: postTitle ?? null,
        content: row.content,
        authorName: [profile?.name, profile?.lastName].filter(Boolean).join(' ') || null,
        isMine: row.userId === userId,
        // Persis pola 4i `shape`: createdAt <= lastReadAt per (userId, postId).
        readByMe: read ? row.createdAt.getTime() <= read.getTime() : false,
        createdAt: row.createdAt.toISOString(),
      };
    });

    const filtered = opts.unread ? shaped.filter((item) => !item.readByMe) : shaped;
    const offset = opts.page * opts.limit;
    return { comments: filtered.slice(offset, offset + opts.limit), total: filtered.length };
  }

  list(orgId: string, postId: string, userId: string, unreadOnly = false) {
    this.scopedPost(orgId, postId);
    const rows = this.db
      .select()
      .from(comments)
      .where(
        and(eq(comments.postId, postId), eq(comments.organizationId, orgId), isNull(comments.deletedAt)),
      )
      .orderBy(asc(comments.createdAt))
      .all();
    return rows.map((row) => this.shape(orgId, postId, row, userId)).filter((c) => !unreadOnly || !c.readByMe);
  }

  create(orgId: string, postId: string, userId: string, content: string) {
    this.scopedPost(orgId, postId);
    const clean = content.trim();
    if (!clean) throw new AppError(400, 'VALIDATION_ERROR', 'Isi komentar tidak boleh kosong.');
    const row = this.db
      .insert(comments)
      .values({
        id: randomToken(16),
        organizationId: orgId,
        postId,
        userId,
        content: clean,
      })
      .returning()
      .get();
    return this.shape(orgId, postId, row, userId);
  }

  /** Legacy tidak punya edit komentar internal; hanya hapus lunak oleh author/superadmin. */
  remove(orgId: string, postId: string, commentId: string, userId: string, isSuperAdmin: boolean) {
    this.scopedPost(orgId, postId);
    const row = this.scopedComment(orgId, postId, commentId);
    if (row.userId !== userId && !isSuperAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'Anda hanya dapat menghapus komentar Anda sendiri.');
    }
    this.db
      .update(comments)
      .set({ deletedAt: new Date() })
      .where(and(eq(comments.id, commentId), eq(comments.organizationId, orgId)))
      .run();
    return { success: true };
  }

  unreadCount(orgId: string, postId: string, userId: string): number {
    return this.list(orgId, postId, userId, true).length;
  }

  /** Catatan: read-state existing dipakai inbox social-comments; tidak di-post di phase ini. */
  lastReadAt(orgId: string, postId: string, userId: string): string | null {
    this.scopedPost(orgId, postId);
    const row = this.db
      .select({ lastReadAt: postCommentReads.lastReadAt })
      .from(postCommentReads)
      .where(and(eq(postCommentReads.userId, userId), eq(postCommentReads.postId, postId)))
      .get();
    return row?.lastReadAt.toISOString() ?? null;
  }
}
