import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../ui/form/button';
import { EmptyState } from '../ui/empty-state';
import { PageSkeleton } from '../States';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import { TemplateThumbnail } from '../design-templates/TemplateThumbnail';
import {
  DESIGN_BATCHES_HONEST_COPY,
  type DesignBatchCard,
  type DesignBatchDetail,
} from '../../api/design-batches';
import {
  useDesignBatchDetailQuery,
  useDesignBatchesQuery,
} from '../../hooks/use-design-batch-queries';
import type { QueryState } from '../../hooks/use-post-query';

export interface DesignBatchesPanelViewProps {
  status: QueryState;
  error: string | null;
  onRetry: () => void;
  batches: readonly DesignBatchCard[];
  total: number;
  page: number;
  limit: number;
  onPageChange: (page: number) => void;
  selectedBatchId: string | null;
  onSelectBatch: (id: string) => void;
  onCloseDetail: () => void;
  detailStatus: QueryState;
  detail: DesignBatchDetail | null;
  detailError: string | null;
  onDetailRetry: () => void;
}

/** Panel batch desain read-only di area designer; tanpa aksi buat/render/ekspor/ulang. */
export function DesignBatchesPanelView({
  status, error, onRetry, batches, total, page, limit, onPageChange,
  selectedBatchId, onSelectBatch, onCloseDetail,
  detailStatus, detail, detailError, onDetailRetry,
}: DesignBatchesPanelViewProps) {
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <section aria-labelledby="batch-desain" className="space-y-5 rounded-xl border border-line bg-panel p-5 shadow-panel">
      <div className="space-y-1">
        <h2 id="batch-desain" className="text-2xl font-bold tracking-tight text-ink">
          Batch desain
        </h2>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{DESIGN_BATCHES_HONEST_COPY}</p>
      </div>

      {status === 'loading' && <PageSkeleton />}
      {status === 'error' && <SettingsErrorBox message={error} onRetry={onRetry} />}
      {status === 'empty' && (
        <EmptyState
          title="Belum ada batch desain"
          description="Batch dengan desain aktif akan tampil di sini berdasarkan riwayat tersimpan."
        />
      )}
      {status === 'ready' && batches.length > 0 && (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {batches.map((batch) => (
              <li
                key={batch.id}
                className="flex flex-col gap-3 rounded-xl border border-line-soft bg-panel p-4 shadow-panel"
              >
                <TemplateThumbnail
                  src={batch.previewSrc}
                  name={batch.name}
                  placeholder="Pratinjau batch tidak tersedia"
                />
                <div className="flex-1 space-y-1">
                  <h3 className="truncate text-sm font-bold text-ink">{batch.name}</h3>
                  {batch.sourceName && (
                    <p className="text-xs text-ink-muted">Sumber: {batch.sourceName}</p>
                  )}
                  <p className="text-xs text-ink-muted">{batch.count} desain</p>
                  <p className="text-xs text-ink-muted">Diperbarui {batch.updatedAtLabel}</p>
                </div>
                <Button
                  secondary
                  aria-current={selectedBatchId === batch.id ? 'true' : undefined}
                  onClick={() => onSelectBatch(batch.id)}
                >
                  Lihat detail
                </Button>
              </li>
            ))}
          </ul>
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4 text-sm text-ink-muted">
              <span>
                Halaman {page} dari {totalPages} · {total} batch
              </span>
              <div className="flex gap-2">
                <Button
                  secondary
                  disabled={page <= 1}
                  onClick={() => onPageChange(Math.max(1, page - 1))}
                >
                  Sebelumnya
                </Button>
                <Button
                  secondary
                  disabled={page >= totalPages}
                  onClick={() => onPageChange(Math.min(totalPages, page + 1))}
                >
                  Berikutnya
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {selectedBatchId && (
        <div role="region" aria-labelledby="detail-batch-desain" className="space-y-4 rounded-xl border border-line bg-soft p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 id="detail-batch-desain" className="text-lg font-bold tracking-tight text-ink">
              {detail?.name || 'Detail batch'}
            </h3>
            <Button secondary onClick={onCloseDetail}>Tutup</Button>
          </div>
          {detailStatus === 'loading' && <PageSkeleton />}
          {detailStatus === 'error' && (
            <SettingsErrorBox message={detailError} onRetry={onDetailRetry} />
          )}
          {detailStatus === 'empty' && (
            <p className="text-sm text-ink-muted">Detail batch tidak tersedia.</p>
          )}
          {detailStatus === 'ready' && detail && (
            <>
              {detail.sourceName && (
                <p className="text-xs text-ink-muted">Sumber: {detail.sourceName}</p>
              )}
              {detail.designs.length === 0 ? (
                <p className="text-sm text-ink-muted">Batch ini belum memiliki desain aktif.</p>
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {detail.designs.map((design) => (
                    <li
                      key={design.id}
                      className="flex flex-col gap-3 rounded-lg border border-line-soft bg-panel p-3"
                    >
                      <TemplateThumbnail
                        src={design.previewSrc}
                        name={design.name}
                        placeholder="Pratinjau desain tidak tersedia"
                      />
                      <div className="space-y-1">
                        <p className="truncate text-sm font-semibold text-ink">{design.name}</p>
                        <p className="text-xs text-ink-muted">Diperbarui {design.updatedAtLabel}</p>
                      </div>
                      <Link
                        to={`/media/designer/view?designId=${encodeURIComponent(design.id)}`}
                        className="inline-flex min-h-9 items-center text-xs font-semibold text-brand-ink hover:underline"
                      >
                        Buka detail desain →
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function DesignBatchesPanel() {
  const [page, setPage] = useState(1);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const list = useDesignBatchesQuery(page);
  const detail = useDesignBatchDetailQuery(selectedBatchId);

  return (
    <DesignBatchesPanelView
      status={list.status}
      error={list.error}
      onRetry={list.retry}
      batches={list.batches}
      total={list.total}
      page={list.page}
      limit={list.limit}
      onPageChange={(next) => { setPage(next); setSelectedBatchId(null); }}
      selectedBatchId={selectedBatchId}
      onSelectBatch={setSelectedBatchId}
      onCloseDetail={() => setSelectedBatchId(null)}
      detailStatus={detail.status}
      detail={detail.detail}
      detailError={detail.error}
      onDetailRetry={detail.retry}
    />
  );
}
