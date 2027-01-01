import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  designPreviewSrc,
  designsApi,
  mapDesignError,
  toDesignDisplay,
  validateDesignForm,
  validateVersionName,
  type DesignFieldErrors,
  type DesignFormValues,
} from '../api/designs';
import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { DesignPreview, NO_EDITOR_COPY } from '../components/designs/DesignPreview';
import { DesignTemplateDetailPanel } from '../components/design-templates/TemplateDetailPanel';
import { useDesignDetailQuery, useDesignVersionsQuery } from '../hooks/use-design-queries';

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

export function DesignerDetailPage() {
  const [searchParams] = useSearchParams();
  const designId = searchParams.get('designId')?.trim() || null;
  const templateId = searchParams.get('templateId')?.trim() || null;
  const navigate = useNavigate();
  const detail = useDesignDetailQuery(designId);
  const versions = useDesignVersionsQuery(designId);

  const [editForm, setEditForm] = useState<DesignFormValues | null>(null);
  const [editErrors, setEditErrors] = useState<DesignFieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [versionName, setVersionName] = useState('');
  const [versionError, setVersionError] = useState<string | null>(null);
  const [savingVersion, setSavingVersion] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Rute /media/designer/view yang sama; mode template memakai ?templateId=.
  if (templateId) return <DesignTemplateDetailPanel templateId={templateId} />;

  if (!designId) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold tracking-tight text-ink">Detail desain</h1>
        <EmptyState
          title="Desain tidak ditemukan atau tidak tersedia"
          description="Tautan detail tidak menyertakan desain yang dimaksud."
          action={<LinkButton to="/media/designer">Kembali ke daftar desain</LinkButton>}
        />
      </div>
    );
  }

  const item = detail.data;
  const view = item ? toDesignDisplay(item) : null;

  const startEdit = () => {
    if (!item) return;
    setEditForm({
      name: item.name,
      width: item.width ? String(item.width) : '',
      height: item.height ? String(item.height) : '',
    });
    setEditErrors({});
    setActionError(null);
    setSuccess(null);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!item || !editForm) return;
    setActionError(null);
    setSuccess(null);
    const { errors, payload } = validateDesignForm(editForm);
    setEditErrors(errors);
    if (!payload) return;
    setSaving(true);
    try {
      await designsApi.patch(item.id, payload);
      setEditForm(null);
      setSuccess('Informasi desain berhasil diperbarui.');
      await detail.refetch();
    } catch (err) {
      setActionError(mapDesignError(err, 'Perubahan belum dapat disimpan. Coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveVersion = async () => {
    setActionError(null);
    setSuccess(null);
    const error = validateVersionName(versionName);
    setVersionError(error);
    if (error) return;
    setSavingVersion(true);
    try {
      await designsApi.createVersion(designId, versionName.trim() || undefined);
      setVersionName('');
      setSuccess('Versi baru berhasil disimpan.');
      await versions.refetch();
    } catch (err) {
      setActionError(mapDesignError(err, 'Versi belum dapat disimpan. Coba lagi.'));
    } finally {
      setSavingVersion(false);
    }
  };

  const handleDelete = async () => {
    setActionError(null);
    setDeleting(true);
    try {
      await designsApi.remove(designId);
      navigate('/media/designer', { replace: true });
    } catch (err) {
      setActionError(mapDesignError(err, 'Desain belum dapat dihapus. Coba lagi.'));
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <Link
            to="/media/designer"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
          >
            ← Kembali ke daftar desain
          </Link>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            {view?.name || 'Detail desain'}
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-ink-muted">{NO_EDITOR_COPY}</p>
        </div>
        <Badge>Dokumen desain</Badge>
      </header>

      {success && (
        <p role="status" className="text-sm font-medium text-positive">
          {success}
        </p>
      )}
      {actionError && <ErrorBox message={actionError} />}

      {detail.status === 'loading' && <PageSkeleton />}
      {detail.status === 'error' && (
        <ErrorBox
          message={mapDesignError(detail.error, 'Desain belum dapat dimuat.')}
          onRetry={detail.retry}
        />
      )}
      {detail.status === 'empty' && (
        <EmptyState
          title="Desain tidak ditemukan atau tidak tersedia"
          description="Desain mungkin telah dihapus atau tidak dapat diakses oleh organisasi ini."
          action={<LinkButton to="/media/designer">Kembali ke daftar desain</LinkButton>}
        />
      )}

      {detail.status === 'ready' && item && view && (
        <>
          <section aria-labelledby="pratinjau-detail" className="space-y-4">
            <h2 id="pratinjau-detail" className="text-xl font-bold tracking-tight text-ink">
              Pratinjau
            </h2>
            <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
              <DesignPreview src={designPreviewSrc(item)} name={view.name} large />
            </div>
          </section>

          <section aria-labelledby="metadata-detail" className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="metadata-detail" className="text-xl font-bold tracking-tight text-ink">
                Informasi desain
              </h2>
              {!editForm && <Button secondary onClick={startEdit}>Ubah informasi</Button>}
            </div>

            {editForm ? (
              <form noValidate onSubmit={handleSaveEdit} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="sm:col-span-3">
                    <label htmlFor="ubah-nama-desain" className="text-sm font-semibold text-ink">
                      Nama desain
                    </label>
                    <input
                      id="ubah-nama-desain"
                      value={editForm.name}
                      onChange={(e) => {
                        setEditForm((prev) => (prev ? { ...prev, name: e.target.value } : prev));
                        setEditErrors((prev) => ({ ...prev, name: undefined }));
                      }}
                      aria-invalid={editErrors.name ? true : undefined}
                      className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                    />
                    {editErrors.name && <p className="mt-1 text-xs text-danger">{editErrors.name}</p>}
                  </div>
                  <div>
                    <label htmlFor="ubah-lebar-desain" className="text-sm font-semibold text-ink">
                      Lebar
                    </label>
                    <input
                      id="ubah-lebar-desain"
                      inputMode="numeric"
                      value={editForm.width}
                      onChange={(e) => {
                        setEditForm((prev) => (prev ? { ...prev, width: e.target.value } : prev));
                        setEditErrors((prev) => ({ ...prev, width: undefined }));
                      }}
                      aria-invalid={editErrors.width ? true : undefined}
                      className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                    />
                    {editErrors.width && <p className="mt-1 text-xs text-danger">{editErrors.width}</p>}
                  </div>
                  <div>
                    <label htmlFor="ubah-tinggi-desain" className="text-sm font-semibold text-ink">
                      Tinggi
                    </label>
                    <input
                      id="ubah-tinggi-desain"
                      inputMode="numeric"
                      value={editForm.height}
                      onChange={(e) => {
                        setEditForm((prev) => (prev ? { ...prev, height: e.target.value } : prev));
                        setEditErrors((prev) => ({ ...prev, height: undefined }));
                      }}
                      aria-invalid={editErrors.height ? true : undefined}
                      className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                    />
                    {editErrors.height && <p className="mt-1 text-xs text-danger">{editErrors.height}</p>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Button type="submit" disabled={saving} loading={saving}>
                    Simpan perubahan
                  </Button>
                  <Button type="button" secondary disabled={saving} onClick={() => setEditForm(null)}>
                    Batal
                  </Button>
                </div>
              </form>
            ) : (
              <dl className="flex flex-wrap gap-x-10 gap-y-3 text-sm">
                <div>
                  <dt className="font-semibold text-ink">Ukuran</dt>
                  <dd className="text-ink-muted">{view.dimensionsLabel}</dd>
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
            )}
          </section>

          <section aria-labelledby="panel-versi" className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel sm:p-6">
            <h2 id="panel-versi" className="text-xl font-bold tracking-tight text-ink">
              Riwayat versi
            </h2>
            <p className="text-sm text-ink-muted">
              Simpan salinan dokumen saat ini sebagai versi baru. Pemulihan versi belum tersedia.
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1">
                <label htmlFor="nama-versi" className="text-sm font-semibold text-ink">
                  Nama versi (opsional)
                </label>
                <input
                  id="nama-versi"
                  value={versionName}
                  onChange={(e) => {
                    setVersionName(e.target.value);
                    setVersionError(null);
                  }}
                  aria-invalid={versionError ? true : undefined}
                  placeholder="Misalnya: sebelum revisi"
                  className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                />
                {versionError && <p className="mt-1 text-xs text-danger">{versionError}</p>}
              </div>
              <Button disabled={savingVersion} loading={savingVersion} onClick={handleSaveVersion}>
                Simpan versi
              </Button>
            </div>

            {versions.status === 'loading' && <PageSkeleton />}
            {versions.status === 'error' && (
              <ErrorBox
                message={mapDesignError(versions.error, 'Daftar versi belum dapat dimuat.')}
                onRetry={versions.retry}
              />
            )}
            {versions.status === 'empty' && (
              <p className="text-sm text-ink-muted">Belum ada versi tersimpan untuk desain ini.</p>
            )}
            {versions.status === 'ready' && versions.data && (
              <ul className="divide-y divide-line-soft">
                {versions.data.map((version, index) => (
                  <li key={`${version.name}-${version.dateLabel}-${index}`} className="flex flex-wrap items-center gap-3 py-3">
                    {version.previewSrc && (
                      <img
                        src={version.previewSrc}
                        alt={`Pratinjau ${version.name}`}
                        className="h-12 w-12 rounded border border-line object-contain"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-ink">{version.name}</p>
                      <p className="text-xs text-ink-muted">
                        {version.dateLabel} · {version.dimensionsLabel}
                      </p>
                    </div>
                    {!version.hasPreview && (
                      <span className="text-xs text-ink-muted">Belum ada pratinjau</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="hapus-desain" className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel sm:p-6">
            <h2 id="hapus-desain" className="text-lg font-bold tracking-tight text-ink">
              Hapus desain
            </h2>
            {confirmDelete ? (
              <div role="dialog" aria-labelledby="konfirmasi-hapus-desain" className="space-y-3">
                <p id="konfirmasi-hapus-desain" className="text-sm leading-6 text-ink-muted">
                  Hapus desain “{view.name}”? Desain akan dihapus dari daftar organisasi.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button danger disabled={deleting} loading={deleting} onClick={handleDelete}>
                    Ya, hapus desain
                  </Button>
                  <Button secondary disabled={deleting} onClick={() => setConfirmDelete(false)}>
                    Batal
                  </Button>
                </div>
              </div>
            ) : (
              <Button secondary onClick={() => setConfirmDelete(true)}>
                Hapus desain
              </Button>
            )}
          </section>
        </>
      )}
    </div>
  );
}
