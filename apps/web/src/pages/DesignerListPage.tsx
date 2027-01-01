import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import {
  buildCreateDesignPayload,
  designPreviewSrc,
  designsApi,
  mapDesignError,
  toDesignDisplay,
  validateDesignForm,
  DESIGN_LIST_LIMIT,
  type DesignFieldErrors,
  type DesignFormValues,
  type DesignsListFilter,
} from '../api/designs';
import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { DesignPreview, NO_EDITOR_COPY } from '../components/designs/DesignPreview';
import { DesignTemplatesPanel } from '../components/design-templates/DesignTemplatesPanel';
import { DesignBatchesPanel } from '../components/design-batches/DesignBatchesPanel';
import { useDesignsListQuery } from '../hooks/use-design-queries';

const EMPTY_FORM: DesignFormValues = { name: '', width: '', height: '' };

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

function CreateDesignForm({ onCreated }: { onCreated: (id: string) => void }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<DesignFieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const { errors: fieldErrors, payload } = validateDesignForm(form);
    setErrors(fieldErrors);
    if (!payload) return;
    setSaving(true);
    try {
      const response = await designsApi.create(buildCreateDesignPayload(payload));
      const obj = response && typeof response === 'object' ? (response as Record<string, unknown>) : null;
      const design = obj && typeof obj.design === 'object' && obj.design
        ? (obj.design as Record<string, unknown>)
        : null;
      if (!design || typeof design.id !== 'string') {
        setActionError('Desain belum dapat dibuka. Coba lagi.');
        return;
      }
      setForm(EMPTY_FORM);
      setErrors({});
      onCreated(design.id);
    } catch (err) {
      setActionError(mapDesignError(err, 'Desain belum dapat dibuat. Coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="rounded-xl border border-line bg-panel p-5 shadow-panel"
    >
      <h2 className="text-lg font-bold tracking-tight text-ink">Buat desain baru</h2>
      <p className="mt-1 text-sm leading-6 text-ink-muted">{NO_EDITOR_COPY}</p>
      {actionError && (
        <div className="mt-4">
          <ErrorBox message={actionError} />
        </div>
      )}
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div className="sm:col-span-3">
          <label htmlFor="nama-desain" className="text-sm font-semibold text-ink">
            Nama desain
          </label>
          <input
            id="nama-desain"
            value={form.name}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, name: e.target.value }));
              setErrors((prev) => ({ ...prev, name: undefined }));
            }}
            aria-invalid={errors.name ? true : undefined}
            placeholder="Maksimal 200 karakter"
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
          {errors.name && <p className="mt-1 text-xs text-danger">{errors.name}</p>}
        </div>
        <div>
          <label htmlFor="lebar-desain" className="text-sm font-semibold text-ink">
            Lebar (opsional)
          </label>
          <input
            id="lebar-desain"
            inputMode="numeric"
            value={form.width}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, width: e.target.value }));
              setErrors((prev) => ({ ...prev, width: undefined }));
            }}
            aria-invalid={errors.width ? true : undefined}
            placeholder="1080"
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
          {errors.width && <p className="mt-1 text-xs text-danger">{errors.width}</p>}
        </div>
        <div>
          <label htmlFor="tinggi-desain" className="text-sm font-semibold text-ink">
            Tinggi (opsional)
          </label>
          <input
            id="tinggi-desain"
            inputMode="numeric"
            value={form.height}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, height: e.target.value }));
              setErrors((prev) => ({ ...prev, height: undefined }));
            }}
            aria-invalid={errors.height ? true : undefined}
            placeholder="1080"
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
          {errors.height && <p className="mt-1 text-xs text-danger">{errors.height}</p>}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={saving} loading={saving}>
          Buat desain
        </Button>
        {saving && (
          <span role="status" className="text-sm text-ink-muted">
            Sedang membuat…
          </span>
        )}
      </div>
    </form>
  );
}

export function DesignerListPage() {
  const navigate = useNavigate();
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [page, setPage] = useState(1);
  const filter = useMemo<DesignsListFilter>(
    () => ({ page, limit: DESIGN_LIST_LIMIT, query: appliedQuery, sort: 'updated' }),
    [page, appliedQuery],
  );
  const query = useDesignsListQuery(filter);

  const total = query.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / filter.limit));

  const focusCreateForm = () => {
    document.getElementById('nama-desain')?.focus();
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Media
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Desainer
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-ink-muted">{NO_EDITOR_COPY}</p>
        </div>
        <Badge>Dokumen desain</Badge>
      </header>

      <CreateDesignForm onCreated={(id) => navigate(`/media/designer/view?designId=${encodeURIComponent(id)}`)} />

      <section aria-labelledby="daftar-desain" className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="daftar-desain" className="text-2xl font-bold tracking-tight text-ink">
            Daftar desain
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(searchInput.trim());
              setPage(1);
            }}
            className="flex w-full max-w-md flex-wrap items-end gap-2"
          >
            <div className="min-w-0 flex-1">
              <label htmlFor="cari-desain" className="text-sm font-semibold text-ink">
                Cari nama desain
              </label>
              <input
                id="cari-desain"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Kata kunci nama"
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              />
            </div>
            <Button type="submit" secondary>
              Cari
            </Button>
            {appliedQuery && (
              <Button
                type="button"
                secondary
                onClick={() => {
                  setSearchInput('');
                  setAppliedQuery('');
                  setPage(1);
                }}
              >
                Hapus filter
              </Button>
            )}
          </form>
        </div>

        {query.status === 'loading' && <PageSkeleton />}
        {query.status === 'error' && (
          <ErrorBox
            message={mapDesignError(query.error, 'Daftar desain belum dapat dimuat.')}
            onRetry={query.retry}
          />
        )}
        {query.status === 'empty' && (
          <EmptyState
            title={appliedQuery ? 'Tidak ada desain yang cocok' : 'Belum ada desain'}
            description={
              appliedQuery
                ? 'Coba kata kunci lain atau hapus filter pencarian.'
                : 'Buat desain pertama untuk menyimpan dokumen desain organisasi.'
            }
            action={
              appliedQuery ? (
                <Button
                  secondary
                  onClick={() => {
                    setSearchInput('');
                    setAppliedQuery('');
                    setPage(1);
                  }}
                >
                  Hapus filter
                </Button>
              ) : (
                <Button onClick={focusCreateForm}>Buat desain</Button>
              )
            }
          />
        )}
        {query.status === 'ready' && query.data && (
          <>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {query.data.items.map((item) => {
                const view = toDesignDisplay(item);
                return (
                  <li
                    key={item.id}
                    className="space-y-3 rounded-xl border border-line-soft bg-panel p-4 shadow-panel"
                  >
                    <DesignPreview src={designPreviewSrc(item)} name={view.name} />
                    <div className="space-y-1">
                      <h3 className="truncate text-sm font-bold text-ink">{view.name}</h3>
                      <p className="text-xs text-ink-muted">{view.dimensionsLabel}</p>
                      <p className="text-xs text-ink-muted">Diperbarui {view.updatedAtLabel}</p>
                    </div>
                    <LinkButton
                      to={`/media/designer/view?designId=${encodeURIComponent(item.id)}`}
                      variant="secondary"
                    >
                      Buka detail
                    </LinkButton>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4 text-sm text-ink-muted">
              <span>
                Halaman {filter.page} dari {totalPages} · {total} desain
              </span>
              <div className="flex gap-2">
                <Button
                  secondary
                  disabled={filter.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Sebelumnya
                </Button>
                <Button
                  secondary
                  disabled={filter.page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Berikutnya
                </Button>
              </div>
            </div>
          </>
        )}
      </section>

      <DesignTemplatesPanel />
      <DesignBatchesPanel />
    </div>
  );
}
