import { useState } from 'react';
import { LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import {
  COMMENT_INBOX_LIMIT,
  mapCommentInboxError,
  toCommentInboxDisplay,
  type CommentInboxPage,
} from '../api/comment-inbox';
import type { ApiError } from '../api/client';
import type { QueryState } from '../hooks/use-post-query';
import { useCommentInboxQuery } from '../hooks/use-comment-inbox-query';

function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
    >
      <p>{message}</p>
      <Button secondary onClick={onRetry}>
        Coba lagi
      </Button>
    </div>
  );
}

export interface CommentInboxContentProps {
  status: QueryState;
  data: CommentInboxPage | null;
  error: ApiError | null;
  unreadOnly: boolean;
  onRetry: () => void;
}

/** Tampilan 4 state inbox komentar internal lintas postingan. */
export function CommentInboxContent({
  status,
  data,
  error,
  unreadOnly,
  onRetry,
}: CommentInboxContentProps) {
  return (
    <>
      {status === 'loading' && <PageSkeleton />}
      {status === 'error' && (
        <ErrorBox
          message={mapCommentInboxError(error, 'Daftar komentar belum dapat dimuat.')}
          onRetry={onRetry}
        />
      )}
      {status === 'empty' && (
        <EmptyState
          title={unreadOnly ? 'Tidak ada komentar belum dibaca' : 'Belum ada komentar'}
          description={
            unreadOnly
              ? 'Semua komentar pada postingan organisasi ini sudah terbaca.'
              : 'Komentar pada postingan organisasi akan muncul di sini.'
          }
          action={<LinkButton to="/posts">Lihat Postingan</LinkButton>}
        />
      )}
      {status === 'ready' && data && (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
          {data.items.map((item) => {
            const view = toCommentInboxDisplay(item);
            return (
              <li key={item.id} className="space-y-3 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-ink">{view.authorName}</span>
                  {view.unread && (
                    <span className="inline-flex items-center rounded-full border border-brand/25 bg-brand-tint px-2.5 py-0.5 text-xs font-semibold text-brand-ink">
                      Belum dibaca
                    </span>
                  )}
                  <span className="text-xs text-ink-muted">{view.dateLabel}</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink">
                  {view.content}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  <span>Pada: {view.postTitleLabel}</span>
                  {item.postHref && (
                    <LinkButton to={item.postHref} variant="secondary">
                      Buka postingan
                    </LinkButton>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function CommentsPage() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(0);
  const query = useCommentInboxQuery(page, unreadOnly);

  const total = query.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / COMMENT_INBOX_LIMIT));
  const offset = page * COMMENT_INBOX_LIMIT;
  const hasPrevious = page > 0;
  const hasNext = offset + COMMENT_INBOX_LIMIT < total;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Postingan
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">Komentar</h1>
          <p className="max-w-2xl text-sm leading-6 text-ink-muted">
            Komentar terbaru pada postingan organisasi ini.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => {
                setUnreadOnly(e.target.checked);
                setPage(0);
              }}
            />
            <span>Belum dibaca saja</span>
          </label>
          <LinkButton to="/posts" variant="secondary">
            Lihat Postingan
          </LinkButton>
        </div>
      </header>

      <CommentInboxContent
        status={query.status}
        data={query.data}
        error={query.error}
        unreadOnly={unreadOnly}
        onRetry={query.retry}
      />

      {query.status === 'ready' && query.data && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4 text-sm text-ink-muted">
          <span>
            Halaman {page + 1} dari {totalPages} · {total} komentar
          </span>
          <div className="flex gap-2">
            <Button
              secondary
              disabled={!hasPrevious}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Sebelumnya
            </Button>
            <Button
              secondary
              disabled={!hasNext}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Berikutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
