import { useState } from 'react';
import { AiSettingsTabs } from '../components/ai/AiSettingsTabs';
import { Button } from '../components/ui/form/button';
import { EmptyState } from '../components/ui/empty-state';
import { PageSkeleton } from '../components/States';
import {
  mapPromptError,
  promptLibraryApi,
  toPromptLibraryDisplay,
  validatePromptForm,
  type PromptLibraryDisplay,
} from '../api/prompts';
import { usePromptLibraryQuery } from '../hooks/use-prompt-queries';
import type { QueryState } from '../hooks/use-post-query';

export interface PromptLibraryViewProps {
  status: QueryState;
  errorMessage: string | null;
  onRetry: () => void;
  items: readonly PromptLibraryDisplay[];
  form: { key: string; content: string };
  fieldErrors: { key?: string; content?: string };
  actionError: string | null;
  success: string | null;
  busy: 'save' | 'delete' | null;
  confirmId: string | null;
  onChangeForm: (form: { key: string; content: string }) => void;
  onSave: () => void;
  onConfirmDelete: (id: string | null) => void;
  onDelete: () => void;
}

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

/** Tampilan murni pustaka prompt org; id item hanya untuk aksi hapus. */
export function PromptLibraryView({
  status,
  errorMessage,
  onRetry,
  items,
  form,
  fieldErrors,
  actionError,
  success,
  busy,
  confirmId,
  onChangeForm,
  onSave,
  onConfirmDelete,
  onDelete,
}: PromptLibraryViewProps) {
  return (
    <div className="space-y-8">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Pengaturan AI
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Pustaka prompt
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">
          Simpan teks prompt yang dapat dipakai ulang untuk organisasi ini.
        </p>
      </header>
      <AiSettingsTabs />

      <section aria-labelledby="prompt-library-form" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h2 id="prompt-library-form" className="text-lg font-bold text-ink">
          Tambah item pustaka
        </h2>
        <div className="mt-4 space-y-4">
          <div className="max-w-md">
            <label htmlFor="library-title" className="text-sm font-semibold text-ink">
              Judul
            </label>
            <input
              id="library-title"
              value={form.key}
              onChange={(e) => onChangeForm({ ...form, key: e.target.value })}
              aria-invalid={fieldErrors.key ? true : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {fieldErrors.key && <p className="mt-1 text-xs text-danger">{fieldErrors.key}</p>}
          </div>
          <div>
            <label htmlFor="library-content" className="text-sm font-semibold text-ink">
              Isi prompt
            </label>
            <textarea
              id="library-content"
              rows={5}
              value={form.content}
              onChange={(e) => onChangeForm({ ...form, content: e.target.value })}
              aria-invalid={fieldErrors.content ? true : undefined}
              className="mt-2 w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
            />
            {fieldErrors.content && <p className="mt-1 text-xs text-danger">{fieldErrors.content}</p>}
          </div>
          {success && <p role="status" className="text-sm font-medium text-positive">{success}</p>}
          {actionError && <ErrorBox message={actionError} />}
          <Button disabled={busy !== null} loading={busy === 'save'} onClick={onSave}>
            {busy === 'save' ? 'Menyimpan…' : 'Simpan item'}
          </Button>
        </div>
      </section>

      <section aria-labelledby="prompt-library-list" className="space-y-4">
        <h2 id="prompt-library-list" className="text-2xl font-bold tracking-tight text-ink">
          Daftar pustaka
        </h2>
        {status === 'loading' && <PageSkeleton />}
        {status === 'error' && (
          <ErrorBox
            message={errorMessage || 'Pustaka prompt belum dapat dimuat.'}
            onRetry={onRetry}
          />
        )}
        {status === 'empty' && (
          <EmptyState
            title="Belum ada item pustaka"
            description="Simpan prompt yang sering dipakai agar mudah diakses kembali."
          />
        )}
        {status === 'ready' && items.length > 0 && (
          <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
            {items.map((view) => (
              <li key={view.id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-sm font-bold text-ink">{view.title}</h3>
                  <p className="text-sm leading-6 text-ink-muted">{view.excerpt}</p>
                  <p className="text-xs text-ink-muted">Dibuat {view.createdAtLabel}</p>
                </div>
                <Button secondary disabled={busy !== null} onClick={() => onConfirmDelete(view.id)}>
                  Hapus
                </Button>
              </li>
            ))}
          </ul>
        )}
        {confirmId && (
          <section
            role="dialog"
            aria-labelledby="konfirmasi-hapus-library"
            className="rounded-xl border border-line bg-panel p-5 shadow-panel"
          >
            <h3 id="konfirmasi-hapus-library" className="text-base font-bold text-ink">
              Hapus item {items.find((i) => i.id === confirmId)?.title}?
            </h3>
            <p className="mt-2 text-sm leading-6 text-ink-muted">
              Item ini akan dihapus dari pustaka prompt organisasi.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button danger disabled={busy !== null} loading={busy === 'delete'} onClick={onDelete}>
                Ya, hapus item
              </Button>
              <Button secondary disabled={busy !== null} onClick={() => onConfirmDelete(null)}>
                Batal
              </Button>
            </div>
          </section>
        )}
      </section>
    </div>
  );
}

export function PromptLibraryPage() {
  const query = usePromptLibraryQuery();
  const [form, setForm] = useState({ key: '', content: '' });
  const [fieldErrors, setFieldErrors] = useState<{ key?: string; content?: string }>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const handleSave = async () => {
    setActionError(null);
    setSuccess(null);
    const errors = validatePromptForm(form.key, form.content);
    setFieldErrors(errors);
    if (errors.key || errors.content) return;
    setBusy('save');
    try {
      await promptLibraryApi.create(form.key.trim(), form.content);
      setForm({ key: '', content: '' });
      setSuccess('Item berhasil disimpan.');
      await query.refetch();
    } catch (err) {
      setActionError(mapPromptError(err, 'Item belum dapat disimpan. Coba lagi.'));
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!confirmId) return;
    setActionError(null);
    setSuccess(null);
    setBusy('delete');
    try {
      await promptLibraryApi.remove(confirmId);
      setConfirmId(null);
      setSuccess('Item berhasil dihapus.');
      await query.refetch();
    } catch (err) {
      setActionError(mapPromptError(err, 'Item belum dapat dihapus. Coba lagi.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <PromptLibraryView
      status={query.status}
      errorMessage={query.error ? mapPromptError(query.error, 'Pustaka prompt belum dapat dimuat.') : null}
      onRetry={query.retry}
      items={query.items.map(toPromptLibraryDisplay)}
      form={form}
      fieldErrors={fieldErrors}
      actionError={actionError}
      success={success}
      busy={busy}
      confirmId={confirmId}
      onChangeForm={(next) => {
        setForm(next);
        setFieldErrors({});
      }}
      onSave={() => void handleSave()}
      onConfirmDelete={setConfirmId}
      onDelete={() => void handleDelete()}
    />
  );
}
