import { useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '../components/ui/button';
import { Button } from '../components/ui/form/button';
import { EmptyState } from '../components/ui/empty-state';
import { PageSkeleton } from '../components/States';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import type { IntegrationDisplay } from '../api/integrations';
import {
  EMPTY_SIGNATURE_FORM,
  SIGNATURE_MAX_CHARS,
  SIGNATURES_HONEST_COPY,
  buildSignatureBody,
  mapSignatureError,
  signaturesApi,
  validateSignatureForm,
  type SignatureFieldErrors,
  type SignatureFormValues,
  type SignatureItem,
} from '../api/signatures';
import {
  useAutoSignaturesQuery,
  useDefaultSignatureQuery,
  useSignatureChannelsQuery,
  useSignaturePicturesQuery,
  useSignaturesQuery,
} from '../hooks/use-signatures-queries';
import type { QueryState } from '../hooks/use-post-query';

interface SelectOption {
  id: string;
  label: string;
}

export interface SignaturesViewProps {
  listStatus: QueryState;
  listError: string | null;
  onListRetry: () => void;
  signatures: readonly SignatureItem[];
  defaultStatus: QueryState;
  defaultError: string | null;
  onDefaultRetry: () => void;
  defaultSignature: SignatureItem | null;
  autoStatus: QueryState;
  autoError: string | null;
  onAutoRetry: () => void;
  autoSignatures: readonly SignatureItem[];
  channelOptions: readonly IntegrationDisplay[];
  channelsStatus: QueryState;
  pictureOptions: readonly SelectOption[];
  picturesStatus: QueryState;
  form: SignatureFormValues;
  errors: SignatureFieldErrors;
  busy: boolean;
  actionError: string | null;
  actionSuccess: string | null;
  editingId: string | null;
  onFormChange: (form: SignatureFormValues) => void;
  onStartEdit: (item: SignatureItem) => void;
  onCancelEdit: () => void;
  onSave: () => void;
  confirmDeleteId: string | null;
  onConfirmDeleteChange: (id: string | null) => void;
  onDelete: () => void;
}

/** Tampilan murni: `content` selalu teks React biasa, tidak pernah HTML. */
export function SignaturesView({
  listStatus, listError, onListRetry, signatures,
  defaultStatus, defaultError, onDefaultRetry, defaultSignature,
  autoStatus, autoError, onAutoRetry, autoSignatures,
  channelOptions, channelsStatus, pictureOptions, picturesStatus,
  form, errors, busy, actionError, actionSuccess, editingId,
  onFormChange, onStartEdit, onCancelEdit, onSave,
  confirmDeleteId, onConfirmDeleteChange, onDelete,
}: SignaturesViewProps) {
  const labelOfChannel = (id: string) =>
    channelOptions.find((c) => c.id === id)?.label || 'Channel';
  const confirmItem = signatures.find((s) => s.id === confirmDeleteId);

  const toggleChannel = (id: string) => {
    const next = form.channels.includes(id)
      ? form.channels.filter((c) => c !== id)
      : [...form.channels, id];
    onFormChange({ ...form, channels: next });
  };

  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">Pengaturan</p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">Tanda tangan</h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{SIGNATURES_HONEST_COPY}</p>
        <Link to="/settings" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline">
          ← Pengaturan akun & organisasi
        </Link>
      </header>

      <section aria-labelledby="penanda-signature" className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h2 id="penanda-signature" className="text-lg font-bold tracking-tight text-ink">
            Tanda tangan utama
          </h2>
          {defaultStatus === 'loading' && <PageSkeleton />}
          {defaultStatus === 'error' && <SettingsErrorBox message={defaultError} onRetry={onDefaultRetry} />}
          {defaultStatus === 'empty' && (
            <p className="text-sm text-ink-muted">Belum ada tanda tangan yang ditandai otomatis.</p>
          )}
          {defaultStatus === 'ready' && defaultSignature && (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold text-ink">{defaultSignature.displayName}</p>
                <Badge tone="positive">Otomatis ditambahkan</Badge>
              </div>
              <p className="text-xs text-ink-muted">{defaultSignature.contentPreview}</p>
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h2 className="text-lg font-bold tracking-tight text-ink">Daftar tanda tangan otomatis</h2>
          {autoStatus === 'loading' && <PageSkeleton />}
          {autoStatus === 'error' && <SettingsErrorBox message={autoError} onRetry={onAutoRetry} />}
          {autoStatus === 'empty' && (
            <p className="text-sm text-ink-muted">Belum ada tanda tangan otomatis.</p>
          )}
          {autoStatus === 'ready' && autoSignatures.length > 0 && (
            <ul className="space-y-2">
              {autoSignatures.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-soft px-3 py-2">
                  <span className="text-sm font-semibold text-ink">{item.displayName}</span>
                  <span className="text-xs text-ink-muted">
                    {item.channels.length
                      ? item.channels.map(labelOfChannel).join(', ')
                      : 'Semua channel'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {actionSuccess && <p role="status" className="text-sm font-medium text-positive">{actionSuccess}</p>}
      {actionError && <SettingsErrorBox message={actionError} />}

      <section aria-labelledby="daftar-signature" className="space-y-4">
        <h2 id="daftar-signature" className="text-2xl font-bold tracking-tight text-ink">
          Tanda tangan tersimpan
        </h2>
        {listStatus === 'loading' && <PageSkeleton />}
        {listStatus === 'error' && <SettingsErrorBox message={listError} onRetry={onListRetry} />}
        {listStatus === 'empty' && (
          <EmptyState
            title="Belum ada tanda tangan"
            description="Buat tanda tangan pertama menggunakan formulir di bawah."
          />
        )}
        {listStatus === 'ready' && signatures.length > 0 && (
          <ul className="space-y-4">
            {signatures.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-ink">{item.displayName}</h3>
                    {item.autoAdd && <Badge tone="positive">Otomatis ditambahkan</Badge>}
                    {item.usageCount > 0 && (
                      <Badge>Dipakai {item.usageCount} kali</Badge>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink-muted">
                    {item.contentPreview}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {item.picturePath ? 'Gambar terlampir · ' : ''}
                    Diperbarui {item.updatedAtLabel}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button secondary disabled={busy} onClick={() => onStartEdit(item)}>Ubah</Button>
                  <Button secondary disabled={busy} onClick={() => onConfirmDeleteChange(item.id)}>
                    Hapus
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="form-signature" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h2 id="form-signature" className="text-lg font-bold tracking-tight text-ink">
          {editingId ? 'Ubah tanda tangan' : 'Buat tanda tangan'}
        </h2>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            onSave();
          }}
          className="mt-4 space-y-4"
        >
          <div className="max-w-md">
            <label htmlFor="signature-name" className="text-sm font-semibold text-ink">
              Nama (opsional)
            </label>
            <input
              id="signature-name"
              value={form.name}
              onChange={(e) => onFormChange({ ...form, name: e.target.value })}
              aria-invalid={errors.name ? true : undefined}
              placeholder="Tanda tangan tanpa nama"
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {errors.name && <p className="mt-1 text-xs text-danger">{errors.name}</p>}
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="signature-content" className="text-sm font-semibold text-ink">
                Konten (teks biasa)
              </label>
              <span className="text-xs text-ink-muted">
                {form.content.length.toLocaleString('id-ID')} / {SIGNATURE_MAX_CHARS.toLocaleString('id-ID')} karakter
              </span>
            </div>
            <textarea
              id="signature-content"
              rows={5}
              value={form.content}
              onChange={(e) => onFormChange({ ...form, content: e.target.value })}
              aria-invalid={errors.content ? true : undefined}
              placeholder="Tulis teks tanda tangan apa adanya"
              className="mt-2 w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
            />
            {errors.content ? (
              <p className="mt-1 text-xs text-danger">{errors.content}</p>
            ) : (
              <p className="mt-1 text-xs text-ink-muted">Konten disimpan sebagai teks apa adanya, bukan HTML.</p>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={form.autoAdd}
              onChange={(e) => onFormChange({ ...form, autoAdd: e.target.checked })}
              className="h-4 w-4 accent-brand"
            />
            Tandai sebagai otomatis ditambahkan
          </label>

          <div className="space-y-2">
            <p className="text-sm font-semibold text-ink">Channel (opsional)</p>
            {channelsStatus === 'loading' && (
              <p role="status" className="text-xs text-ink-muted">Memuat daftar channel…</p>
            )}
            {channelsStatus === 'error' && (
              <SettingsErrorBox message="Daftar channel belum dapat dimuat. Coba muat ulang halaman ini." />
            )}
            {channelsStatus === 'empty' && (
              <p className="text-xs text-ink-muted">Belum ada channel tersedia untuk dipilih. Tanpa pilihan, tanda tangan berlaku untuk semua channel.</p>
            )}
            {channelsStatus === 'ready' && channelOptions.length > 0 && (
              <>
                <div className="flex flex-wrap gap-3">
                  {channelOptions.map((channel) => (
                    <label key={channel.id} className="inline-flex items-center gap-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        checked={form.channels.includes(channel.id)}
                        onChange={() => toggleChannel(channel.id)}
                        className="h-4 w-4 accent-brand"
                      />
                      {channel.label}
                    </label>
                  ))}
                </div>
                {errors.channels && <p className="text-xs text-danger">{errors.channels}</p>}
              </>
            )}
          </div>

          <div className="max-w-md space-y-1">
            <label htmlFor="signature-picture" className="text-sm font-semibold text-ink">
              Gambar (opsional)
            </label>
            {picturesStatus === 'ready' && pictureOptions.length > 0 ? (
              <select
                id="signature-picture"
                value={form.pictureId}
                onChange={(e) => onFormChange({ ...form, pictureId: e.target.value })}
                aria-invalid={errors.pictureId ? true : undefined}
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              >
                <option value="">Tanpa gambar</option>
                {pictureOptions.map((picture) => (
                  <option key={picture.id} value={picture.id}>{picture.label}</option>
                ))}
              </select>
            ) : (
              <p className="text-xs text-ink-muted">
                {picturesStatus === 'error'
                  ? 'Daftar gambar belum dapat dimuat. Coba muat ulang halaman ini.'
                  : picturesStatus === 'loading'
                    ? 'Memuat daftar gambar…'
                    : 'Belum ada gambar di pustaka media yang dapat dipilih.'}
              </p>
            )}
            {errors.pictureId && <p className="text-xs text-danger">{errors.pictureId}</p>}
          </div>

          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy} loading={busy}>
              {busy ? 'Menyimpan…' : editingId ? 'Simpan perubahan' : 'Simpan tanda tangan'}
            </Button>
            {editingId && (
              <Button type="button" secondary disabled={busy} onClick={onCancelEdit}>
                Batal
              </Button>
            )}
          </div>
        </form>
      </section>

      {confirmItem && (
        <section role="dialog" aria-labelledby="konfirmasi-hapus-signature" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h3 id="konfirmasi-hapus-signature" className="text-base font-bold text-ink">
            Hapus tanda tangan {confirmItem.displayName}?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Tanda tangan akan dihapus dari daftar organisasi.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={busy} loading={busy} onClick={onDelete}>
              Ya, hapus tanda tangan
            </Button>
            <Button secondary disabled={busy} onClick={() => onConfirmDeleteChange(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

export function SignaturesPage() {
  const list = useSignaturesQuery();
  const def = useDefaultSignatureQuery();
  const auto = useAutoSignaturesQuery();
  const channels = useSignatureChannelsQuery();
  const pictures = useSignaturePicturesQuery();

  const [form, setForm] = useState<SignatureFormValues>(EMPTY_SIGNATURE_FORM);
  const [errors, setErrors] = useState<SignatureFieldErrors>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const refetchAll = async () => {
    await Promise.all([list.refetch(), def.refetch(), auto.refetch()]);
  };

  const handleSave = () => {
    const nextErrors = validateSignatureForm(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setActionError(null);
    setActionSuccess(null);
    setBusy(true);
    void (async () => {
      try {
        const body = buildSignatureBody(form);
        if (editingId) await signaturesApi.update(editingId, body);
        else await signaturesApi.create(body);
        setForm(EMPTY_SIGNATURE_FORM);
        setEditingId(null);
        setActionSuccess('Tanda tangan berhasil disimpan.');
        await refetchAll();
      } catch (err) {
        setActionError(mapSignatureError(err, 'Tanda tangan belum dapat disimpan. Coba lagi.'));
      } finally {
        setBusy(false);
      }
    })();
  };

  const handleDelete = () => {
    if (!confirmDeleteId) return;
    setActionError(null);
    setActionSuccess(null);
    setBusy(true);
    void (async () => {
      try {
        await signaturesApi.remove(confirmDeleteId);
        setConfirmDeleteId(null);
        if (editingId === confirmDeleteId) {
          setEditingId(null);
          setForm(EMPTY_SIGNATURE_FORM);
        }
        setActionSuccess('Tanda tangan berhasil dihapus.');
        await refetchAll();
      } catch (err) {
        setActionError(mapSignatureError(err, 'Tanda tangan belum dapat dihapus. Coba lagi.'));
      } finally {
        setBusy(false);
      }
    })();
  };

  return (
    <SignaturesView
      listStatus={list.status}
      listError={list.error ? mapSignatureError(list.error, 'Daftar tanda tangan belum dapat dimuat.') : null}
      onListRetry={list.retry}
      signatures={list.data}
      defaultStatus={def.status}
      defaultError={def.error ? mapSignatureError(def.error, 'Tanda tangan utama belum dapat dimuat.') : null}
      onDefaultRetry={def.retry}
      defaultSignature={def.data}
      autoStatus={auto.status}
      autoError={auto.error ? mapSignatureError(auto.error, 'Daftar tanda tangan otomatis belum dapat dimuat.') : null}
      onAutoRetry={auto.retry}
      autoSignatures={auto.data}
      channelOptions={channels.data}
      channelsStatus={channels.status}
      pictureOptions={pictures.data.map((p) => ({ id: p.id, label: p.name }))}
      picturesStatus={pictures.status}
      form={form}
      errors={errors}
      busy={busy}
      actionError={actionError}
      actionSuccess={actionSuccess}
      editingId={editingId}
      onFormChange={(next) => { setForm(next); setErrors({}); }}
      onStartEdit={(item) => {
        setEditingId(item.id);
        setActionError(null);
        setActionSuccess(null);
        setErrors({});
        setForm({
          name: item.name || '',
          content: item.content,
          autoAdd: item.autoAdd,
          channels: item.channels,
          pictureId: item.pictureId || '',
        });
      }}
      onCancelEdit={() => { setEditingId(null); setForm(EMPTY_SIGNATURE_FORM); setErrors({}); }}
      onSave={handleSave}
      confirmDeleteId={confirmDeleteId}
      onConfirmDeleteChange={setConfirmDeleteId}
      onDelete={handleDelete}
    />
  );
}
