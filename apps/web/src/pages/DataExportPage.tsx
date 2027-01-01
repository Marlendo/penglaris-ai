import { useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '../components/ui/button';
import { Button } from '../components/ui/form/button';
import { EmptyState } from '../components/ui/empty-state';
import { PageSkeleton } from '../components/States';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import {
  DATA_EXPORT_HONEST_COPY,
  mapPortabilityError,
  type ExportJobItem,
} from '../api/org-portability';
import {
  useExportJobDetailQuery,
  useExportJobsQuery,
} from '../hooks/use-portability-queries';
import type { QueryState } from '../hooks/use-post-query';

export interface DataExportViewProps {
  jobsStatus: QueryState;
  jobsError: string | null;
  onJobsRetry: () => void;
  jobs: readonly ExportJobItem[];
  selectedJobId: string | null;
  onSelectJob: (id: string) => void;
  detailStatus: QueryState;
  detailError: string | null;
  onDetailRetry: () => void;
  detail: ExportJobItem | null;
}

/** Tampilan murni riwayat ekspor: tanpa tombol buat, unduh, atau hapus. */
export function DataExportView({
  jobsStatus, jobsError, onJobsRetry, jobs,
  selectedJobId, onSelectJob,
  detailStatus, detailError, onDetailRetry, detail,
}: DataExportViewProps) {
  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">Pengaturan</p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Data organisasi
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{DATA_EXPORT_HONEST_COPY}</p>
        <Link to="/settings" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline">
          ← Pengaturan akun & organisasi
        </Link>
      </header>

      <section aria-labelledby="riwayat-ekspor" className="space-y-4">
        <h2 id="riwayat-ekspor" className="text-2xl font-bold tracking-tight text-ink">
          Riwayat ekspor
        </h2>
        {jobsStatus === 'loading' && <PageSkeleton />}
        {jobsStatus === 'error' && <SettingsErrorBox message={jobsError} onRetry={onJobsRetry} />}
        {jobsStatus === 'empty' && (
          <EmptyState
            title="Belum ada riwayat ekspor"
            description="Riwayat akan tampil di sini bila sebelumnya pernah dibuat ekspor data organisasi."
          />
        )}
        {jobsStatus === 'ready' && jobs.length > 0 && (
          <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
            {jobs.map((job) => (
              <li
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-ink">{job.kindLabel}</h3>
                    <Badge tone={job.statusLabel === 'Selesai' ? 'positive' : 'brand'}>
                      {job.statusLabel}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-muted">
                    Dibuat {job.createdAtLabel || 'Tanggal tidak tersedia'}
                    {job.expiresAtLabel ? ` · Berlaku sampai ${job.expiresAtLabel}` : ''}
                  </p>
                  {job.hasArchiveChecksum && (
                    <p className="text-xs text-ink-muted">Sidik arsip tersedia</p>
                  )}
                  {job.errorLabel && <p className="text-xs text-danger">{job.errorLabel}</p>}
                </div>
                <Button
                  secondary
                  aria-current={selectedJobId === job.id ? 'true' : undefined}
                  onClick={() => onSelectJob(job.id)}
                >
                  Lihat detail
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {selectedJobId && (
        <section aria-labelledby="detail-ekspor" className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h2 id="detail-ekspor" className="text-xl font-bold tracking-tight text-ink">
            Detail ekspor
          </h2>
          {detailStatus === 'loading' && <PageSkeleton />}
          {detailStatus === 'error' && <SettingsErrorBox message={detailError} onRetry={onDetailRetry} />}
          {detailStatus === 'empty' && (
            <p className="text-sm text-ink-muted">Detail ekspor tidak tersedia.</p>
          )}
          {detailStatus === 'ready' && detail && (
            <dl className="flex flex-wrap gap-x-10 gap-y-3 text-sm">
              <div>
                <dt className="font-semibold text-ink">Jenis</dt>
                <dd className="text-ink-muted">{detail.kindLabel}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Status</dt>
                <dd className="text-ink-muted">{detail.statusLabel}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Sidik arsip</dt>
                <dd className="text-ink-muted">
                  {detail.hasArchiveChecksum ? 'Sidik arsip tersedia' : 'Belum tersedia'}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Dibuat</dt>
                <dd className="text-ink-muted">{detail.createdAtLabel || 'Tanggal tidak tersedia'}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Diperbarui</dt>
                <dd className="text-ink-muted">{detail.updatedAtLabel || 'Tanggal tidak tersedia'}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Berlaku sampai</dt>
                <dd className="text-ink-muted">{detail.expiresAtLabel || 'Tanggal tidak tersedia'}</dd>
              </div>
              {detail.errorLabel && (
                <div className="w-full">
                  <dt className="font-semibold text-ink">Hasil</dt>
                  <dd className="text-danger">{detail.errorLabel}</dd>
                </div>
              )}
            </dl>
          )}
        </section>
      )}
    </div>
  );
}

export function DataExportPage() {
  const jobs = useExportJobsQuery();
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const detail = useExportJobDetailQuery(selectedJobId);

  return (
    <DataExportView
      jobsStatus={jobs.status}
      jobsError={jobs.error ? mapError(jobs.error) : null}
      onJobsRetry={jobs.retry}
      jobs={jobs.data}
      selectedJobId={selectedJobId}
      onSelectJob={setSelectedJobId}
      detailStatus={detail.status}
      detailError={detail.error ? mapError(detail.error) : null}
      onDetailRetry={detail.retry}
      detail={detail.data}
    />
  );
}

function mapError(error: unknown): string {
  return mapPortabilityError(error, 'Riwayat ekspor belum dapat dimuat.');
}
