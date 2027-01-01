import { and, asc, eq, isNull } from 'drizzle-orm';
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
