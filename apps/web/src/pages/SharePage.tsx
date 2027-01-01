import { useParams } from 'react-router';
import { SHARE_COPY, type ShareKind } from '../app/public-content';
import { PUBLIC_SHARE_MESSAGES } from '../api/public-shares';
import {
  PublicAnalyticsView,
  PublicCampaignView,
  PublicDesignView,
} from '../components/share/PublicReportViews';
import { Badge, LinkButton } from '../components/ui/button';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { useDocumentMeta } from '../hooks/use-document-meta';
import {
  usePublicDesignPreviewQuery,
  usePublicShareQuery,
} from '../hooks/use-public-share-query';

/**
 * Halaman share publik (di luar ProtectedLayout, tanpa bootstrap sesi).
 * Token dari URL hanya dipakai pada path permintaan, tidak pernah dirender.
 */
export function SharePage({ kind }: { kind: ShareKind }) {
  const { token = '' } = useParams<{ token: string }>();
  useDocumentMeta(`/share/${kind}`);
  const copy = SHARE_COPY[kind];
  const share = usePublicShareQuery(kind, token);
  const preview = usePublicDesignPreviewQuery(
    token,
    kind === 'design' && share.status === 'ready',
  );

  const notFound = share.status === 'empty';
  const errorCode = share.errorCode || 'ERROR';

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 py-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft pb-5">
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            {copy.eyebrow}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {copy.heading}
          </h1>
        </div>
        <Badge>{notFound ? 'Tidak ditemukan' : 'Tautan bersama'}</Badge>
      </div>

      {share.status === 'loading' && <PageSkeleton />}

      {notFound && (
        <section
          role="status"
          aria-labelledby="status-berbagi"
          className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
        >
          <h2 id="status-berbagi" className="text-lg font-bold tracking-tight text-ink">
            Konten tidak ditemukan atau tidak tersedia
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-7 text-ink-muted">
            {copy.description}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <LinkButton to="/">Kembali ke beranda</LinkButton>
            <LinkButton to="/auth/login" variant="secondary">
              Masuk ke Penglaris AI
            </LinkButton>
          </div>
        </section>
      )}

      {share.status === 'error' && (
        <section
          role="alert"
          className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
        >
          <div className="flex flex-col items-start gap-3">
            <Badge>Laporan belum termuat</Badge>
            <h2 className="text-lg font-bold text-ink">Laporan belum dapat dimuat</h2>
            <p className="max-w-xl text-sm leading-6 text-ink-muted">
              {PUBLIC_SHARE_MESSAGES[errorCode]}
            </p>
            <div className="mt-1 flex flex-wrap gap-3">
              <Button onClick={share.retry}>Coba lagi</Button>
              <LinkButton to="/" variant="secondary">
                Kembali ke beranda
              </LinkButton>
            </div>
          </div>
        </section>
      )}

      {share.status === 'ready' && share.data?.kind === 'analytics' && (
        <PublicAnalyticsView report={share.data.report} />
      )}
      {share.status === 'ready' && share.data?.kind === 'campaign' && (
        <PublicCampaignView report={share.data.report} />
      )}
      {share.status === 'ready' && share.data?.kind === 'design' && (
        <PublicDesignView
          report={share.data.report}
          preview={{
            status: preview.status,
            url: preview.previewUrl,
            message: preview.errorCode
              ? PUBLIC_SHARE_MESSAGES[preview.errorCode]
              : null,
            onRetry: preview.retry,
          }}
        />
      )}
    </div>
  );
}
