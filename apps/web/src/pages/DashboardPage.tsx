import { useCallback } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../api/client';
import {
  POST_STATE_LABELS,
  formatPostDate,
  postApi,
  toPostDisplay,
  type Post,
} from '../api/posts';
import type { AnalyticsSummary } from '../api/analytics';
import { useOrganizations } from '../auth/OrgProvider';
import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { useAnalyticsSummaryQuery } from '../hooks/use-analytics-queries';
import { usePostQuery } from '../hooks/use-post-query';
import type { QueryState } from '../hooks/use-post-query';

function SectionError({
  error,
  onRetry,
}: {
  error: ApiError | null;
  onRetry: () => void;
}) {
  const billingOrPermission = error?.status === 402 || error?.status === 403;
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-xl border border-line bg-danger-tint p-5 text-sm leading-6 text-danger"
    >
      <p className="font-semibold text-ink">
        {billingOrPermission ? 'Bagian ini belum dapat diakses' : 'Data belum dapat dimuat'}
      </p>
      <p>{error?.message || 'Permintaan belum berhasil diproses. Coba lagi.'}</p>
      {billingOrPermission && (
        <p className="text-xs text-ink-muted">
          Bagian lain pada dasbor tetap tersedia.
        </p>
      )}
      <Button secondary onClick={onRetry}>
        Coba lagi
      </Button>
    </div>
  );
}

/** View terisolasi untuk section analytics; empty jujur tanpa angka 0 palsu. */
export function AnalyticsSectionView({
  status,
  summary,
  error,
  onRetry,
}: {
  status: QueryState;
  summary: AnalyticsSummary | null;
  error: ApiError | null;
  onRetry: () => void;
}) {
  return (
    <section
      aria-labelledby="dasbor-analitik"
      className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="dasbor-analitik" className="text-lg font-bold tracking-tight text-ink">
            Ringkasan 30 hari terakhir
          </h2>
          <p className="mt-1 text-xs text-ink-muted">
            {status === 'ready' && summary
              ? summary.dataSourceLabel
              : 'Dari data tersimpan'}
          </p>
        </div>
        <Link
          to="/analytics"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
        >
          Lihat analitik
        </Link>
      </div>

      {status === 'loading' && <PageSkeleton />}
      {status === 'error' && <SectionError error={error} onRetry={onRetry} />}
      {status === 'empty' && (
        <EmptyState
          title="Belum ada data analitik"
          description="Tampil ringkasan setelah ada data tersimpan untuk periode ini."
          action={<LinkButton to="/posts">Buat postingan</LinkButton>}
        />
      )}
      {status === 'ready' && summary && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {summary.kpis.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-lg border border-line-soft bg-canvas p-4"
            >
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                {kpi.label}
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-ink">
                {kpi.displayValue}
              </p>
              {kpi.percentageChange !== undefined && (
                <p className="mt-1 text-xs text-ink-muted">
                  Perubahan: {kpi.percentageChange > 0 ? '+' : ''}
                  {kpi.percentageChange}%
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** View terisolasi untuk daftar postingan terbaru. */
export function PostsSectionView({
  status,
  posts,
  error,
  onRetry,
}: {
  status: QueryState;
  posts: Post[];
  error: ApiError | null;
  onRetry: () => void;
}) {
  return (
    <section
      aria-labelledby="dasbor-postingan"
      className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="dasbor-postingan" className="text-lg font-bold tracking-tight text-ink">
          Postingan terjadwal &amp; terbaru
        </h2>
        <Link
          to="/posts"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
        >
          Semua postingan
        </Link>
      </div>

      {status === 'loading' && <PageSkeleton />}
      {status === 'error' && <SectionError error={error} onRetry={onRetry} />}
      {status === 'empty' && (
        <EmptyState
          title="Belum ada postingan"
          description="Buat postingan pertama untuk melihat jadwal dan statusnya di sini."
          action={<LinkButton to="/posts">Buat postingan</LinkButton>}
        />
      )}
      {status === 'ready' && (
        <ul className="divide-y divide-line-soft">
          {posts.slice(0, 5).map((post) => {
            const view = toPostDisplay(post);
            const summary = view.content.replace(/\s+/g, ' ').trim();
            return (
              <li key={post.id} className="py-3 first:pt-0 last:pb-0">
                <Link
                  to={`/posts/post/${encodeURIComponent(post.id)}`}
                  className="block rounded-lg px-2 py-2 transition-colors hover:bg-hover"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{POST_STATE_LABELS[view.state]}</Badge>
                    <span className="text-xs text-ink-muted">
                      {formatPostDate(view.publishDate)}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-1 text-sm font-bold text-ink">
                    {view.title || 'Postingan tanpa judul'}
                  </p>
                  <p className="mt-1 line-clamp-2 text-sm leading-6 text-ink-muted">
                    {summary.length > 140 ? `${summary.slice(0, 137)}…` : summary}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function AnalyticsCard() {
  const query = useAnalyticsSummaryQuery(30);
  return (
    <AnalyticsSectionView
      status={query.status}
      summary={query.summary}
      error={query.error}
      onRetry={query.retry}
    />
  );
}

function RecentPostsCard() {
  const load = useCallback(() => postApi.list(), []);
  const query = usePostQuery('dashboard:posts', load);
  return (
    <PostsSectionView
      status={query.status}
      posts={query.posts}
      error={query.error}
      onRetry={query.retry}
    />
  );
}

const SHORTCUTS = [
  { to: '/posts', title: 'Buat postingan', description: 'Susun konten dan tentukan jadwal terbit.' },
  { to: '/posts?tab=kalender', title: 'Lihat kalender', description: 'Lihat jadwal postingan per bulan.' },
  { to: '/media', title: 'Media', description: 'Kelola berkas gambar dan video.' },
  { to: '/campaigns', title: 'Kampanye', description: 'Kelompokkan postingan dalam satu kampanye.' },
] as const;

export function DashboardPage() {
  const { status, activeOrg } = useOrganizations();

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Ruang kerja
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            {status === 'loading'
              ? 'Memuat ruang kerja…'
              : `Halo, ${activeOrg?.name || 'ruang kerja Anda'}`}
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            {activeOrg
              ? `Ringkasan aktivitas ${activeOrg.name} dari data tersimpan dan jadwal postingan Anda.`
              : 'Ringkasan ruang kerja Anda. Buat atau pilih organisasi untuk memulai.'}
          </p>
        </div>
        <Badge tone="positive">Dasbor</Badge>
      </header>

      {status !== 'loading' && !activeOrg && (
        <section
          aria-labelledby="butuh-organisasi"
          className="rounded-xl border border-line bg-nav p-6 shadow-panel sm:p-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2">
              <h2 id="butuh-organisasi" className="text-lg font-bold tracking-tight text-ink">
                Mulai dengan membuat organisasi
              </h2>
              <p className="max-w-xl text-sm leading-6 text-ink-muted">
                Organisasi menjadi wadah bagi kalender, channel, dan anggota tim Anda.
              </p>
            </div>
            <LinkButton to="/organizations">Buat organisasi</LinkButton>
          </div>
        </section>
      )}

      <AnalyticsCard />
      <RecentPostsCard />

      <section aria-labelledby="jalan-pintas" className="space-y-4">
        <h2 id="jalan-pintas" className="text-xl font-bold tracking-tight text-ink">
          Jalan pintas
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SHORTCUTS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="flex min-h-28 flex-col justify-between rounded-xl border border-line-soft bg-panel p-4 shadow-panel transition-colors hover:bg-hover"
            >
              <span className="text-sm font-bold text-ink">{item.title}</span>
              <span className="mt-2 text-xs leading-5 text-ink-muted">{item.description}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
