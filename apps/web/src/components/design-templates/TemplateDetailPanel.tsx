import { Link } from 'react-router';
import { toTemplateDetailDisplay, type DesignTemplateItem } from '../../api/design-templates';
import { Badge, LinkButton } from '../ui/button';
import { EmptyState } from '../ui/empty-state';
import { PageSkeleton } from '../States';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import { useDesignTemplateDetailQuery } from '../../hooks/use-design-template-queries';
import { mapDesignTemplateError } from '../../api/design-templates';
import { TemplateThumbnail } from './TemplateThumbnail';

/** Pratinjau detail template: metadata manusiawi, tanpa doc JSON mentah. */
export function TemplateDetailView({
  status,
  errorMessage,
  onRetry,
  item,
}: {
  status: 'loading' | 'ready' | 'empty' | 'error';
  errorMessage: string | null;
  onRetry: () => void;
  item: DesignTemplateItem | null;
}) {
  const view = item ? toTemplateDetailDisplay(item) : null;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <Link
            to="/media/designer"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
          >
            ← Kembali ke pustaka template
          </Link>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            {view?.name || 'Detail template'}
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-ink-muted">
            Pratinjau detail template. Editor visual belum tersedia pada fase ini.
          </p>
        </div>
        {view?.isSystem && <Badge>Template sistem</Badge>}
      </header>

      {status === 'loading' && <PageSkeleton />}
      {status === 'error' && <SettingsErrorBox message={errorMessage} onRetry={onRetry} />}
      {status === 'empty' && (
        <EmptyState
          title="Template tidak ditemukan atau tidak tersedia"
          description="Template mungkin telah dihapus atau tidak dapat diakses oleh organisasi ini."
          action={<LinkButton to="/media/designer">Kembali ke pustaka template</LinkButton>}
        />
      )}
      {status === 'ready' && item && view && (
        <>
          <section aria-labelledby="pratinjau-template" className="space-y-4">
            <h2 id="pratinjau-template" className="text-xl font-bold tracking-tight text-ink">
              Pratinjau
            </h2>
            <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
              <TemplateThumbnail src={view.thumbnailSrc} name={view.name} large />
            </div>
          </section>

          <section aria-labelledby="metadata-template" className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel sm:p-6">
            <h2 id="metadata-template" className="text-xl font-bold tracking-tight text-ink">
              Informasi template
            </h2>
            {view.isSystem && (
              <p className="text-sm leading-6 text-ink-muted">
                Template sistem disediakan bersama platform dan hanya dapat dibaca.
              </p>
            )}
            <dl className="flex flex-wrap gap-x-10 gap-y-3 text-sm">
              <div>
                <dt className="font-semibold text-ink">Nama</dt>
                <dd className="text-ink-muted">{view.name}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Kategori</dt>
                <dd className="text-ink-muted">{view.category}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Dokumen</dt>
                <dd className="text-ink-muted">{view.docSummary}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Dibuat</dt>
                <dd className="text-ink-muted">{view.createdAtLabel}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Terakhir diperbarui</dt>
                <dd className="text-ink-muted">{view.updatedAtLabel}</dd>
              </div>
            </dl>
          </section>
        </>
      )}
    </div>
  );
}

export function DesignTemplateDetailPanel({ templateId }: { templateId: string }) {
  const detail = useDesignTemplateDetailQuery(templateId);
  return (
    <TemplateDetailView
      status={detail.status}
      errorMessage={
        detail.error ? mapDesignTemplateError(detail.error, 'Template belum dapat dimuat.') : null
      }
      onRetry={detail.retry}
      item={detail.data}
    />
  );
}
