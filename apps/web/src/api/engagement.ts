import { apiRequest, ApiError } from './client';

/**
 * Kontrak aktual BE 4i (apps/api/src/routes/engagement.ts + engagement-service.ts):
 * - GET /posts/:id/comments?unread=true|false → { comments }
 *   item: { id, postId, content, authorId, authorName, authorPictureId, createdAt,
 *           updatedAt, isMine, readByMe }
 * - POST /posts/:id/comments strict { comment } (1..5000) → { comment } 201
 * - DELETE /posts/:id/comments/:commentId (author/superadmin, soft-delete)
 * Tidak ada edit komentar dan tidak ada POST mark-read per komentar.
 */
export const COMMENT_MAX_LENGTH = 5000;

export interface PostComment {
  id: string;
  content: string;
  authorName?: string | null;
  createdAt?: string;
  /** Internal untuk tombol hapus; tidak dirender. */
  mine: boolean;
  /** Internal untuk filter ?unread=true; tidak ada aksi mark-read per komentar. */
  readByMe: boolean;
}

/** Bentuk aman untuk tampilan: tanpa id, authorId, authorPictureId, postId. */
export interface CommentDisplay {
  content: string;
  authorName: string;
  dateLabel: string;
}

export function commentDateLabel(value: string | undefined): string {
  if (!value) return 'Tanggal tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function normalizeComments(payload: unknown): PostComment[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const raw = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.comments)
      ? obj.comments
      : [];
  return raw
    .map((entry): PostComment | null => {
      if (!entry || typeof entry !== 'object') return null;
      const r = entry as Record<string, unknown>;
      if (typeof r.content !== 'string') return null;
      return {
        id: typeof r.id === 'string' ? r.id : '',
        content: r.content,
        ...(typeof r.authorName === 'string' && r.authorName ? { authorName: r.authorName } : {}),
        ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
        mine: r.isMine === true,
        readByMe: r.readByMe === true,
      };
    })
    .filter((c): c is PostComment => c !== null);
}

export function toCommentDisplay(comment: PostComment): CommentDisplay {
  return {
    content: comment.content,
    authorName: comment.authorName || 'Anggota tim',
    dateLabel: commentDateLabel(comment.createdAt),
  };
}

export function validateCommentContent(content: string): string | null {
  const clean = content.trim();
  if (!clean) return 'Isi komentar wajib diisi.';
  if (clean.length > COMMENT_MAX_LENGTH)
    return `Komentar maksimal ${COMMENT_MAX_LENGTH} karakter.`;
  return null;
}

const commentPath = (postId: string, suffix = '') =>
  `/posts/${encodeURIComponent(postId)}/comments${suffix}`;

export const postCommentsApi = {
  list: (postId: string, unreadOnly = false) =>
    apiRequest<unknown>(
      commentPath(postId, unreadOnly ? '?unread=true' : ''),
    ).then(normalizeComments),
  /** Body strict BE: { comment }, bukan { content }. */
  create: (postId: string, comment: string) =>
    apiRequest<unknown>(commentPath(postId), {
      method: 'POST',
      body: { comment: comment.trim() },
    }),
  remove: (postId: string, commentId: string) =>
    apiRequest<unknown>(commentPath(postId, `/${encodeURIComponent(commentId)}`), {
      method: 'DELETE',
    }),
};

export function mapEngagementError(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}
