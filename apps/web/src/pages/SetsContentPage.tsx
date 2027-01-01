import { useState } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import {
  mapSetsError,
  SET_CONTENT_MAX,
  SET_NAME_MAX,
  setsApi,
  TAG_COLOR_PRESETS,
  tagsApi,
  toSetDisplay,
  toTagDisplay,
  validateSetForm,
  validateTagName,
  type PostSet,
  type SetFormValues,
  type Tag,
} from '../api/sets';
import { Badge } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { Input } from '../components/ui/form/input';
import { PageSkeleton } from '../components/States';
import { useSetsQuery, useTagsQuery } from '../hooks/use-sets-queries';

const EMPTY_SET: SetFormValues = { name: '', content: '' };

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

function SetsSection() {
  const query = useSetsQuery();
  const form = useForm<SetFormValues>({ defaultValues: EMPTY_SET });
  const [editing, setEditing] = useState<PostSet | null>(null);
  const [saving, setSaving] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PostSet | null>(null);
  const [deleting, setDeleting] = useState(false);

  const startEdit = (set: PostSet) => {
    setEditing(set);
    form.reset({ name: set.name, content: set.content });
    setContentError(null);
    setActionError(null);
    setSuccess(null);
  };

  const cancelForm = () => {
    setEditing(null);
    form.reset(EMPTY_SET);
    setContentError(null);
    setActionError(null);
  };

  const onSubmit: SubmitHandler<SetFormValues> = async (values) => {
    setActionError(null);
    setSuccess(null);
    form.clearErrors();
    const { errors, payload } = validateSetForm(values);
    for (const [field, message] of Object.entries(errors)) {
      if (field === 'content') setContentError(message || null);
      else if (message) form.setError(field as 'name', { message });
    }
    if (!payload) return;

    setSaving(true);
    try {
      if (editing) {
        // PUT /sets membawa id di body; id tidak pernah dirender.
        await setsApi.update(editing.id, payload);
        setSuccess('Set berhasil diperbarui.');
      } else {
        await setsApi.create(payload);
        setSuccess('Set berhasil dibuat.');
      }
      cancelForm();
      await query.refetch();
    } catch (err) {
      setActionError(mapSetsError(err, 'Set belum dapat disimpan. Coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setActionError(null);
    setSuccess(null);
    setDeleting(true);
    try {
      await setsApi.remove(confirmDelete.id);
      setConfirmDelete(null);
      setSuccess('Set berhasil dihapus.');
      await query.refetch();
    } catch (err) {
      setActionError(mapSetsError(err, 'Set belum dapat dihapus. Coba lagi.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section aria-labelledby="bagian-set" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="bagian-set" className="text-2xl font-bold tracking-tight text-ink">
            Set postingan
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Template teks yang dapat dipakai ulang saat menyusun postingan.
          </p>
        </div>
        {query.status !== 'loading' && !editing && (
          <Button onClick={() => form.reset(EMPTY_SET)}>Buat set</Button>
        )}
      </div>

      {success && (
        <p role="status" className="text-sm font-medium text-positive">
          {success}
        </p>
      )}
      {actionError && <ErrorBox message={actionError} />}

      {query.status !== 'loading' && (
        <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h3 className="text-base font-bold text-ink">
            {editing ? `Ubah set: ${editing.name}` : 'Set baru'}
          </h3>
          <FormProvider {...form}>
            <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="mt-4 space-y-4">
              <Input
                name="name"
                label="Nama set"
                placeholder={`Maksimal ${SET_NAME_MAX} karakter`}
              />
              <div className="flex flex-col gap-1">
                <label htmlFor="isi-set" className="text-sm font-medium text-ink">
                  Isi set
                </label>
                <textarea
                  id="isi-set"
                  {...form.register('content', {
                    onChange: () => setContentError(null),
                  })}
                  rows={4}
                  placeholder={`Teks template, maksimal ${SET_CONTENT_MAX} karakter`}
                  aria-invalid={contentError ? true : undefined}
                  className="w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
                />
                {contentError && <p className="text-xs text-danger">{contentError}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" loading={saving} disabled={saving}>
                  {editing ? 'Simpan perubahan' : 'Simpan set'}
                </Button>
                {editing && (
                  <Button type="button" secondary disabled={saving} onClick={cancelForm}>
                    Batal
                  </Button>
                )}
                {saving && (
                  <span role="status" className="text-sm text-ink-muted">
                    Sedang menyimpan…
                  </span>
                )}
              </div>
            </form>
          </FormProvider>
        </div>
      )}

      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <ErrorBox
          message={query.error?.message || 'Daftar set belum dapat dimuat.'}
          onRetry={query.retry}
        />
      )}
      {query.status === 'empty' && (
        <EmptyState
          title="Belum ada set postingan"
          description="Buat set pertama agar templat teks tersedia saat menyusun postingan."
          action={<Button onClick={() => form.reset(EMPTY_SET)}>Buat set</Button>}
        />
      )}
      {query.status === 'ready' && (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
          {query.items.map((set) => {
            const view = toSetDisplay(set);
            return (
              <li
                key={set.id}
                className="flex flex-wrap items-start justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-sm font-bold text-ink">{view.name}</h3>
                  <p className="line-clamp-2 text-sm leading-6 text-ink-muted">
                    {view.summary}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button secondary onClick={() => startEdit(set)}>Ubah</Button>
                  <Button secondary onClick={() => setConfirmDelete(set)}>Hapus</Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {confirmDelete && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-set"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-set" className="text-base font-bold text-ink">
            Hapus set “{confirmDelete.name}”?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Template ini akan dihapus dari daftar set organisasi.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger loading={deleting} disabled={deleting} onClick={handleDelete}>
              Ya, hapus set
            </Button>
            <Button secondary disabled={deleting} onClick={() => setConfirmDelete(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </section>
  );
}

function TagsSection() {
  const query = useTagsQuery();
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(TAG_COLOR_PRESETS[0]);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Tag | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleCreate = async () => {
    setActionError(null);
    setSuccess(null);
    const error = validateTagName(name);
    setFieldError(error);
    if (error) return;
    setSaving(true);
    try {
      await tagsApi.create({ name: name.trim(), color });
      setName('');
      setColor(TAG_COLOR_PRESETS[0]);
      setSuccess('Tag berhasil dibuat.');
      await query.refetch();
    } catch (err) {
      setActionError(mapSetsError(err, 'Tag belum dapat dibuat. Coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setActionError(null);
    setSuccess(null);
    setDeleting(true);
    try {
      await tagsApi.remove(confirmDelete.id);
      setConfirmDelete(null);
      setSuccess('Tag berhasil dihapus.');
      await query.refetch();
    } catch (err) {
      setActionError(mapSetsError(err, 'Tag belum dapat dihapus. Coba lagi.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section aria-labelledby="bagian-tag" className="space-y-5">
      <div>
        <h2 id="bagian-tag" className="text-2xl font-bold tracking-tight text-ink">
          Tag
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          Label warna untuk mengelompokkan postingan.
        </p>
      </div>

      <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h3 className="text-base font-bold text-ink">Buat tag</h3>
        <div className="mt-4 flex flex-col gap-4">
          <div className="max-w-md">
            <label htmlFor="nama-tag" className="text-sm font-semibold text-ink">
              Nama tag
            </label>
            <input
              id="nama-tag"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (fieldError) setFieldError(null);
              }}
              aria-invalid={fieldError ? true : undefined}
              placeholder="Maksimal 80 karakter"
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {fieldError && <p className="mt-1 text-xs text-danger">{fieldError}</p>}
          </div>
          <fieldset>
            <legend className="text-sm font-semibold text-ink">Warna tag</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {TAG_COLOR_PRESETS.map((preset) => (
                <label
                  key={preset}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-2 py-1.5 text-xs text-ink"
                >
                  <input
                    type="radio"
                    name="tag-color"
                    value={preset}
                    checked={color === preset}
                    onChange={() => setColor(preset)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className="inline-block h-5 w-5 rounded-full border border-line"
                    style={{ backgroundColor: preset }}
                  />
                  <span>{color === preset ? 'Dipilih' : 'Pilih'}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={saving} loading={saving} onClick={handleCreate}>
              Simpan tag
            </Button>
            {success && (
              <p role="status" className="text-sm font-medium text-positive">
                {success}
              </p>
            )}
          </div>
          {actionError && <ErrorBox message={actionError} />}
        </div>
      </div>

      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <ErrorBox
          message={query.error?.message || 'Daftar tag belum dapat dimuat.'}
          onRetry={query.retry}
        />
      )}
      {query.status === 'empty' && (
        <EmptyState
          title="Belum ada tag"
          description="Buat tag pertama untuk memberi label pada postingan."
        />
      )}
      {query.status === 'ready' && (
        <ul className="flex flex-wrap gap-3">
          {query.items.map((tag) => {
            const view = toTagDisplay(tag);
            return (
              <li
                key={tag.id}
                className="inline-flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-2 text-sm"
              >
                <span
                  aria-hidden="true"
                  className={[
                    'inline-block h-3 w-3 rounded-full border border-line',
                    view.color ? '' : 'bg-soft',
                  ].join(' ')}
                  {...(view.color ? { style: { backgroundColor: view.color } } : {})}
                />
                <span className="font-semibold text-ink">{view.name}</span>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(tag)}
                  className="text-xs font-semibold text-ink-muted hover:text-ink hover:underline"
                >
                  Hapus
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {confirmDelete && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-tag"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-tag" className="text-base font-bold text-ink">
            Hapus tag “{confirmDelete.name}”?
          </h3>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger loading={deleting} disabled={deleting} onClick={handleDelete}>
              Ya, hapus tag
            </Button>
            <Button secondary disabled={deleting} onClick={() => setConfirmDelete(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </section>
  );
}

export function SetsContentPage() {
  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Konten
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Set postingan & tag
        </h1>
        <div className="flex flex-wrap items-center gap-3 text-sm text-ink-muted">
          <Badge>Template</Badge>
          <span>Kelola templat teks dan label untuk postingan organisasi.</span>
        </div>
      </header>

      <SetsSection />
      <TagsSection />
    </div>
  );
}
