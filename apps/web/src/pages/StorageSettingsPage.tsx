import { useState } from 'react';
import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import {
  EMPTY_STORAGE_CREATE_FORM,
  EMPTY_STORAGE_FORM,
  STORAGE_ACTIVE_COPY,
  buildCreateStoragePayload,
  buildUpdateStoragePayload,
  mapStorageError,
  storageSettingsApi,
  toStorageConfigDisplay,
  validateStorageCreateForm,
  validateStorageUpdateForm,
  type CredentialEntry,
  type StorageAdapter,
  type StorageConfigItem,
  type StorageCreateFormValues,
  type StorageFieldErrors,
  type StorageFormValues,
} from '../api/storage-settings';
import type { FolderDisplay } from '../api/folders';
import type { QueryState } from '../hooks/use-post-query';
import { useFolderQuery } from '../hooks/use-folder-query';
import { useStorageAdaptersQuery, useStorageConfigsQuery } from '../hooks/use-storage-queries';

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

export interface StorageSettingsViewProps {
  status: QueryState;
  errorMessage: string | null;
  onRetry: () => void;
  adapters: readonly StorageAdapter[];
  configs: readonly StorageConfigItem[];
  folders: readonly FolderDisplay[];
  folderStatus: QueryState;
  onFolderRetry: () => void;
  createForm: StorageCreateFormValues;
  createErrors: StorageFieldErrors;
  createBusy: boolean;
  createError: string | null;
  createSuccess: string | null;
  onCreateFormChange: (form: StorageCreateFormValues) => void;
  onCreate: () => void;
  editingId: string | null;
  editForm: StorageFormValues;
  editErrors: StorageFieldErrors;
  editBusy: boolean;
  onEditFormChange: (form: StorageFormValues) => void;
  onStartEdit: (item: StorageConfigItem) => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  confirmDeleteId: string | null;
  deleteBusy: boolean;
  onConfirmDeleteChange: (id: string | null) => void;
  onDelete: () => void;
  folderSelection: Record<string, string>;
  folderErrors: Record<string, string>;
  folderBusyId: string | null;
  onFolderSelectionChange: (id: string, folderId: string) => void;
  onSaveDefaultFolder: (item: StorageConfigItem) => void;
  actionError: string | null;
  actionSuccess: string | null;
}

function CommonFields({
  form,
  errors,
  onChange,
  idPrefix,
}: {
  form: StorageFormValues;
  errors: StorageFieldErrors;
  onChange: (form: StorageFormValues) => void;
  idPrefix: string;
}) {
  const setCredential = (index: number, patch: Partial<CredentialEntry>) => {
    const next = form.credentials.map((entry, i) => (i === index ? { ...entry, ...patch } : entry));
    onChange({ ...form, credentials: next });
  };
  const set = (key: keyof StorageFormValues, value: string) => onChange({ ...form, [key]: value });

  return (
    <div className="space-y-4">
      <div className="max-w-md">
        <label htmlFor={`${idPrefix}-name`} className="text-sm font-semibold text-ink">
          Nama konfigurasi
        </label>
        <input
          id={`${idPrefix}-name`}
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          aria-invalid={errors.name ? true : undefined}
          className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
        />
        {errors.name && <p className="mt-1 text-xs text-danger">{errors.name}</p>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${idPrefix}-region`} className="text-sm font-semibold text-ink">
            Wilayah (opsional)
          </label>
          <input
            id={`${idPrefix}-region`}
            value={form.region}
            onChange={(e) => set('region', e.target.value)}
            aria-invalid={errors.region ? true : undefined}
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
          {errors.region && <p className="mt-1 text-xs text-danger">{errors.region}</p>}
        </div>
        <div>
          <label htmlFor={`${idPrefix}-bucket`} className="text-sm font-semibold text-ink">
            Bucket (opsional)
          </label>
          <input
            id={`${idPrefix}-bucket`}
            value={form.bucket}
            onChange={(e) => set('bucket', e.target.value)}
            aria-invalid={errors.bucket ? true : undefined}
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
          {errors.bucket && <p className="mt-1 text-xs text-danger">{errors.bucket}</p>}
        </div>
        <div>
          <label htmlFor={`${idPrefix}-endpoint`} className="text-sm font-semibold text-ink">
            Alamat tujuan (opsional)
          </label>
          <input
            id={`${idPrefix}-endpoint`}
            value={form.endpoint}
            onChange={(e) => set('endpoint', e.target.value)}
            aria-invalid={errors.endpoint ? true : undefined}
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
          {errors.endpoint && <p className="mt-1 text-xs text-danger">{errors.endpoint}</p>}
        </div>
        <div>
          <label htmlFor={`${idPrefix}-publicUrl`} className="text-sm font-semibold text-ink">
            Alamat publik (opsional)
          </label>
          <input
            id={`${idPrefix}-publicUrl`}
            value={form.publicUrl}
            onChange={(e) => set('publicUrl', e.target.value)}
            aria-invalid={errors.publicUrl ? true : undefined}
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
          {errors.publicUrl && <p className="mt-1 text-xs text-danger">{errors.publicUrl}</p>}
        </div>
        <div>
          <label htmlFor={`${idPrefix}-quota`} className="text-sm font-semibold text-ink">
            Batas penyimpanan dalam byte (opsional)
          </label>
          <input
            id={`${idPrefix}-quota`}
            value={form.quotaBytes}
            onChange={(e) => set('quotaBytes', e.target.value)}
            aria-invalid={errors.quotaBytes ? true : undefined}
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
          {errors.quotaBytes && <p className="mt-1 text-xs text-danger">{errors.quotaBytes}</p>}
        </div>
        <div>
          <label htmlFor={`${idPrefix}-version`} className="text-sm font-semibold text-ink">
            Versi (opsional, misalnya v1)
          </label>
          <input
            id={`${idPrefix}-version`}
            value={form.version}
            onChange={(e) => set('version', e.target.value)}
            aria-invalid={errors.version ? true : undefined}
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
          {errors.version && <p className="mt-1 text-xs text-danger">{errors.version}</p>}
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-semibold text-ink">Kredensial</p>
        <p className="text-xs text-ink-muted">
          Masukkan pasangan nama dan nilai rahasia. Nilai tidak pernah ditampilkan kembali setelah disimpan.
        </p>
        {form.credentials.map((entry, index) => (
          <div key={index} className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label={`Nama kredensial ${index + 1}`}
                value={entry.key}
                onChange={(e) => setCredential(index, { key: e.target.value })}
                placeholder="Nama kredensial"
                className="h-11 w-48 rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              />
              <input
                aria-label={`Nilai kredensial ${index + 1}`}
                type="password"
                autoComplete="new-password"
                value={entry.value}
                onChange={(e) => setCredential(index, { value: e.target.value })}
                placeholder="Nilai rahasia"
                aria-invalid={errors.credentials?.[index] ? true : undefined}
                className="h-11 w-64 rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              />
              <Button
                secondary
                onClick={() => onChange({ ...form, credentials: form.credentials.filter((_, i) => i !== index) })}
              >
                Hapus kredensial
              </Button>
            </div>
            {errors.credentials?.[index] && (
              <p className="text-xs text-danger">{errors.credentials[index]}</p>
            )}
          </div>
        ))}
        <Button secondary onClick={() => onChange({ ...form, credentials: [...form.credentials, { key: '', value: '' }] })}>
          Tambah kredensial
        </Button>
      </div>
    </div>
  );
}

/** Tampilan murni: metadata config tanpa id/fingerprint/credential dirender. */
export function StorageSettingsView({
  status,
  errorMessage,
  onRetry,
  adapters,
  configs,
  folders,
  folderStatus,
  onFolderRetry,
  createForm,
  createErrors,
  createBusy,
  createError,
  createSuccess,
  onCreateFormChange,
  onCreate,
  editingId,
  editForm,
  editErrors,
  editBusy,
  onEditFormChange,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  confirmDeleteId,
  deleteBusy,
  onConfirmDeleteChange,
  onDelete,
  folderSelection,
  folderErrors,
  folderBusyId,
  onFolderSelectionChange,
  onSaveDefaultFolder,
  actionError,
  actionSuccess,
}: StorageSettingsViewProps) {
  const confirmConfig = configs.find((c) => c.id === confirmDeleteId);

  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Pengaturan
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Penyimpanan
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{STORAGE_ACTIVE_COPY}</p>
        <div className="flex flex-wrap gap-2 pt-2">
          <LinkButton to="/settings/storage/providers" variant="secondary">
            Lihat penyedia penyimpanan
          </LinkButton>
          <LinkButton to="/settings/storage/audit" variant="secondary">
            Catatan aktivitas penyimpanan
          </LinkButton>
        </div>
      </header>

      {actionSuccess && <p role="status" className="text-sm font-medium text-positive">{actionSuccess}</p>}
      {actionError && <ErrorBox message={actionError} />}

      <section aria-labelledby="storage-list" className="space-y-4">
        <h2 id="storage-list" className="text-2xl font-bold tracking-tight text-ink">
          Konfigurasi penyimpanan
        </h2>
        {status === 'loading' && <PageSkeleton />}
        {status === 'error' && (
          <ErrorBox message={errorMessage || 'Daftar konfigurasi belum dapat dimuat.'} onRetry={onRetry} />
        )}
        {status === 'empty' && (
          <EmptyState
            title="Belum ada konfigurasi penyimpanan"
            description="Tambahkan konfigurasi penyimpanan di bawah untuk menyiapkan tujuan lain."
          />
        )}
        {status === 'ready' && configs.length > 0 && (
          <ul className="space-y-4">
            {configs.map((item, index) => {
              const display = toStorageConfigDisplay(item, adapters);
              const isEditing = editingId === item.id;
              return (
                <li
                  key={item.id}
                  className="space-y-4 rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-ink">{display.name}</h3>
                        <Badge tone={display.mounted ? 'positive' : 'brand'}>
                          {display.mounted ? 'Terpasang' : 'Belum terpasang'}
                        </Badge>
                      </div>
                      <p className="text-sm text-ink-muted">{display.typeLabel}</p>
                      <p className="text-xs text-ink-muted">
                        {display.hasCredentials ? 'Kredensial tersimpan' : 'Belum ada kredensial'}
                        {display.region ? ` · Wilayah: ${display.region}` : ''}
                        {display.bucket ? ` · Bucket: ${display.bucket}` : ''}
                        {' · '}Diperbarui {display.updatedAtLabel}
                      </p>
                    </div>
                    {item.canManage && !isEditing && (
                      <div className="flex flex-wrap gap-2">
                        <Button secondary onClick={() => onStartEdit(item)}>Ubah</Button>
                        <Button secondary onClick={() => onConfirmDeleteChange(item.id)}>Hapus</Button>
                      </div>
                    )}
                  </div>

                  {isEditing && (
                    <form
                      noValidate
                      onSubmit={(e) => {
                        e.preventDefault();
                        onSaveEdit();
                      }}
                      className="space-y-4 border-t border-line-soft pt-4"
                    >
                      <p className="text-sm font-semibold text-ink">Ubah konfigurasi</p>
                      <p className="text-xs text-ink-muted">
                        Kosongkan kredensial untuk mempertahankan kredensial yang tersimpan.
                      </p>
                      <CommonFields
                        form={editForm}
                        errors={editErrors}
                        onChange={onEditFormChange}
                        idPrefix="storage-edit"
                      />
                      <div className="flex flex-wrap gap-3">
                        <Button type="submit" disabled={editBusy} loading={editBusy}>
                          {editBusy ? 'Menyimpan…' : 'Simpan perubahan'}
                        </Button>
                        <Button secondary disabled={editBusy} onClick={onCancelEdit}>Batal</Button>
                      </div>
                    </form>
                  )}

                  {item.canManage ? (
                    <div className="space-y-2 border-t border-line-soft pt-4">
                      {folderStatus === 'error' && (
                        <ErrorBox message="Daftar folder belum dapat dimuat." onRetry={onFolderRetry} />
                      )}
                      <label htmlFor={`folder-default-${index}`} className="text-sm font-semibold text-ink">
                        Folder default
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          id={`folder-default-${index}`}
                          value={folderSelection[item.id] ?? item.defaultFolderId ?? ''}
                          onChange={(e) => onFolderSelectionChange(item.id, e.target.value)}
                          aria-invalid={folderErrors[item.id] ? true : undefined}
                          className="h-11 min-w-56 rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                        >
                          <option value="">Pilih folder…</option>
                          {folders.map((folder) => (
                            <option key={folder.id} value={folder.id}>
                              {folder.name}
                            </option>
                          ))}
                        </select>
                        <Button
                          secondary
                          disabled={folderBusyId === item.id}
                          loading={folderBusyId === item.id}
                          onClick={() => onSaveDefaultFolder(item)}
                        >
                          Simpan folder default
                        </Button>
                      </div>
                      {folderErrors[item.id] && (
                        <p className="text-xs text-danger">{folderErrors[item.id]}</p>
                      )}
                      {folderStatus === 'empty' && (
                        <p className="text-xs text-ink-muted">
                          Belum ada folder. Buat folder di halaman Media terlebih dahulu.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="border-t border-line-soft pt-4 text-xs text-ink-muted">
                      Simpan konfigurasi lokal terlebih dahulu untuk mengubahnya atau menetapkan folder default.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="storage-create" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h2 id="storage-create" className="text-lg font-bold tracking-tight text-ink">
          Tambah konfigurasi penyimpanan
        </h2>
        <div className="mt-4 space-y-4">
          <div className="max-w-md">
            <label htmlFor="storage-type" className="text-sm font-semibold text-ink">
              Jenis penyimpanan
            </label>
            <select
              id="storage-type"
              value={createForm.type}
              onChange={(e) => onCreateFormChange({ ...createForm, type: e.target.value })}
              aria-invalid={createErrors.type ? true : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            >
              {adapters.map((adapter) => (
                <option key={adapter.type} value={adapter.type}>
                  {adapter.label}
                </option>
              ))}
            </select>
            {createErrors.type && <p className="mt-1 text-xs text-danger">{createErrors.type}</p>}
          </div>
          <CommonFields
            form={createForm}
            errors={createErrors}
            onChange={(next) => onCreateFormChange({ ...createForm, ...next })}
            idPrefix="storage-create"
          />
          {createSuccess && <p role="status" className="text-sm font-medium text-positive">{createSuccess}</p>}
          {createError && <ErrorBox message={createError} />}
          <Button disabled={createBusy} loading={createBusy} onClick={onCreate}>
            {createBusy ? 'Menyimpan…' : 'Simpan konfigurasi'}
          </Button>
        </div>
      </section>

      {confirmConfig && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-storage"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-storage" className="text-base font-bold text-ink">
            Hapus konfigurasi {toStorageConfigDisplay(confirmConfig, adapters).name}?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Konfigurasi ini akan dihapus dari organisasi. Penyimpanan lokal dan penyimpanan yang
            masih terpasang tidak dapat dihapus.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={deleteBusy} loading={deleteBusy} onClick={onDelete}>
              Ya, hapus konfigurasi
            </Button>
            <Button secondary disabled={deleteBusy} onClick={() => onConfirmDeleteChange(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

export function StorageSettingsPage() {
  const adaptersQuery = useStorageAdaptersQuery();
  const configsQuery = useStorageConfigsQuery();
  const foldersQuery = useFolderQuery();

  const [createForm, setCreateForm] = useState<StorageCreateFormValues>(EMPTY_STORAGE_CREATE_FORM);
  const [createErrors, setCreateErrors] = useState<StorageFieldErrors>({});
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<StorageFormValues>(EMPTY_STORAGE_FORM);
  const [editErrors, setEditErrors] = useState<StorageFieldErrors>({});
  const [editBusy, setEditBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [folderSelection, setFolderSelection] = useState<Record<string, string>>({});
  const [folderErrors, setFolderErrors] = useState<Record<string, string>>({});
  const [folderBusyId, setFolderBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const adapterTypes = adaptersQuery.items.map((a) => a.type);

  const handleCreate = async () => {
    setCreateError(null);
    setCreateSuccess(null);
    const errors = validateStorageCreateForm(createForm, adapterTypes);
    setCreateErrors(errors);
    if (Object.keys(errors).length) return;
    setCreateBusy(true);
    try {
      const created = await storageSettingsApi.create(buildCreateStoragePayload(createForm));
      setCreateForm(EMPTY_STORAGE_CREATE_FORM);
      setCreateSuccess(`${created?.name || createForm.name.trim()} berhasil disimpan.`);
      await configsQuery.refetch();
    } catch (err) {
      setCreateError(mapStorageError(err, 'Konfigurasi belum dapat disimpan. Coba lagi.', 'create'));
    } finally {
      setCreateBusy(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingId) return;
    setActionError(null);
    setActionSuccess(null);
    const errors = validateStorageUpdateForm(editForm);
    setEditErrors(errors);
    if (Object.keys(errors).length) return;
    setEditBusy(true);
    try {
      const updated = await storageSettingsApi.update(editingId, buildUpdateStoragePayload(editForm));
      setEditingId(null);
      setActionSuccess(`${updated?.name || editForm.name.trim()} berhasil diperbarui.`);
      await configsQuery.refetch();
    } catch (err) {
      setActionError(mapStorageError(err, 'Perubahan belum dapat disimpan. Coba lagi.', 'update'));
    } finally {
      setEditBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDeleteId) return;
    setActionError(null);
    setActionSuccess(null);
    setDeleteBusy(true);
    try {
      await storageSettingsApi.remove(confirmDeleteId);
      setConfirmDeleteId(null);
      setActionSuccess('Konfigurasi penyimpanan berhasil dihapus.');
      await configsQuery.refetch();
    } catch (err) {
      setActionError(mapStorageError(err, 'Konfigurasi belum dapat dihapus. Coba lagi.', 'delete'));
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleSaveDefaultFolder = async (item: StorageConfigItem) => {
    const folderId = folderSelection[item.id] ?? item.defaultFolderId ?? '';
    setActionError(null);
    setActionSuccess(null);
    if (!folderId) {
      setFolderErrors((prev) => ({ ...prev, [item.id]: 'Pilih folder default terlebih dahulu.' }));
      return;
    }
    setFolderErrors((prev) => ({ ...prev, [item.id]: '' }));
    setFolderBusyId(item.id);
    try {
      await storageSettingsApi.setDefaultFolder(item.id, folderId);
      setActionSuccess('Folder default berhasil disimpan.');
      await configsQuery.refetch();
    } catch (err) {
      setActionError(mapStorageError(err, 'Folder default belum dapat disimpan. Coba lagi.', 'folder'));
    } finally {
      setFolderBusyId(null);
    }
  };

  return (
    <StorageSettingsView
      status={configsQuery.status}
      errorMessage={configsQuery.error ? mapStorageError(configsQuery.error, 'Daftar konfigurasi belum dapat dimuat.', 'read') : null}
      onRetry={configsQuery.retry}
      adapters={adaptersQuery.items}
      configs={configsQuery.items}
      folders={foldersQuery.folders}
      folderStatus={foldersQuery.status}
      onFolderRetry={foldersQuery.retry}
      createForm={createForm}
      createErrors={createErrors}
      createBusy={createBusy}
      createError={createError}
      createSuccess={createSuccess}
      onCreateFormChange={(next) => {
        setCreateForm(next);
        setCreateErrors({});
      }}
      onCreate={() => void handleCreate()}
      editingId={editingId}
      editForm={editForm}
      editErrors={editErrors}
      editBusy={editBusy}
      onEditFormChange={(next) => {
        setEditForm(next);
        setEditErrors({});
      }}
      onStartEdit={(item) => {
        setEditingId(item.id);
        setEditForm({
          name: item.name,
          region: item.region ?? '',
          bucket: item.bucket ?? '',
          endpoint: item.endpoint ?? '',
          publicUrl: item.publicUrl ?? '',
          quotaBytes: item.quotaBytes === null ? '' : String(item.quotaBytes),
          version: item.version ?? '',
          credentials: [],
        });
        setEditErrors({});
        setActionError(null);
        setActionSuccess(null);
      }}
      onCancelEdit={() => {
        setEditingId(null);
        setEditErrors({});
      }}
      onSaveEdit={() => void handleSaveEdit()}
      confirmDeleteId={confirmDeleteId}
      deleteBusy={deleteBusy}
      onConfirmDeleteChange={setConfirmDeleteId}
      onDelete={() => void handleDelete()}
      folderSelection={folderSelection}
      folderErrors={folderErrors}
      folderBusyId={folderBusyId}
      onFolderSelectionChange={(id, folderId) => {
        setFolderSelection((prev) => ({ ...prev, [id]: folderId }));
        setFolderErrors((prev) => ({ ...prev, [id]: '' }));
      }}
      onSaveDefaultFolder={(item) => void handleSaveDefaultFolder(item)}
      actionError={actionError}
      actionSuccess={actionSuccess}
    />
  );
}
