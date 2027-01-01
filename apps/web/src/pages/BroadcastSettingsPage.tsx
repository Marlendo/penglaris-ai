import { useState, type FormEvent } from 'react';
import { LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import {
  ANNOUNCEMENT_COLOR_OPTIONS,
  ANNOUNCEMENT_DESCRIPTION_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  ANNOUNCEMENT_TONE_CLASSES,
  EMPTY_ANNOUNCEMENT_FORM,
  announcementsApi,
  mapAnnouncementError,
  toAnnouncementDisplay,
  validateAnnouncementForm,
  type AnnouncementFieldErrors,
  type AnnouncementFormValues,
  type AnnouncementItem,
} from '../api/announcements';
import type { ApiError } from '../api/client';
import type { QueryState } from '../hooks/use-post-query';
import { useAnnouncementsQuery } from '../hooks/use-announcements-query';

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

export interface BroadcastViewProps {
  status: QueryState;
  items: AnnouncementItem[];
  error: ApiError | null;
  saving: boolean;
  actionError: string | null;
  success: string | null;
  onCreate: (payload: { title: string; description: string; color?: 'INFO' | 'WARNING' | 'ERROR' }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRetry: () => void;
  onRefresh: () => void;
}

/** Tampilan murni form + daftar; daftar tetap read-only bila aksi ditolak 403. */
export function BroadcastView({
  status,
  items,
  error,
  saving,
  actionError,
  success,
  onCreate,
  onDelete,
  onRetry,
  onRefresh,
}: BroadcastViewProps) {
  const [form, setForm] = useState<AnnouncementFormValues>(EMPTY_ANNOUNCEMENT_FORM);
  const [errors, setErrors] = useState<AnnouncementFieldErrors>({});
  const [confirmDelete, setConfirmDelete] = useState<AnnouncementItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const { errors: fieldErrors, payload } = validateAnnouncementForm(form);
    setErrors(fieldErrors);
    if (!payload) return;
    await onCreate(payload);
    setForm(EMPTY_ANNOUNCEMENT_FORM);
    setErrors({});
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await onDelete(confirmDelete.id);
      setConfirmDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Pengaturan
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Broadcast pengumuman
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-ink-muted">
            Buat, lihat, dan hapus pengumuman yang ditampilkan pada banner aplikasi.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button secondary onClick={onRefresh} disabled={status === 'loading'}>
            Segarkan
          </Button>
          <LinkButton to="/settings" variant="secondary">
            Kembali ke Pengaturan
          </LinkButton>
        </div>
      </header>

      {success && (
        <p role="status" className="text-sm font-medium text-positive">
          {success}
        </p>
      )}
      {actionError && <ErrorBox message={actionError} />}

      <form
        noValidate
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel sm:p-6"
      >
        <h2 className="text-xl font-bold tracking-tight text-ink">Buat pengumuman</h2>
        <div className="grid gap-4">
          <div>
            <label htmlFor="judul-pengumuman" className="text-sm font-semibold text-ink">
              Judul
            </label>
            <input
              id="judul-pengumuman"
              value={form.title}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, title: e.target.value }));
                setErrors((prev) => ({ ...prev, title: undefined }));
              }}
              aria-invalid={errors.title ? true : undefined}
              placeholder={`Maksimal ${ANNOUNCEMENT_TITLE_MAX} karakter`}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {errors.title && <p className="mt-1 text-xs text-danger">{errors.title}</p>}
          </div>
          <div>
            <label htmlFor="deskripsi-pengumuman" className="text-sm font-semibold text-ink">
              Deskripsi
            </label>
            <textarea
              id="deskripsi-pengumuman"
              rows={3}
              value={form.description}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, description: e.target.value }));
                setErrors((prev) => ({ ...prev, description: undefined }));
              }}
              aria-invalid={errors.description ? true : undefined}
              placeholder={`Maksimal ${ANNOUNCEMENT_DESCRIPTION_MAX} karakter`}
              className="mt-2 w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
            />
            {errors.description && <p className="mt-1 text-xs text-danger">{errors.description}</p>}
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-ink">Tampilan pesan</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {ANNOUNCEMENT_COLOR_OPTIONS.map((option) => (
              <label
                key={option.color}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-canvas px-3 text-sm text-ink"
              >
                <input
                  type="radio"
                  name="warna-pengumuman"
                  value={option.color}
                  checked={form.color === option.color}
                  onChange={() => setForm((prev) => ({ ...prev, color: option.color }))}
                />
                <span
                  aria-hidden="true"
                  className={`inline-block h-3 w-3 rounded-full border ${ANNOUNCEMENT_TONE_CLASSES[option.tone]}`}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <Button type="submit" disabled={saving} loading={saving}>
          Simpan pengumuman
        </Button>
      </form>

      <section aria-labelledby="daftar-pengumuman" className="space-y-4">
        <h2 id="daftar-pengumuman" className="text-2xl font-bold tracking-tight text-ink">
          Daftar pengumuman
        </h2>
        {status === 'loading' && <PageSkeleton />}
        {status === 'error' && (
          <ErrorBox
            message={mapAnnouncementError(error, 'Daftar pengumuman belum dapat dimuat.')}
            onRetry={onRetry}
          />
        )}
        {status === 'empty' && (
          <EmptyState
            title="Belum ada pengumuman"
            description="Pengumuman baru akan muncul di sini setelah dibuat."
          />
        )}
        {status === 'ready' && (
          <ul className="space-y-3">
            {items.map((item) => {
              const view = toAnnouncementDisplay(item);
              return (
                <li
                  key={item.id}
                  className={`space-y-2 rounded-xl border p-5 shadow-panel ${ANNOUNCEMENT_TONE_CLASSES[item.tone]}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <h3 className="text-sm font-bold">{view.title}</h3>
                      <p className="whitespace-pre-wrap break-words text-sm leading-6">
                        {view.description}
                      </p>
                      <p className="text-xs opacity-80">{view.dateLabel}</p>
                    </div>
                    <Button secondary onClick={() => setConfirmDelete(item)}>
                      Hapus
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {confirmDelete && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-pengumuman"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-pengumuman" className="text-base font-bold text-ink">
            Hapus “{confirmDelete.title}”?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Pengumuman akan dihapus dari daftar dan banner aplikasi.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={deleting} loading={deleting} onClick={handleDelete}>
              Ya, hapus
            </Button>
            <Button secondary disabled={deleting} onClick={() => setConfirmDelete(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

export function BroadcastSettingsPage() {
  const query = useAnnouncementsQuery();
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleCreate = async (payload: {
    title: string;
    description: string;
    color?: 'INFO' | 'WARNING' | 'ERROR';
  }) => {
    setActionError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await announcementsApi.create(payload);
      setSuccess('Pengumuman berhasil dibuat.');
      await query.refetch();
    } catch (err) {
      setActionError(mapAnnouncementError(err, 'Pengumuman belum dapat dibuat. Coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setActionError(null);
    setSuccess(null);
    try {
      await announcementsApi.remove(id);
      setSuccess('Pengumuman berhasil dihapus.');
      await query.refetch();
    } catch (err) {
      setActionError(mapAnnouncementError(err, 'Pengumuman belum dapat dihapus. Coba lagi.'));
    }
  };

  return (
    <BroadcastView
      status={query.status}
      items={query.items}
      error={query.error}
      saving={saving}
      actionError={actionError}
      success={success}
      onCreate={handleCreate}
      onDelete={handleDelete}
      onRetry={query.retry}
      onRefresh={() => void query.refetch()}
    />
  );
}
