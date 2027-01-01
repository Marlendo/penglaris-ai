import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Badge, LinkButton } from '../components/ui/button';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { PaletteSwatches } from '../components/brand/PaletteSwatches';
import {
  BRAND_JSON_LABELS,
  brandsApi,
  buildUpdateBrandPayload,
  mapBrandError,
  toBrandEditForm,
  validateBrandEditForm,
  type BrandEditErrors,
  type BrandEditFormValues,
  type BrandItem,
} from '../api/brands';
import { useBrandQuery } from '../hooks/use-brand-queries';
import type { QueryState } from '../hooks/use-post-query';

function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
    >
      <p>{message}</p>
      {onRetry && <Button secondary onClick={onRetry}>Coba lagi</Button>}
    </div>
  );
}

/** Pratinjau logo dari /api/files/<id>/content; id hanya di src URL, tidak sebagai teks. */
function LogoPreview({ fileId, name }: { fileId: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-line-soft bg-hover p-2 text-center text-[10px] leading-3 text-ink-muted">
        Logo belum dapat dimuat
      </div>
    );
  }
  return (
    <img
      src={`/api/files/${encodeURIComponent(fileId)}/content`}
      alt={`Logo ${name}`}
      onError={() => setFailed(true)}
      className="h-16 w-16 rounded-lg border border-line-soft object-contain"
    />
  );
}

export interface BrandDetailViewProps {
  status: QueryState;
  errorMessage: string | null;
  onRetry: () => void;
  brand: BrandItem | null;
  editing: boolean;
  onToggleEdit: () => void;
  form: BrandEditFormValues;
  fieldErrors: BrandEditErrors;
  actionError: string | null;
  success: string | null;
  busy: 'save' | 'default' | 'delete' | null;
  confirmDelete: boolean;
  onConfirmDeleteChange: (value: boolean) => void;
  onChangeForm: (form: BrandEditFormValues) => void;
  onSave: () => void;
  onSetDefault: () => void;
  onDelete: () => void;
  onAddLogoId: (id: string) => void;
  onRemoveLogoId: (index: number) => void;
}

/** Detail kit merek dalam satu halaman ber-section (identitas, suara, aset), bukan route tab terpisah. */
export function BrandDetailView({
  status,
  errorMessage,
  onRetry,
  brand,
  editing,
  onToggleEdit,
  form,
  fieldErrors,
  actionError,
  success,
  busy,
  confirmDelete,
  onConfirmDeleteChange,
  onChangeForm,
  onSave,
  onSetDefault,
  onDelete,
  onAddLogoId,
  onRemoveLogoId,
}: BrandDetailViewProps) {
  const [newLogoId, setNewLogoId] = useState('');
  const setLines = (key: 'paletteLines' | 'fontFamiliesLines' | 'preferredFormatsLines', value: string) =>
    onChangeForm({ ...form, [key]: value.split('\n') });
  const jsonField = (
    key: 'platformInstructionsJson' | 'languageProfilesJson' | 'enforcementJson' | 'assetsJson' | 'customFontsJson',
    label: string,
    hint: string,
  ) => {
    const error = typeof fieldErrors[key] === 'string' ? (fieldErrors[key] as string) : undefined;
    return (
      <div key={key}>
        <label htmlFor={`edit-${key}`} className="text-sm font-semibold text-ink">
          {label}
        </label>
        <textarea
          id={`edit-${key}`}
          rows={4}
          value={form[key]}
          onChange={(e) => onChangeForm({ ...form, [key]: e.target.value })}
          aria-invalid={error ? true : undefined}
          className="mt-2 w-full rounded-lg border border-line bg-panel p-3 font-mono text-xs text-ink"
        />
        {error ? (
          <p className="mt-1 text-xs text-danger">{error}</p>
        ) : (
          <p className="mt-1 text-xs text-ink-muted">{hint}</p>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <LinkButton to="/brands" variant="secondary">Kembali ke daftar merek</LinkButton>
      </div>

      {status === 'loading' && <PageSkeleton />}
      {status === 'error' && (
        <ErrorBox message={errorMessage || 'Kit merek belum dapat dimuat.'} onRetry={onRetry} />
      )}

      {status === 'ready' && brand && (
        <div className="space-y-8">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
            <div className="min-w-0 space-y-2">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
                Kit merek
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                  {brand.name}
                </h1>
                {brand.isDefault && <Badge tone="positive">Default</Badge>}
                {!brand.enabled && <Badge>Nonaktif</Badge>}
              </div>
              <p className="text-sm text-ink-muted">
                Dibuat {brand.createdAtLabel} · Diperbarui {brand.updatedAtLabel}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button secondary onClick={onToggleEdit}>
                {editing ? 'Batal mengubah' : 'Ubah kit merek'}
              </Button>
              {!brand.isDefault && (
                <Button secondary disabled={busy !== null} onClick={onSetDefault}>
                  Jadikan default
                </Button>
              )}
              <Button danger disabled={busy !== null} onClick={() => onConfirmDeleteChange(true)}>
                Hapus
              </Button>
            </div>
          </header>

          {success && <p role="status" className="text-sm font-medium text-positive">{success}</p>}
          {actionError && <ErrorBox message={actionError} />}

          {editing ? (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                onSave();
              }}
              className="space-y-8 rounded-xl border border-line bg-panel p-5 shadow-panel"
            >
              <section aria-labelledby="brand-edit-identity" className="space-y-4">
                <h2 id="brand-edit-identity" className="text-lg font-bold text-ink">
                  Identitas & tampilan
                </h2>
                <div className="max-w-md">
                  <label htmlFor="edit-brand-name" className="text-sm font-semibold text-ink">
                    Nama kit merek
                  </label>
                  <input
                    id="edit-brand-name"
                    value={form.name}
                    onChange={(e) => onChangeForm({ ...form, name: e.target.value })}
                    aria-invalid={fieldErrors.name ? true : undefined}
                    className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                  />
                  {fieldErrors.name && <p className="mt-1 text-xs text-danger">{fieldErrors.name}</p>}
                </div>
                <label className="inline-flex items-center gap-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={form.enabled}
                    onChange={(e) => onChangeForm({ ...form, enabled: e.target.checked })}
                    className="h-4 w-4 accent-brand"
                  />
                  Aktif digunakan
                </label>
                <div>
                  <label htmlFor="edit-brand-palette" className="text-sm font-semibold text-ink">
                    Palet warna (satu kode hex per baris)
                  </label>
                  <textarea
                    id="edit-brand-palette"
                    rows={3}
                    value={form.paletteLines.join('\n')}
                    onChange={(e) => setLines('paletteLines', e.target.value)}
                    aria-invalid={fieldErrors.paletteLines ? true : undefined}
                    className="mt-2 w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
                  />
                  {typeof fieldErrors.paletteLines === 'object' && fieldErrors.paletteLines !== null ? (
                    <p className="mt-1 text-xs text-danger">
                      {Object.values(fieldErrors.paletteLines)[0]}
                    </p>
                  ) : null}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="edit-brand-fonts" className="text-sm font-semibold text-ink">
                      Keluarga font (satu per baris)
                    </label>
                    <textarea
                      id="edit-brand-fonts"
                      rows={3}
                      value={form.fontFamiliesLines.join('\n')}
                      onChange={(e) => setLines('fontFamiliesLines', e.target.value)}
                      className="mt-2 w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-brand-formats" className="text-sm font-semibold text-ink">
                      Format yang disukai (satu per baris)
                    </label>
                    <textarea
                      id="edit-brand-formats"
                      rows={3}
                      value={form.preferredFormatsLines.join('\n')}
                      onChange={(e) => setLines('preferredFormatsLines', e.target.value)}
                      className="mt-2 w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-ink">Logo merek</p>
                  <div className="flex flex-wrap gap-3">
                    {form.logoFileIds.map((_, index) => (
                      <div key={index} className="flex flex-col items-center gap-1">
                        <LogoPreview fileId={form.logoFileIds[index]!} name={form.name} />
                        <Button secondary onClick={() => onRemoveLogoId(index)}>
                          Hapus logo
                        </Button>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      aria-label="ID berkas logo baru"
                      value={newLogoId}
                      onChange={(e) => setNewLogoId(e.target.value)}
                      placeholder="Tambah berkas logo"
                      className="h-11 w-56 rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                    />
                    <Button
                      secondary
                      onClick={() => {
                        onAddLogoId(newLogoId);
                        setNewLogoId('');
                      }}
                    >
                      Tambah logo
                    </Button>
                  </div>
                </div>
              </section>

              <section aria-labelledby="brand-edit-voice" className="space-y-4 border-t border-line-soft pt-6">
                <div>
                  <h2 id="brand-edit-voice" className="text-lg font-bold text-ink">
                    Suara & petunjuk
                  </h2>
                  <p className="mt-1 text-xs text-ink-muted">
                    Basis pengetahuan belum diproses otomatis; teks tersimpan tampil di sini.
                  </p>
                </div>
                <div className="max-w-md">
                  <label htmlFor="edit-brand-language" className="text-sm font-semibold text-ink">
                    Bahasa
                  </label>
                  <input
                    id="edit-brand-language"
                    value={form.language}
                    onChange={(e) => onChangeForm({ ...form, language: e.target.value })}
                    className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="edit-brand-instructions" className="text-sm font-semibold text-ink">
                    Petunjuk suara
                  </label>
                  <textarea
                    id="edit-brand-instructions"
                    rows={4}
                    value={form.instructions}
                    onChange={(e) => onChangeForm({ ...form, instructions: e.target.value })}
                    className="mt-2 w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
                  />
                </div>
                {jsonField('platformInstructionsJson', BRAND_JSON_LABELS.platformInstructionsJson, 'Objek JSON.')}
                {jsonField('languageProfilesJson', BRAND_JSON_LABELS.languageProfilesJson, 'Objek JSON.')}
                {jsonField('enforcementJson', BRAND_JSON_LABELS.enforcementJson, 'Objek JSON.')}
              </section>

              <section aria-labelledby="brand-edit-assets" className="space-y-4 border-t border-line-soft pt-6">
                <h2 id="brand-edit-assets" className="text-lg font-bold text-ink">
                  Aset & berkas
                </h2>
                {jsonField('assetsJson', BRAND_JSON_LABELS.assetsJson, 'Daftar JSON; setiap aset memerlukan alamat URL.')}
                {jsonField('customFontsJson', BRAND_JSON_LABELS.customFontsJson, 'Daftar JSON.')}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="edit-brand-intro" className="text-sm font-semibold text-ink">
                      Berkas pembuka
                    </label>
                    <input
                      id="edit-brand-intro"
                      value={form.introFileId}
                      onChange={(e) => onChangeForm({ ...form, introFileId: e.target.value })}
                      className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="edit-brand-outro" className="text-sm font-semibold text-ink">
                      Berkas penutup
                    </label>
                    <input
                      id="edit-brand-outro"
                      value={form.outroFileId}
                      onChange={(e) => onChangeForm({ ...form, outroFileId: e.target.value })}
                      className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                    />
                  </div>
                </div>
              </section>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={busy !== null} loading={busy === 'save'}>
                  {busy === 'save' ? 'Menyimpan…' : 'Simpan perubahan'}
                </Button>
                <Button secondary disabled={busy !== null} onClick={onToggleEdit}>
                  Batal
                </Button>
              </div>
            </form>
          ) : (
            <div className="space-y-6">
              <section aria-labelledby="brand-view-identity" className="space-y-4 rounded-xl border border-line-soft bg-panel p-5 shadow-panel">
                <h2 id="brand-view-identity" className="text-lg font-bold text-ink">
                  Identitas & tampilan
                </h2>
                {brand.logoFileIds.length > 0 && (
                  <div className="flex flex-wrap gap-3">
                    {brand.logoFileIds.map((fileId, index) => (
                      <LogoPreview key={`${index}-${fileId}`} fileId={fileId} name={brand.name} />
                    ))}
                  </div>
                )}
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-ink">Palet</p>
                  <PaletteSwatches values={brand.palette} />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-ink">Keluarga font</p>
                  {brand.fontFamilies.length ? (
                    <p className="text-sm text-ink-muted">{brand.fontFamilies.join(', ')}</p>
                  ) : (
                    <p className="text-xs text-ink-muted">Belum diatur</p>
                  )}
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-ink">Format yang disukai</p>
                  {brand.preferredFormats.length ? (
                    <p className="text-sm text-ink-muted">{brand.preferredFormats.join(', ')}</p>
                  ) : (
                    <p className="text-xs text-ink-muted">Belum diatur</p>
                  )}
                </div>
              </section>

              <section aria-labelledby="brand-view-voice" className="space-y-4 rounded-xl border border-line-soft bg-panel p-5 shadow-panel">
                <h2 id="brand-view-voice" className="text-lg font-bold text-ink">
                  Suara & petunjuk
                </h2>
                <p className="text-xs text-ink-muted">
                  Basis pengetahuan belum diproses otomatis; teks tersimpan tampil di sini.
                </p>
                <p className="text-sm text-ink-muted">
                  {brand.language ? `Bahasa: ${brand.language}` : 'Bahasa belum diatur'}
                </p>
                <p className="whitespace-pre-wrap text-sm leading-6 text-ink">
                  {brand.instructions || 'Petunjuk suara belum ditulis.'}
                </p>
                <p className="text-xs text-ink-muted">
                  {Object.keys(brand.platformInstructions ?? {}).length} petunjuk platform ·{' '}
                  {Object.keys(brand.languageProfiles ?? {}).length} profil bahasa ·{' '}
                  {Object.keys(brand.enforcement ?? {}).length} aturan penerapan tersimpan
                </p>
              </section>

              <section aria-labelledby="brand-view-assets" className="space-y-3 rounded-xl border border-line-soft bg-panel p-5 shadow-panel">
                <h2 id="brand-view-assets" className="text-lg font-bold text-ink">
                  Aset & berkas
                </h2>
                <p className="text-xs text-ink-muted">
                  {brand.assets.length} aset tersimpan · {brand.customFonts.length} font kustom ·{' '}
                  {brand.introFileId ? 'berkas pembuka tersimpan' : 'berkas pembuka belum diatur'} ·{' '}
                  {brand.outroFileId ? 'berkas penutup tersimpan' : 'berkas penutup belum diatur'}
                </p>
                {brand.assets.length > 0 && (
                  <ul className="space-y-1 text-sm text-ink-muted">
                    {brand.assets.map((asset, index) => (
                      <li key={index}>
                        {asset.caption || `Aset ${index + 1}`}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {confirmDelete && (
            <section
              role="dialog"
              aria-labelledby="konfirmasi-hapus-brand"
              className="rounded-xl border border-line bg-panel p-5 shadow-panel"
            >
              <h3 id="konfirmasi-hapus-brand" className="text-base font-bold text-ink">
                Hapus kit merek {brand.name}?
              </h3>
              <p className="mt-2 text-sm leading-6 text-ink-muted">
                Kit merek ini akan dihapus permanen dari organisasi.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button danger disabled={busy !== null} loading={busy === 'delete'} onClick={onDelete}>
                  Ya, hapus permanen
                </Button>
                <Button secondary disabled={busy !== null} onClick={() => onConfirmDeleteChange(false)}>
                  Batal
                </Button>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

export function BrandDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const query = useBrandQuery(id);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<BrandEditFormValues | null>(null);
  const [fieldErrors, setFieldErrors] = useState<BrandEditErrors>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'default' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const openEdit = () => {
    if (!query.item) return;
    setForm(toBrandEditForm(query.item));
    setFieldErrors({});
    setActionError(null);
    setSuccess(null);
    setEditing(true);
  };

  const closeEdit = () => {
    setEditing(false);
    setFieldErrors({});
  };

  const handleSave = async () => {
    if (!query.item || !form) return;
    setActionError(null);
    setSuccess(null);
    const errors = validateBrandEditForm(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    setBusy('save');
    try {
      await brandsApi.update(query.item.id, buildUpdateBrandPayload(form));
      setSuccess('Perubahan kit merek berhasil disimpan.');
      setEditing(false);
      await query.refetch();
    } catch (err) {
      setActionError(mapBrandError(err, 'Perubahan belum dapat disimpan. Coba lagi.', 'update'));
    } finally {
      setBusy(null);
    }
  };

  const handleSetDefault = async () => {
    if (!query.item) return;
    setActionError(null);
    setSuccess(null);
    setBusy('default');
    try {
      await brandsApi.setDefault(query.item.id);
      setSuccess('Kit merek sekarang menjadi default.');
      await query.refetch();
    } catch (err) {
      setActionError(mapBrandError(err, 'Kit merek belum dapat dijadikan default. Coba lagi.', 'default'));
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!query.item) return;
    setActionError(null);
    setSuccess(null);
    setBusy('delete');
    try {
      await brandsApi.remove(query.item.id);
      setConfirmDelete(false);
      navigate('/brands');
    } catch (err) {
      setActionError(mapBrandError(err, 'Kit merek belum dapat dihapus. Coba lagi.', 'delete'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <BrandDetailView
      status={query.status}
      errorMessage={query.error ? mapBrandError(query.error, 'Kit merek belum dapat dimuat.', 'read') : null}
      onRetry={query.retry}
      brand={query.item}
      editing={editing}
      onToggleEdit={editing ? closeEdit : openEdit}
      form={form ?? {
        name: '',
        enabled: true,
        language: '',
        instructions: '',
        paletteLines: [],
        fontFamiliesLines: [],
        preferredFormatsLines: [],
        logoFileIds: [],
        platformInstructionsJson: '{}',
        languageProfilesJson: '{}',
        enforcementJson: '{}',
        assetsJson: '[]',
        customFontsJson: '[]',
        introFileId: '',
        outroFileId: '',
      }}
      fieldErrors={fieldErrors}
      actionError={actionError}
      success={success}
      busy={busy}
      confirmDelete={confirmDelete}
      onConfirmDeleteChange={setConfirmDelete}
      onChangeForm={(next) => {
        setForm(next);
        setFieldErrors({});
      }}
      onSave={() => void handleSave()}
      onSetDefault={() => void handleSetDefault()}
      onDelete={() => void handleDelete()}
      onAddLogoId={(raw) => {
        const clean = raw.trim();
        if (clean && form) setForm({ ...form, logoFileIds: [...form.logoFileIds, clean] });
      }}
      onRemoveLogoId={(index) => {
        if (form) setForm({ ...form, logoFileIds: form.logoFileIds.filter((_, i) => i !== index) });
      }}
    />
  );
}
