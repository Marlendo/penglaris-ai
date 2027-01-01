import { ApiError, apiRequest } from './client';
import { prettifyProviderIdentifier } from './integrations';

/** Copy jujur: data tersimpan, tanpa klaim live/sync/balasan. */
export const SOCIAL_COMMENTS_HONEST_COPY =
  'Komentar ditampilkan dari data tersimpan. Sinkronisasi dari channel dan balasan belum tersedia.';

export const SOCIAL_STATUS_LABELS: Record<string, string> = {
  needs_reply: 'Perlu dibalas',
  handled: 'Sudah ditangani',
  ignored: 'Diabaikan',
};
export const SOCIAL_SENTIMENT_LABELS: Record<string, string> = {
  positive: 'Positif',
  neutral: 'Netral',
  negative: 'Negatif',
};
export const SOCIAL_PRIORITY_LABELS: Record<string, string> = {
  high: 'Tinggi',
  medium: 'Sedang',
  low: 'Rendah',
};

const STATUS_VALUES = Object.keys(SOCIAL_STATUS_LABELS);
const SENTIMENT_VALUES = Object.keys(SOCIAL_SENTIMENT_LABELS);
const PRIORITY_VALUES = Object.keys(SOCIAL_PRIORITY_LABELS);
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const CURSOR_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export const INBOX_LIMIT = 20;

export type SocialStatus = '' | 'needs_reply' | 'handled' | 'ignored';
export type SocialSentiment = '' | 'positive' | 'neutral' | 'negative';
export type SocialPriority = '' | 'high' | 'medium' | 'low';

export interface InboxFilterValues {
  status: SocialStatus;
  unreadOnly: boolean;
  integrationId: string;
  campaignId: string;
  sentiment: SocialSentiment;
  priority: SocialPriority;
  sortBy: '' | 'priority';
  cursor: string | null;
}

export const EMPTY_INBOX_FILTERS: InboxFilterValues = {
  status: '', unreadOnly: false, integrationId: '', campaignId: '',
  sentiment: '', priority: '', sortBy: '', cursor: null,
};

/** Hanya field whitelist BE `shape`; `raw`, token, dan id internal tidak disimpan. */
export interface SocialCommentCard {
  id: string;
  content: string;
  authorName: string;
  avatarInitials: string;
  avatarSrc: string | null;
  dateLabel: string;
  statusLabel: string;
  unread: boolean;
  likeCount: number;
  channelLabel: string;
  postHref: string | null;
  postExcerpt: string | null;
  sentimentLabel: string | null;
  priorityLabel: string | null;
}

export interface InboxPage {
  comments: SocialCommentCard[];
  nextCursor: string | null;
}

export interface PostSocialCommentsPage extends InboxPage {
  unreadCount: number;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function dateLabel(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Tanggal tidak tersedia'
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function excerpt(value: unknown, max = 120): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return words.map((w) => w.charAt(0).toUpperCase()).join('') || '?';
}

/** Whitelist gratis BE: `status`, `unreadOnly`, `integrationId`, `campaignId`, `cursor`, `sentiment`, `priority`, `sortBy`, `limit`. */
export function buildInboxParams(filters: InboxFilterValues): string {
  const params = new URLSearchParams();
  params.set('limit', String(INBOX_LIMIT));
  if (STATUS_VALUES.includes(filters.status)) params.set('status', filters.status);
  if (filters.unreadOnly) params.set('unreadOnly', 'true');
  if (ID_RE.test(filters.integrationId)) params.set('integrationId', filters.integrationId);
  if (ID_RE.test(filters.campaignId)) params.set('campaignId', filters.campaignId);
  if (SENTIMENT_VALUES.includes(filters.sentiment)) params.set('sentiment', filters.sentiment);
  if (PRIORITY_VALUES.includes(filters.priority)) params.set('priority', filters.priority);
  if (filters.sortBy === 'priority') params.set('sortBy', 'priority');
  if (filters.cursor && CURSOR_RE.test(filters.cursor)) params.set('cursor', filters.cursor);
  return params.toString();
}

export function buildPostCommentsPath(postId: string, cursor: string | null): string {
  const path = `/posts/${encodeURIComponent(postId)}/social-comments`;
  return cursor && CURSOR_RE.test(cursor) ? `${path}?${new URLSearchParams({ cursor })}` : path;
}

/** Unread mengikuti semantics BE: `isOwn === false && status !== 'handled'`. */
export function normalizeSocialComment(raw: unknown): SocialCommentCard | null {
  const r = record(raw);
  if (!r || typeof r.id !== 'string' || typeof r.content !== 'string') return null;
  const authorName =
    (typeof r.authorName === 'string' && r.authorName.trim()) ||
    (typeof r.authorUsername === 'string' && r.authorUsername.trim()) ||
    'Pengguna channel';
  const picture = typeof r.authorPicture === 'string' && /^https?:\/\//i.test(r.authorPicture)
    ? r.authorPicture
    : null;
  const status = typeof r.status === 'string' ? r.status : '';
  const post = record(r.post);
  const integration = record(post?.integration);
  const integrationName =
    typeof integration?.name === 'string' && integration.name.trim()
      ? integration.name.trim()
      : typeof integration?.providerIdentifier === 'string' && integration.providerIdentifier.trim()
        ? prettifyProviderIdentifier(integration.providerIdentifier)
        : 'Channel';
  const postId = typeof post?.id === 'string' && ID_RE.test(post.id) ? post.id : null;
  const sentiment = typeof r.sentiment === 'string' ? r.sentiment : '';
  const priority = typeof r.priority === 'string' ? r.priority : '';
  return {
    id: r.id,
    content: r.content,
    authorName,
    avatarInitials: initials(authorName),
    avatarSrc: picture,
    dateLabel: dateLabel(r.platformCreatedAt),
    statusLabel: SOCIAL_STATUS_LABELS[status] || 'Status tidak diketahui',
    unread: r.isOwn !== true && status !== 'handled',
    likeCount: typeof r.likeCount === 'number' && Number.isFinite(r.likeCount) && r.likeCount > 0
      ? Math.floor(r.likeCount)
      : 0,
    channelLabel: integrationName,
    postHref: postId ? `/posts/post/${encodeURIComponent(postId)}` : null,
    postExcerpt: excerpt(post?.content),
    sentimentLabel: SOCIAL_SENTIMENT_LABELS[sentiment] || null,
    priorityLabel: SOCIAL_PRIORITY_LABELS[priority] || null,
  };
}

function parsePage(payload: unknown): InboxPage {
  const r = record(payload);
  const list = r && Array.isArray(r.comments) ? r.comments : [];
  const comments = list
    .map(normalizeSocialComment)
    .filter((c): c is SocialCommentCard => c !== null);
  const nextCursor = r && typeof r.nextCursor === 'string' && CURSOR_RE.test(r.nextCursor)
    ? r.nextCursor
    : null;
  return { comments, nextCursor };
}

function asCount(payload: unknown): number {
  const r = record(payload);
  return r && typeof r.unreadCount === 'number' && Number.isFinite(r.unreadCount) && r.unreadCount >= 0
    ? Math.floor(r.unreadCount)
    : 0;
}

export function mapSocialCommentsError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk melihat komentar channel.';
    if (err.status === 400) return 'Filter tidak dapat diproses. Coba ubah pilihan Anda.';
    if (err.status === 404) return 'Postingan tidak ditemukan atau bukan milik organisasi ini.';
  }
  return fallback;
}

export const socialCommentsApi = {
  getInbox: (filters: InboxFilterValues) =>
    apiRequest<unknown>(`/posts/inbox?${buildInboxParams(filters)}`).then(parsePage),
  getInboxUnreadCount: () =>
    apiRequest<unknown>('/posts/inbox/unread-count').then(asCount),
  getPostComments: (postId: string, cursor: string | null) =>
    apiRequest<unknown>(buildPostCommentsPath(postId, cursor)).then((payload) => ({
      ...parsePage(payload),
      unreadCount: asCount(payload),
    })),
  getPostUnreadCount: (postId: string) =>
    apiRequest<unknown>(`/posts/${encodeURIComponent(postId)}/social-comments/unread-count`)
      .then(asCount),
};
