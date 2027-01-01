import { useState } from 'react';
import { ApiError } from '../../api/client';
import {
  folderApi,
  mapFolderFieldError,
  validateFolderName,
  type FolderDisplay,
} from '../../api/folders';
import { useFolderQuery } from '../../hooks/use-folder-query';
import { Button } from '../ui/form/button';
import { Input } from '../ui/form/input';

export function FolderManager({
  selectedFolderId,
  onSelectFolder,
  onChanged,
}: {
  selectedFolderId: string | null;
  onSelectFolder: (id: string | null) => void;
  onChanged: () => Promise<void>;
}) {
  const folders = useFolderQuery();
  const [newName, setNewName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<FolderDisplay | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<FolderDisplay | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleCreate = async () => {
    setNameError(null);
    setGeneralError(null);
    const error = validateFolderName(newName);
    if (error) {
      setNameError(error);
      return;
    }
    setCreating(true);
    try {
      await folderApi.create(newName);
      setNewName('');
      await Promise.all([folders.refetch(), onChanged()]);
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
      const fieldError = mapFolderFieldError(apiError);
      if (fieldError?.name) setNameError(fieldError.name);
      else setGeneralError(apiError.message);
    } finally {
      setCreating(false);
    }
  };

  const handleRename = async () => {
    if (!renaming) return;
    setRenameError(null);
    const error = validateFolderName(renameValue);
    if (error) {
      setRenameError(error);
      return;
    }
    setBusy(true);
    try {
      await folderApi.rename(renaming.id, renameValue);
      setRenaming(null);
      await Promise.all([folders.refetch(), onChanged()]);
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
      const fieldError = mapFolderFieldError(apiError);
      setRenameError(fieldError?.name || apiError.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (force: boolean) => {
    if (!deleting) return;
    setDeleteError(null);
    setBusy(true);
    try {
      await folderApi.remove(deleting.id, force);
      if (selectedFolderId === deleting.id) onSelectFolder(null);
      setDeleting(null);
      await Promise.all([folders.refetch(), onChanged()]);
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
      setDeleteError(apiError.message);
      if (apiError.status !== 400) setBusy(false);
    } finally {
      if (!deleteError) setBusy(false);
    }
  };

  return (
    <section aria-labelledby="folder-media" className="space-y-4">
      <h2 id="folder-media" className="text-lg font-bold tracking-tight text-ink">
        Folder
      </h2>

      {folders.status === 'loading' && (
        <div role="status" className="h-20 animate-pulse rounded-xl border border-line-soft bg-panel" />
      )}
      {folders.status === 'error' && (
        <div role="alert" className="rounded-lg border border-line bg-danger-tint p-4 text-sm text-danger">
          <p>
            {folders.error?.message ||
              'Daftar folder belum dapat dimuat. Periksa koneksi lalu coba lagi.'}
          </p>
          <Button secondary onClick={folders.retry} className="mt-2">
            Coba lagi
          </Button>
        </div>
      )}
      {(folders.status === 'ready' || folders.status === 'empty') && (
        <nav aria-label="Navigasi folder" className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onSelectFolder(null)}
            aria-current={selectedFolderId === null ? 'page' : undefined}
            className={[
              'min-h-11 rounded-lg border px-3 text-sm font-semibold',
              selectedFolderId === null
                ? 'border-brand bg-brand-tint text-brand-ink'
                : 'border-line bg-panel text-ink hover:bg-hover',
            ].join(' ')}
          >
            Semua berkas
          </button>
          {folders.folders.map((folder) => (
            <div key={folder.id} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSelectFolder(folder.id)}
                aria-current={selectedFolderId === folder.id ? 'page' : undefined}
                className={[
                  'min-h-11 rounded-lg border px-3 text-sm font-semibold',
                  selectedFolderId === folder.id
                    ? 'border-brand bg-brand-tint text-brand-ink'
                    : 'border-line bg-panel text-ink hover:bg-hover',
                ].join(' ')}
              >
                {folder.name}
                <span className="ms-2 text-xs font-normal text-ink-muted">
                  {folder.fileCount} berkas
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRenameError(null);
                  setRenameValue(folder.name);
                  setRenaming(folder);
                }}
                className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-ink hover:bg-hover"
                aria-label={`Ubah nama folder ${folder.name}`}
              >
                Ubah
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeleteError(null);
                  setDeleting(folder);
                }}
                className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-danger hover:bg-hover"
                aria-label={`Hapus folder ${folder.name}`}
              >
                Hapus
              </button>
            </div>
          ))}
        </nav>
      )}

      <div className="rounded-xl border border-line bg-nav p-5 shadow-panel">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="flex-1">
            <label htmlFor="new-folder-name" className="text-sm font-semibold text-ink">
              Buat folder baru
            </label>
            <Input
              id="new-folder-name"
              name="newFolderName"
              label=""
              error={nameError}
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nama folder"
              className="mt-2"
            />
          </div>
          <Button
            onClick={handleCreate}
            loading={creating}
            disabled={creating || folders.status === 'error'}
            className="sm:mt-8"
          >
            Buat folder
          </Button>
        </div>
        {generalError && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {generalError}
          </p>
        )}
      </div>

      {renaming && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="ubah-folder"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-line bg-panel p-6 shadow-panel">
            <h3 id="ubah-folder" className="text-lg font-bold text-ink">
              Ubah nama folder
            </h3>
            <Input
              name="renameFolder"
              label="Nama baru"
              error={renameError ?? undefined}
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
            />
            <div className="flex flex-wrap gap-3">
              <Button onClick={handleRename} loading={busy} disabled={busy}>
                Simpan nama
              </Button>
              <Button secondary disabled={busy} onClick={() => setRenaming(null)}>
                Batal
              </Button>
            </div>
          </div>
        </div>
      )}

      {deleting && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="hapus-folder"
          aria-describedby="ringkasan-hapus-folder"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-line bg-panel p-6 shadow-panel">
            <h3 id="hapus-folder" className="text-lg font-bold text-ink">
              Hapus folder {deleting.name}?
            </h3>
            <div id="ringkasan-hapus-folder" className="space-y-3 text-sm leading-6 text-ink-muted">
              <p>
                Folder ini memuat {deleting.fileCount} berkas dan {deleting.childCount} subfolder.
              </p>
              {deleting.fileCount > 0 || deleting.childCount > 0 ? (
                <div className="rounded-lg border border-line bg-nav p-4">
                  <p className="font-semibold text-ink">Dampak penghapusan paksa</p>
                  <p className="mt-1">
                    {deleting.fileCount} berkas akan dipindahkan ke Semua berkas dan{' '}
                    {deleting.childCount} subfolder akan dipindahkan ke akar. Folder akan dihapus
                    permanen; berkas dan subfolder tidak ikut terhapus.
                  </p>
                </div>
              ) : (
                <p>Folder kosong akan dihapus permanen.</p>
              )}
            </div>
            {deleteError && (
              <p role="alert" className="rounded-lg border border-line bg-danger-tint p-3 text-sm text-danger">
                {deleteError}
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <Button
                danger
                loading={busy}
                disabled={busy}
                onClick={() => handleDelete(deleting.fileCount > 0 || deleting.childCount > 0)}
              >
                {deleting.fileCount > 0 || deleting.childCount > 0
                  ? 'Pindahkan isi lalu hapus folder'
                  : 'Ya, hapus folder'}
              </Button>
              <Button secondary disabled={busy} onClick={() => setDeleting(null)}>
                Batal
              </Button>
            </div>
            {busy && (
              <p role="status" className="text-xs text-ink-muted">
                Sedang memproses penghapusan…
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
