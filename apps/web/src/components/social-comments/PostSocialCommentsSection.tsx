import { Badge } from '../ui/button';
import { Button } from '../ui/form/button';
import { EmptyState } from '../ui/empty-state';
import { PageSkeleton } from '../States';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import { SocialCommentCardView } from './SocialCommentCardView';
import {
  SOCIAL_COMMENTS_HONEST_COPY,
  type SocialCommentCard,
} from '../../api/social-comments';
import {
  usePostSocialCommentsQuery,
  usePostSocialUnreadCountQuery,
} from '../../hooks/use-social-comments-queries';
import type { QueryState } from '../../hooks/use-post-query';

export interface PostSocialCommentsViewProps {
  status: QueryState;
  error: string | null;
  onRetry: () => void;
  comments: readonly SocialCommentCard[];
  nextCursor: string | null;
  loadingMore: boolean;
  moreError: string | null;
  onLoadMore: () => void;
  unreadStatus: QueryState;
  unreadCount: number;
  unreadError: string | null;
  onUnreadRetry: () => void;
}

/** Section komentar sosial read-only pada detail postingan; 4 state terisolasi. */
export function PostSocialCommentsView({
  status, error, onRetry, comments, nextCursor, loadingMore, moreError, onLoadMore,
  unreadStatus, unreadCount, onUnreadRetry,
}: PostSocialCommentsViewProps) {
  return (
    <section aria-labelledby="komentar-sosial-postingan" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 id="komentar-sosial-postingan" className="text-2xl font-bold tracking-tight text-ink">
            Komentar channel
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-ink-muted">{SOCIAL_COMMENTS_HONEST_COPY}</p>
        </div>
        {unreadStatus === 'ready' && (
          <Badge tone="positive" aria-label="Komentar belum dibaca">{unreadCount}</Badge>
        )}
        {unreadStatus === 'error' && (
          <span className="text-xs text-ink-muted">
            Hitungan belum tersedia ·{' '}
            <button type="button" onClick={onUnreadRetry} className="font-semibold text-brand-ink hover:underline">
              Coba lagi
            </button>
          </span>
        )}
      </div>

      {status === 'loading' && <PageSkeleton />}
      {status === 'error' && <SettingsErrorBox message={error} onRetry={onRetry} />}
      {status === 'empty' && (
        <EmptyState
          title="Belum ada komentar channel"
          description="Komentar tersimpan untuk postingan ini akan tampil di sini."
        />
      )}
      {status === 'ready' && comments.length > 0 && (
        <>
          <ul className="space-y-4">
            {comments.map((comment) => (
              <SocialCommentCardView key={comment.id} comment={comment} showPostContext={false} />
            ))}
          </ul>
          {moreError && <SettingsErrorBox message={moreError} />}
          {nextCursor && (
            <div className="flex justify-center">
              <Button secondary disabled={loadingMore} loading={loadingMore} onClick={onLoadMore}>
                {loadingMore ? 'Memuat…' : 'Muat lebih banyak'}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function PostSocialCommentsSection({ postId }: { postId: string }) {
  const comments = usePostSocialCommentsQuery(postId);
  const unread = usePostSocialUnreadCountQuery(postId);
  return (
    <PostSocialCommentsView
      status={comments.status}
      error={comments.error}
      onRetry={comments.retry}
      comments={comments.comments}
      nextCursor={comments.nextCursor}
      loadingMore={comments.loadingMore}
      moreError={comments.moreError}
      onLoadMore={comments.loadMore}
      unreadStatus={unread.status}
      unreadCount={unread.count}
      unreadError={unread.error}
      onUnreadRetry={unread.retry}
    />
  );
}
