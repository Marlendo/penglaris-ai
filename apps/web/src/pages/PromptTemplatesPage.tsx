import { useState } from 'react';
import { AiSettingsTabs } from '../components/ai/AiSettingsTabs';
import { Button } from '../components/ui/form/button';
import { EmptyState } from '../components/ui/empty-state';
import { PageSkeleton } from '../components/States';
import {
  mapPromptError,
  promptTemplatesApi,
  toPromptTemplateDisplay,
  validatePromptForm,
  type PromptTemplateDisplay,
} from '../api/prompts';
import { usePromptTemplatesQuery } from '../hooks/use-prompt-queries';
import type { QueryState } from '../hooks/use-post-query';

export interface PromptTemplatesViewProps {
  status: QueryState;
  errorMessage: string | null;
  onRetry: () => void;
  items: readonly PromptTemplateDisplay[];
  form: { key: string; content: string };
  fieldErrors: { key?: string; content?: string };
  actionError: string | null;
  success: string | null;
  busy: 'save' | 'delete' | null;
  confirmKey: string | null;
  onChangeForm: (form: { key: string; content: string }) => void;
  onSave: () => void;
  onEdit: (key: string) => void;
  onConfirmDelete: (key: string | null) => void;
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

/** Tampilan murni template prompt org (tanpa daftar template sistem global). */
export function PromptTemplatesView({
  status,
  errorMessage,
  onRetry,
  items,
  form,
  fieldErrors,
  actionError,
  success,
  busy,
  confirmKey,
  onChangeForm,
  onSave,
  onEdit,
  onConfirmDelete,
  onDelete,
}: PromptTemplatesViewProps) {
  return (
    <div className="space-y-8">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Pengaturan AI
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Template prompt
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">
          Simpan template prompt milik organisasi. Isi dengan kunci yang sama akan memperbarui
          template yang tersimpan.
        </p>
      </header>
      <AiSettingsTabs />

      <section aria-labelledby="prompt-template-form" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h2 id="prompt-template-form" className="text-lg font-bold text-ink">
          Buat atau ubah template
        </h2>
        <div className="mt-4 space-y-4">
          <div className="max-w-md">
            <label htmlFor="template-key" className="text-sm font-semibold text-ink">
              Kunci template
            </label>
            <input
              id="template-key"
              value={form.key}
              onChange={(e) => onChangeForm({ ...form, key: e.target.value })}
              aria-invalid={fieldErrors.key ? true : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {fieldErrors.key && <p className="mt-1 text-xs text-danger">{fieldErrors.key}</p>}
          </div>
          <div>
            <label htmlFor="template-content" className="text-sm font-semibold text-ink">
              Isi template
            </label>
            <textarea
              id="template-content"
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
            {busy === 'save' ? 'Menyimpan…' : 'Simpan template'}
          </Button>
        </div>
      </section>

      <section aria-labelledby="prompt-template-list" className="space-y-4">
        <h2 id="prompt-template-list" className="text-2xl font-bold tracking-tight text-ink">
          Template organisasi
        </h2>
        {status === 'loading' && <PageSkeleton />}
        {status === 'error' && (
          <ErrorBox
            message={errorMessage || 'Daftar template belum dapat dimuat.'}
            onRetry={onRetry}
          />
        )}
        {status === 'empty' && (
          <EmptyState
            title="Belum ada template organisasi"
            description="Simpan template pertama di atas untuk mulai mengelola prompt organisasi."
          />
        )}
        {status === 'ready' && items.length > 0 && (
          <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
            {items.map((view) => (
              <li key={view.key} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-sm font-bold text-ink">{view.key}</h3>
                  <p className="text-sm leading-6 text-ink-muted">{view.excerpt}</p>
                  <p className="text-xs text-ink-muted">Diperbarui {view.updatedAtLabel}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button secondary onClick={() => onEdit(view.key)}>
                    Muat untuk ubah
                  </Button>
                  <Button secondary disabled={busy !== null} onClick={() => onConfirmDelete(view.key)}>
                    Hapus
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {confirmKey && (
          <section
            role="dialog"
            aria-labelledby="konfirmasi-hapus-template"
            className="rounded-xl border border-line bg-panel p-5 shadow-panel"
          >
            <h3 id="konfirmasi-hapus-template" className="text-base font-bold text-ink">
              Hapus template {confirmKey}?
            </h3>
            <p className="mt-2 text-sm leading-6 text-ink-muted">
              Template milik organisasi ini akan dihapus.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button danger disabled={busy !== null} loading={busy === 'delete'} onClick={onDelete}>
                Ya, hapus template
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

export function PromptTemplatesPage() {
  const query = usePromptTemplatesQuery();
  const [form, setForm] = useState({ key: '', content: '' });
  const [fieldErrors, setFieldErrors] = useState<{ key?: string; content?: string }>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);

  const handleSave = async () => {
    setActionError(null);
    setSuccess(null);
    const errors = validatePromptForm(form.key, form.content);
    setFieldErrors(errors);
    if (errors.key || errors.content) return;
    setBusy('save');
    try {
      await promptTemplatesApi.upsert(form.key.trim(), form.content);
      setSuccess('Template berhasil disimpan.');
      await query.refetch();
    } catch (err) {
      setActionError(mapPromptError(err, 'Template belum dapat disimpan. Coba lagi.'));
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!confirmKey) return;
    setActionError(null);
    setSuccess(null);
    setBusy('delete');
    try {
      await promptTemplatesApi.remove(confirmKey);
      setConfirmKey(null);
      setSuccess('Template berhasil dihapus.');
      await query.refetch();
    } catch (err) {
      setActionError(mapPromptError(err, 'Template belum dapat dihapus. Coba lagi.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <PromptTemplatesView
      status={query.status}
      errorMessage={query.error ? mapPromptError(query.error, 'Daftar template belum dapat dimuat.') : null}
      onRetry={query.retry}
      items={query.items.map(toPromptTemplateDisplay)}
      form={form}
      fieldErrors={fieldErrors}
      actionError={actionError}
      success={success}
      busy={busy}
      confirmKey={confirmKey}
      onChangeForm={(next) => {
        setForm(next);
        setFieldErrors({});
      }}
      onSave={() => void handleSave()}
      onEdit={(key) => {
        const full = query.items.find((t) => t.key === key);
        setForm({ key: full?.key || '', content: full?.content || '' });
        setFieldErrors({});
        setActionError(null);
        setSuccess(null);
      }}
      onConfirmDelete={setConfirmKey}
      onDelete={() => void handleDelete()}
    />
  );
}
