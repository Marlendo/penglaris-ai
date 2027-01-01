import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../api/client';
import {
  notificationApi,
  toNotificationDisplay,
} from '../api/notifications';
import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { useNotificationsQuery } from '../hooks/use-notifications-query';

const PAGE_SIZE = 20;

export function NotificationsPage() {
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState<'item' | 'all' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const query = useNotificationsQuery(page, PAGE_SIZE);

  const handleMarkRead = async (id: string) => {
    setActionError(null);
    setSuccess(null);
    setBusy('item');
    try {
      await notificationApi.markRead(id);
      await query.refetch();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Tidak dapat menandai notifikasi. Coba lagi.',
      );
    } finally {
      setBusy(null);
    }
  };

  const handleMarkAll = async () => {
    setActionError(null);
    setSuccess(null);
    setBusy('all');
    try {
      await notificationApi.markAllRead();
      await query.refetch();
      setSuccess('Semua notifikasi telah ditandai terbaca.');
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Tidak dapat memperbarui notifikasi. Coba lagi.',
      );
    } finally {
      setBusy(null);
    }
  };

  const hasPrev = page > 0;
  const hasNext = (page + 1) * PAGE_SIZE < query.total;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Pembaruan ruang kerja
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Notifikasi
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            Pantau pembaruan postingan, channel, dan aktivitas organisasi Anda.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            secondary
            loading={busy === 'all'}
            disabled={busy !== null || query.status !== 'ready'}
            onClick={handleMarkAll}
          >
            Tandai semua terbaca
          </Button>
          <Link
            to="/notifications/preferences"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
          >
            Atur preferensi
          </Link>
        </div>
      </header>

      {actionError && (
        <div role="alert" className="rounded-lg border border-line bg-danger-tint p-4 text-sm text-danger">
          <p>{actionError}</p>
          <Button secondary onClick={() => setActionError(null)} className="mt-2">
            Tutup pesan
          </Button>
        </div>
      )}
      {success && (
        <p role="status" className="text-sm font-medium text-positive">
          {success}
        </p>
      )}

      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <section
          role="alert"
          className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
        >
          <div className="flex flex-col items-start gap-3">
            <Badge>Daftar belum termuat</Badge>
            <h2 className="text-lg font-bold text-ink">Notifikasi belum dapat dimuat</h2>
            <p className="max-w-xl text-sm leading-6 text-ink-muted">
              {query.error?.message ||
                'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.'}
            </p>
            <Button onClick={query.retry} className="mt-1">
              Coba lagi
            </Button>
          </div>
        </section>
      )}
      {query.status === 'empty' && (
        <EmptyState
          title="Belum ada notifikasi"
          description="Pembaruan tentang jadwal, channel, dan aktivitas tim akan tampil di sini."
          action={<LinkButton to="/notifications/preferences">Atur preferensi notifikasi</LinkButton>}
        />
      )}
      {query.status === 'ready' && (
        <>
          <ul className="space-y-3">
            {query.items.map((item) => {
              const display = toNotificationDisplay(item);
              return (
                <li
                  key={item.id}
                  className={[
                    'rounded-xl border bg-panel p-5 shadow-panel',
                    item.read ? 'border-line-soft' : 'border-brand',
                  ].join(' ')}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {!item.read && <Badge>Belum dibaca</Badge>}
                        <span className="text-xs font-semibold text-ink-muted">
                          {display.categoryLabel}
                        </span>
                        <span className="text-xs text-ink-muted">· {display.dateLabel}</span>
                      </div>
                      <h2
                        className={[
                          'text-base tracking-tight text-ink',
                          item.read ? 'font-semibold' : 'font-bold',
                        ].join(' ')}
                      >
                        {display.title}
                      </h2>
                      {display.content && (
                        <p className="text-sm leading-6 text-ink-muted">{display.content}</p>
                      )}
                    </div>
                    {!item.read && (
                      <Button
                        secondary
                        disabled={busy !== null}
                        loading={busy === 'item'}
                        onClick={() => handleMarkRead(item.id)}
                      >
                        Tandai terbaca
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          <nav
            aria-label="Halaman notifikasi"
            className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-5"
          >
            <p className="text-sm text-ink-muted">
              Halaman {page + 1} · {query.total} notifikasi
            </p>
            <div className="flex gap-3">
              <Button
                secondary
                disabled={!hasPrev || busy !== null}
                onClick={() => setPage((n) => Math.max(0, n - 1))}
              >
                Sebelumnya
              </Button>
              <Button
                secondary
                disabled={!hasNext || busy !== null}
                onClick={() => setPage((n) => n + 1)}
              >
                Berikutnya
              </Button>
            </div>
          </nav>
        </>
      )}
    </div>
  );
}
