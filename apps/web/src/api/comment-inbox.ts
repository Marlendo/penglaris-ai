import { apiRequest, ApiError } from './client';
import { commentDateLabel, toCommentDisplay } from './engagement';

/**
 * Kontrak BE 4r aktual (apps/api/src/routes/engagement.ts + services/engagement-service.ts:inbox):
 * - GET /comments?page=0&limit=20&unread=true|false (auth + X-Org-Id, RBAC comments:read, tanpa billing)
 *   → { comments: [{ id, postId, postTitle, content, authorName, isMine, readByMe, createdAt }], total }
 * - Urutan createdAt DESC; `postTitle` & `authorName` bisa null (profil author absen).
 * - TIDAK ada endpoint mark-read per komentar (read-state BE per-post).
 *
 * Ini inbox komentar INTERNAL lintas postingan, BUKAN inbox social comments legacy.
 */

export const COMMENT_INBOX_LIMIT = 20;

/** Bentuk baris BE 4r sebelum normalisasi: field nullable ditipe eksplisit. */
export interface CommentInboxRaw {
  id: string;
  postId: string;
  postTitle: string | null;
  content: string;
  authorName: string | null;
  isMine: boolean;
  readByMe: boolean;
  createdAt: string;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function excerpt(raw: unknown, max = 120): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export interface CommentInboxItem {
  /** Hanya kunci React & href internal `/posts/post/:id`; tidak dirender sebagai teks. */
  id: string;
  postId: string;
  content: string;
  authorName: string;
  postTitleLabel: string;
  postHref: string | null;
  dateLabel: string;
  isMine: boolean;
  readByMe: boolean;
}

export interface CommentInboxDisplay {
  content: string;
  authorName: string;
  postTitleLabel: string;
  dateLabel: string;
  unread: boolean;
}

/** Normalizer toleran: field BE yang benar menang; membuang id/org/user mentah dari tampilan. */
export function normalizeCommentInboxItem(row: unknown): CommentInboxItem | null {
  const r = record(row);
  if (!r || typeof r.content !== 'string') return null;
  const postId = typeof r.postId === 'string' ? r.postId.trim() : '';
  const postObj = record(r.post);
  const title =
    typeof r.postTitle === 'string' && r.postTitle.trim()
      ? r.postTitle.trim()
      : excerpt(r.postContent ?? postObj?.content);
  const base = toCommentDisplay({
    id: typeof r.id === 'string' ? r.id : '',
    content: r.content,
    authorName: typeof r.authorName === 'string' ? r.authorName : null,
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : undefined,
    mine: r.isMine === true,
    readByMe: r.readByMe === true,
  });
  return {
    id: typeof r.id === 'string' ? r.id : base.content,
    postId,
    content: base.content,
    authorName: base.authorName,
    postTitleLabel: title || 'Postingan',
    postHref: postId ? `/posts/post/${encodeURIComponent(postId)}` : null,
    dateLabel: commentDateLabel(typeof r.createdAt === 'string' ? r.createdAt : undefined),
    isMine: r.isMine === true,
    readByMe: r.readByMe === true,
  };
}

export function toCommentInboxDisplay(item: CommentInboxItem): CommentInboxDisplay {
  return {
    content: item.content,
    authorName: item.authorName,
    postTitleLabel: item.postTitleLabel,
    dateLabel: item.dateLabel,
    unread: !item.readByMe,
  };
}

export interface CommentInboxPage {
  items: CommentInboxItem[];
  total: number;
}

export function normalizeCommentInboxPage(payload: unknown, offset: number): CommentInboxPage {
  const obj = record(payload) || {};
  const raw = Array.isArray(obj.comments)
    ? obj.comments
    : Array.isArray(payload)
      ? payload
      : [];
  const items = raw
    .map(normalizeCommentInboxItem)
    .filter((v): v is CommentInboxItem => v !== null);
  const total =
    typeof obj.total === 'number' && Number.isFinite(obj.total) && obj.total >= 0
      ? obj.total
      : items.length + offset;
  return { items, total };
}

export function mapCommentInboxError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 403) {
    return 'Anda tidak memiliki izin untuk melihat komentar organisasi ini.';
  }
  return err instanceof ApiError ? err.message : fallback;
}

export const commentInboxApi = {
  list: (page: number, unreadOnly: boolean) => {
    const offset = page * COMMENT_INBOX_LIMIT;
    const params = new URLSearchParams({
      page: String(page),
      limit: String(COMMENT_INBOX_LIMIT),
      unread: unreadOnly ? 'true' : 'false',
    });
    return apiRequest<unknown>(`/comments?${params}`).then((p) =>
      normalizeCommentInboxPage(p, offset),
    );
  },
};
