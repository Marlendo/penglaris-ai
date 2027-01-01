import { useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '../ui/button';
import type { SocialCommentCard } from '../../api/social-comments';

function CommentAvatar({ comment }: { comment: SocialCommentCard }) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(comment.avatarSrc) && !failed;
  return (
    <div
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line-soft bg-soft text-xs font-bold text-ink-muted"
    >
      {showImage && comment.avatarSrc ? (
        <img
          src={comment.avatarSrc}
          alt=""
          onError={() => setFailed(true)}
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : (
        comment.avatarInitials
      )}
    </div>
  );
}

/** Kartu komentar sosial read-only, dipakai inbox `/replies` & panel detail postingan. */
export function SocialCommentCardView({
  comment,
  showPostContext = true,
}: {
  comment: SocialCommentCard;
  showPostContext?: boolean;
}) {
  return (
    <li className="flex flex-wrap items-start gap-4 rounded-xl border border-line-soft bg-panel p-5 shadow-panel">
      <CommentAvatar comment={comment} />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-ink">{comment.authorName}</span>
          {comment.unread && <Badge>Belum dibaca</Badge>}
          <Badge tone={comment.statusLabel === 'Sudah ditangani' ? 'positive' : 'brand'}>
            {comment.statusLabel}
          </Badge>
          {comment.priorityLabel && <Badge>Prioritas {comment.priorityLabel}</Badge>}
          {comment.sentimentLabel && <Badge>{comment.sentimentLabel}</Badge>}
          <span className="text-xs text-ink-muted">{comment.dateLabel}</span>
        </div>
        <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink">
          {comment.content}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
          <span>Channel: {comment.channelLabel}</span>
          {comment.likeCount > 0 && <span>{comment.likeCount.toLocaleString('id-ID')} suka</span>}
        </div>
        {showPostContext && (
          <div className="space-y-1 rounded-lg border border-line-soft bg-soft px-3 py-2">
            <p className="text-xs font-semibold text-ink">Konteks postingan</p>
            {comment.postExcerpt && (
              <p className="line-clamp-2 whitespace-pre-wrap break-words text-xs leading-5 text-ink-muted">
                {comment.postExcerpt}
              </p>
            )}
            {comment.postHref && (
              <Link
                to={comment.postHref}
                className="inline-flex min-h-8 items-center text-xs font-semibold text-brand-ink hover:underline"
              >
                Buka postingan →
              </Link>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
