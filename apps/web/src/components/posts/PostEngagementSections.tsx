import { useState } from 'react';
import { Badge, LinkButton } from '../ui/button';
import { Button } from '../ui/form/button';
import { EmptyState } from '../ui/empty-state';
import { PageSkeleton } from '../States';
import {
  mapEngagementError,
  postCommentsApi,
  toCommentDisplay,
  validateCommentContent,
  type PostComment,
} from '../../api/engagement';
import {
  usePostAnalyticsQuery,
  usePostCommentsQuery,
} from '../../hooks/use-analytics-queries';

function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
    >
      <p>{message}</p>
      {onRetry && (
        <Button secondary onClick={onRetry}>
          Coba lagi
        </Button>
      )}
    </div>
  );
}

/** Performa satu postingan dari data tersimpan; tanpa angka nol karangan. */
export function PostPerformanceSection({ postId }: { postId: string }) {
  const query = usePostAnalyticsQuery(postId);

  return (
    <section aria-labelledby="performa-postingan" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="performa-postingan" className="text-2xl font-bold tracking-tight text-ink">
          Performa postingan
        </h2>
        <Badge>{query.summary.dataSourceLabel}</Badge>
      </div>

      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <ErrorBox
          message={query.error?.message || 'Performa postingan belum dapat dimuat.'}
          onRetry={query.retry}
        />
      )}
      {query.status === 'empty' && (
        <EmptyState
          title="Belum ada data analitik untuk periode ini"
          description="Data performa postingan ini belum tersedia."
          action={<LinkButton to="/posts/post">Buat postingan</LinkButton>}
        />
      )}
      {query.status === 'ready' && (
        <div className="grid gap-4 sm:grid-cols-3">
          {query.summary.metrics.map((metric) => (
            <div
              key={metric.metric}
              className="rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
            >
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                {metric.label}
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-ink">
                {metric.displayValue}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Komentar plain text milik postingan; body {comment}, tanpa optimistic update. */
export function PostCommentsSection({ postId }: { postId: string }) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const query = usePostCommentsQuery(postId, unreadOnly);
  const [text, setText] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'create' | 'delete' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PostComment | null>(null);

  const handleCreate = async () => {
    setActionError(null);
    const error = validateCommentContent(text);
    setFieldError(error);
    if (error) return;
    setBusy('create');
    try {
      await postCommentsApi.create(postId, text);
      setText('');
      await query.refetch();
    } catch (err) {
      setActionError(mapEngagementError(err, 'Komentar belum dapat ditambahkan. Coba lagi.'));
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (comment: PostComment) => {
    setActionError(null);
    setBusy('delete');
    try {
      await postCommentsApi.remove(postId, comment.id);
      setConfirmDelete(null);
      await query.refetch();
    } catch (err) {
      setActionError(mapEngagementError(err, 'Komentar belum dapat dihapus. Coba lagi.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="komentar-postingan" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="komentar-postingan" className="text-2xl font-bold tracking-tight text-ink">
          Komentar
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            secondary
            aria-pressed={unreadOnly}
            onClick={() => setUnreadOnly((v) => !v)}
          >
            {unreadOnly ? 'Semua komentar' : 'Belum dibaca saja'}
          </Button>
          <Badge>{query.comments.length} komentar</Badge>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <label htmlFor="isi-komentar" className="text-sm font-bold text-ink">
          Tulis komentar
        </label>
        <textarea
          id="isi-komentar"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (fieldError) setFieldError(null);
          }}
          rows={3}
          aria-invalid={fieldError ? true : undefined}
          placeholder="Tulis komentar (teks biasa, maksimal 5000 karakter)"
          className="mt-2 w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
        />
        {fieldError && <p className="mt-1 text-xs text-danger">{fieldError}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button disabled={busy !== null} loading={busy === 'create'} onClick={handleCreate}>
            Kirim komentar
          </Button>
          <span className="text-xs text-ink-muted">Teks biasa, bukan HTML.</span>
        </div>
        {actionError && (
          <div className="mt-3">
            <ErrorBox message={actionError} />
          </div>
        )}
      </div>

      {confirmDelete && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-komentar"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-komentar" className="text-base font-bold text-ink">
            Hapus komentar ini?
          </h3>
          <p className="mt-2 line-clamp-2 text-sm text-ink-muted">{confirmDelete.content}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              danger
              disabled={busy !== null}
              loading={busy === 'delete'}
              onClick={() => handleDelete(confirmDelete)}
            >
              Ya, hapus
            </Button>
            <Button secondary disabled={busy !== null} onClick={() => setConfirmDelete(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}

      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <ErrorBox
          message={query.error?.message || 'Daftar komentar belum dapat dimuat.'}
          onRetry={query.retry}
        />
      )}
      {query.status === 'empty' && (
        <EmptyState
          title={unreadOnly ? 'Tidak ada komentar belum dibaca' : 'Belum ada komentar'}
          description={
            unreadOnly
              ? 'Semua komentar pada postingan ini sudah terbaca.'
              : 'Jadilah yang pertama berkomentar pada postingan ini.'
          }
        />
      )}
      {query.status === 'ready' && (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
          {query.comments.map((comment) => {
            const view = toCommentDisplay(comment);
            return (
              <li key={comment.id} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-ink">{view.authorName}</span>
                    <span className="text-ink-muted">· {view.dateLabel}</span>
                  </div>
                  {comment.mine && (
                    <Button
                      secondary
                      disabled={busy !== null}
                      onClick={() => setConfirmDelete(comment)}
                    >
                      Hapus
                    </Button>
                  )}
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink">
                  {view.content}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
