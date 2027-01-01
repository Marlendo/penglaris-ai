import { useState } from 'react';
import { LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import {
  AUDIT_PAGE_LIMIT,
  auditPagination,
  mapAuditError,
  type AuditLogPage,
} from '../api/audit-log';
import type { ApiError } from '../api/client';
import type { QueryState } from '../hooks/use-post-query';
import { useAuditLogQuery } from '../hooks/use-audit-log-query';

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

export interface AuditLogContentProps {
  status: QueryState;
  page: AuditLogPage | null;
  error: ApiError | null;
  pageIndex: number;
  onRetry: () => void;
  onPrev: () => void;
  onNext: () => void;
}

/** Tampilan 4 state untuk pengujian terpisah dari hook/fetch. */
export function AuditLogContent({
  status,
  page,
  error,
  pageIndex,
  onRetry,
  onPrev,
  onNext,
}: AuditLogContentProps) {
  const offset = pageIndex * AUDIT_PAGE_LIMIT;
  const total = page?.total ?? 0;
  const { totalPages, hasPrevious, hasNext } = auditPagination(
    AUDIT_PAGE_LIMIT,
    offset,
    total,
    pageIndex,
  );

  return (
    <>
      {status === 'loading' && <PageSkeleton />}
      {status === 'error' && (
        <ErrorBox message={mapAuditError(error, 'Catatan aktivitas belum dapat dimuat.')} onRetry={onRetry} />
      )}
      {status === 'empty' && (
        <EmptyState
          title="Belum ada catatan aktivitas"
          description="Catatan akan muncul setelah ada perubahan penyimpanan pada organisasi ini."
        />
      )}
      {status === 'ready' && page && (
        <>
          <section aria-labelledby="tabel-aktivitas" className="space-y-4">
            <h2 id="tabel-aktivitas" className="text-xl font-bold tracking-tight text-ink">
              Daftar catatan
            </h2>
            <div className="overflow-x-auto rounded-xl border border-line-soft bg-panel shadow-panel">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead className="border-b border-line bg-soft text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th scope="col" className="px-5 py-3">Aksi</th>
                    <th scope="col" className="px-5 py-3">Target</th>
                    <th scope="col" className="px-5 py-3">Aktor</th>
                    <th scope="col" className="px-5 py-3">Waktu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {page.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-5 py-3 font-semibold text-ink">{item.actionLabel}</td>
                      <td className="px-5 py-3 text-ink">
                        <span>{item.targetLabel}</span>
                        <span className="block text-xs text-ink-muted">{item.entityLabel}</span>
                      </td>
                      <td className="px-5 py-3 text-ink-muted">{item.actorLabel}</td>
                      <td className="px-5 py-3 text-ink-muted">{item.dateLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4 text-sm text-ink-muted">
            <span>
              Halaman {pageIndex + 1} dari {totalPages} · {total} catatan
            </span>
            <div className="flex gap-2">
              <Button secondary disabled={!hasPrevious} onClick={onPrev}>
                Sebelumnya
              </Button>
              <Button secondary disabled={!hasNext} onClick={onNext}>
                Berikutnya
              </Button>
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** Halaman baca-saja catatan aktivitas penyimpanan org aktif. */
export function StorageAuditPage() {
  const [pageIndex, setPageIndex] = useState(0);
  const offset = pageIndex * AUDIT_PAGE_LIMIT;
  const query = useAuditLogQuery(AUDIT_PAGE_LIMIT, offset);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Pengaturan
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Catatan aktivitas penyimpanan
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-ink-muted">
            Riwayat perubahan penyimpanan pada organisasi aktif, tersusun dari yang terbaru.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            secondary
            onClick={() => void query.refetch()}
            disabled={query.status === 'loading'}
          >
            Segarkan
          </Button>
          <LinkButton to="/settings" variant="secondary">
            Kembali ke Pengaturan
          </LinkButton>
        </div>
      </header>

      <AuditLogContent
        status={query.status}
        page={query.page}
        error={query.error}
        pageIndex={pageIndex}
        onRetry={query.retry}
        onPrev={() => setPageIndex((p) => Math.max(0, p - 1))}
        onNext={() => setPageIndex((p) => p + 1)}
      />
    </div>
  );
}
