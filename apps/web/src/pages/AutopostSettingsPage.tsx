import { useMemo, useState, type FormEvent } from 'react';
import { LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { Badge } from '../components/ui/button';
import {
  AUTOPOST_NOT_RUNNING_COPY,
  AUTOPOST_OPTION_LABELS,
  AUTOPOST_TITLE_MAX,
  AUTOPOST_URL_MAX,
  EMPTY_AUTOPOST_FORM,
  autopostApi,
  buildAutopostPayload,
  mapAutopostError,
  toAutopostDisplay,
  validateAutopostForm,
  type AutopostFieldErrors,
  type AutopostFormValues,
  type AutopostItem,
} from '../api/autopost';
import { useAutopostQuery } from '../hooks/use-autopost-query';
import { useIntegrationQuery } from '../hooks/use-integration-query';

const OPTION_KEYS = [
  'onSlot',
  'syncLast',
  'addPicture',
  'generateContent',
] as const satisfies ReadonlyArray<keyof typeof AUTOPOST_OPTION_LABELS>;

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

export function AutopostSettingsPage() {
  const query = useAutopostQuery();
  const channels = useIntegrationQuery();
  const channelLabels = useMemo(
    () => new Map(channels.channels.map((c) => [c.id, c.label])),
    [channels.channels],
  );

  const [form, setForm] = useState<AutopostFormValues>(EMPTY_AUTOPOST_FORM);
  const [errors, setErrors] = useState<AutopostFieldErrors>({});
  const [editing, setEditing] = useState<AutopostItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<AutopostItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AutopostItem | null>(null);
  const [busy, setBusy] = useState(false);

  const startEdit = (item: AutopostItem) => {
    setEditing(item);
    setForm({
      title: item.title,
      url: item.url,
      onSlot: item.onSlot,
      syncLast: item.syncLast,
      addPicture: item.addPicture,
      generateContent: item.generateContent,
      active: item.active,
      selectedChannelIds: item.integrations,
    });
    setErrors({});
    setActionError(null);
    setSuccess(null);
  };

  const cancelForm = () => {
    setEditing(null);
    setForm(EMPTY_AUTOPOST_FORM);
    setErrors({});
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setSuccess(null);
    const { errors: fieldErrors, payload } = validateAutopostForm(form);
    setErrors(fieldErrors);
    if (!payload) return;
    const body = buildAutopostPayload(form);
    if (!body) return;

    setSaving(true);
    try {
      if (editing) {
        // PATCH parsial: tidak mengirim lastUrl (server-managed).
        await autopostApi.patch(editing.id, body);
        setSuccess('Pengaturan autopost berhasil diperbarui.');
      } else {
        await autopostApi.create(body);
        setSuccess('Pengaturan autopost berhasil disimpan.');
      }
      cancelForm();
      await query.refetch();
    } catch (err) {
      const message = mapAutopostError(
        err,
        'Pengaturan autopost belum dapat disimpan. Coba lagi.',
        'url',
      );
      if (err instanceof Error && 'status' in err && (err as { status?: number }).status === 400) {
        setErrors((prev) => ({ ...prev, url: message }));
      } else {
        setActionError(message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async () => {
    if (!confirmToggle) return;
    setActionError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await autopostApi.setActive(confirmToggle.id, !confirmToggle.active);
      setSuccess(
        confirmToggle.active
          ? `Status ${confirmToggle.title} disimpan sebagai nonaktif.`
          : `Status ${confirmToggle.title} disimpan sebagai aktif.`,
      );
      setConfirmToggle(null);
      await query.refetch();
    } catch (err) {
      setActionError(mapAutopostError(err, 'Status belum dapat disimpan. Coba lagi.'));
      setConfirmToggle(null);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setActionError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await autopostApi.remove(confirmDelete.id);
      if (editing?.id === confirmDelete.id) cancelForm();
      setConfirmDelete(null);
      setSuccess(`Autopost ${confirmDelete.title} berhasil dihapus.`);
      await query.refetch();
    } catch (err) {
      setActionError(mapAutopostError(err, 'Autopost belum dapat dihapus. Coba lagi.'));
      setConfirmDelete(null);
    } finally {
      setBusy(false);
    }
  };

  const focusForm = () => {
    document.getElementById('judul-autopost')?.focus();
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Pengaturan
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Otomatisasi feed
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-ink-muted">
            Simpan pengaturan sumber feed dan channel untuk organisasi Anda.
          </p>
        </div>
        <Badge>Pengaturan</Badge>
      </header>

      <div
        role="note"
        className="rounded-xl border border-line bg-brand-tint p-4 text-sm leading-6 text-brand-ink sm:p-5"
      >
        {AUTOPOST_NOT_RUNNING_COPY}
      </div>

      {success && (
        <p role="status" className="text-sm font-medium text-positive">
          {success}
        </p>
      )}
      {actionError && <ErrorBox message={actionError} />}

      <form
        noValidate
        onSubmit={handleSubmit}
        className="space-y-5 rounded-xl border border-line bg-panel p-5 shadow-panel sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold tracking-tight text-ink">
            {editing ? `Ubah: ${editing.title}` : 'Tambah otomatisasi feed'}
          </h2>
          {editing && (
            <Button type="button" secondary onClick={cancelForm} disabled={saving}>
              Batal ubah
            </Button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="judul-autopost" className="text-sm font-semibold text-ink">
              Judul
            </label>
            <input
              id="judul-autopost"
              value={form.title}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, title: e.target.value }));
                setErrors((prev) => ({ ...prev, title: undefined }));
              }}
              aria-invalid={errors.title ? true : undefined}
              placeholder={`Maksimal ${AUTOPOST_TITLE_MAX} karakter`}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {errors.title && <p className="mt-1 text-xs text-danger">{errors.title}</p>}
          </div>
          <div>
            <label htmlFor="url-autopost" className="text-sm font-semibold text-ink">
              URL feed
            </label>
            <input
              id="url-autopost"
              type="url"
              value={form.url}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, url: e.target.value }));
                setErrors((prev) => ({ ...prev, url: undefined }));
              }}
              aria-invalid={errors.url ? true : undefined}
              placeholder="https://contoh.com/feed.xml"
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {errors.url ? (
              <p className="mt-1 text-xs text-danger">{errors.url}</p>
            ) : (
              <p className="mt-1 text-xs text-ink-muted">
                HTTPS publik, maksimal {AUTOPOST_URL_MAX} karakter, tanpa nama pengguna atau kata sandi.
              </p>
            )}
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-ink">Channel terkait</legend>
          {channels.status === 'loading' && (
            <div role="status" className="h-10 w-full max-w-xs animate-pulse rounded bg-soft" />
          )}
          {channels.status === 'error' && (
            <ErrorBox
              message={channels.error?.message || 'Daftar channel belum dapat dimuat.'}
              onRetry={channels.retry}
            />
          )}
          {channels.status === 'empty' && (
            <div className="space-y-2 rounded-lg border border-line bg-soft p-4 text-sm text-ink-muted">
              <p>Belum ada channel pada organisasi ini.</p>
              <LinkButton to="/settings/channels" variant="secondary">
                Kelola channel
              </LinkButton>
            </div>
          )}
          {channels.status === 'ready' && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {channels.channels.map((channel) => (
                <label
                  key={channel.id}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-canvas px-3 text-sm text-ink"
                >
                  <input
                    type="checkbox"
                    checked={form.selectedChannelIds.includes(channel.id)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...form.selectedChannelIds, channel.id]
                        : form.selectedChannelIds.filter((id) => id !== channel.id);
                      setForm((prev) => ({ ...prev, selectedChannelIds: next }));
                      setErrors((prev) => ({ ...prev, channels: undefined }));
                    }}
                  />
                  <span className="font-medium">{channel.label}</span>
                </label>
              ))}
            </div>
          )}
          {errors.channels && <p className="text-xs text-danger">{errors.channels}</p>}
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-ink">Opsi tersimpan</legend>
          <p className="text-xs text-ink-muted">
            Pilihan ini hanya disimpan sebagai konfigurasi; belum memicu pemrosesan feed.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {OPTION_KEYS.map((key) => (
              <label key={key} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={form[key]}
                  onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.checked }))}
                />
                <span>{AUTOPOST_OPTION_LABELS[key]}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            checked={form.active}
            onChange={(e) => setForm((prev) => ({ ...prev, active: e.target.checked }))}
          />
          <span>Simpan sebagai aktif</span>
        </label>
        <p className="text-xs text-ink-muted">
          Menandai aktif hanya menyimpan status; pengambilan konten belum berjalan.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={saving} loading={saving}>
            {editing ? 'Simpan perubahan' : 'Simpan pengaturan'}
          </Button>
          {saving && (
            <span role="status" className="text-sm text-ink-muted">
              Sedang menyimpan…
            </span>
          )}
        </div>
      </form>

      <section aria-labelledby="daftar-autopost" className="space-y-4">
        <h2 id="daftar-autopost" className="text-2xl font-bold tracking-tight text-ink">
          Daftar otomatisasi feed
        </h2>
        {query.status === 'loading' && <PageSkeleton />}
        {query.status === 'error' && (
          <ErrorBox
            message={mapAutopostError(query.error, 'Daftar autopost belum dapat dimuat.')}
            onRetry={query.retry}
          />
        )}
        {query.status === 'empty' && (
          <EmptyState
            title="Belum ada otomatisasi feed"
            description="Simpan pengaturan sumber feed pertama untuk organisasi ini."
            action={<Button onClick={focusForm}>Tambah otomatisasi feed</Button>}
          />
        )}
        {query.status === 'ready' && (
          <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
            {query.items.map((item) => {
              const view = toAutopostDisplay(item, channelLabels);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-start justify-between gap-4 px-5 py-4"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-ink">{view.title}</h3>
                      <Badge>{view.activeLabel}</Badge>
                    </div>
                    <p className="break-all text-xs text-ink-muted">Sumber: {view.hostLabel}</p>
                    <p className="text-xs leading-5 text-ink-muted">
                      Channel: {view.channelLabels.join(', ')}
                    </p>
                    <p className="text-xs text-ink-muted">Dibuat {view.createdAtLabel}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button secondary onClick={() => startEdit(item)}>Ubah</Button>
                    <Button
                      secondary
                      disabled={busy}
                      onClick={() => setConfirmToggle(item)}
                    >
                      {item.active ? 'Nonaktifkan' : 'Aktifkan'}
                    </Button>
                    <Button secondary onClick={() => setConfirmDelete(item)}>Hapus</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {(confirmToggle || confirmDelete) && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-autopost"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-autopost" className="text-base font-bold text-ink">
            {confirmToggle
              ? `${confirmToggle.active ? 'Nonaktifkan' : 'Aktifkan'} “${confirmToggle.title}”?`
              : `Hapus “${confirmDelete?.title}”?`}
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            {confirmToggle
              ? 'Hanya status yang disimpan. Pengambilan konten terjadwal belum berjalan.'
              : 'Pengaturan ini akan dihapus dari daftar organisasi.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              danger={Boolean(confirmDelete)}
              disabled={busy}
              loading={busy}
              onClick={confirmToggle ? handleToggle : handleDelete}
            >
              {confirmToggle
                ? confirmToggle.active
                  ? 'Ya, simpan nonaktif'
                  : 'Ya, simpan aktif'
                : 'Ya, hapus'}
            </Button>
            <Button
              secondary
              disabled={busy}
              onClick={() => {
                setConfirmToggle(null);
                setConfirmDelete(null);
              }}
            >
              Batal
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
