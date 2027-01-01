import { useState } from 'react';
import { ApiError } from '../../api/client';
import { fileApi, mapFileFieldError, type FileDisplay } from '../../api/files';
import type { FolderDisplay } from '../../api/folders';
import { Button } from '../ui/form/button';
import { Input } from '../ui/form/input';
import { Select } from '../ui/form/select';

export type FileAction =
  | { kind: 'rename'; id: string; file: FileDisplay }
  | { kind: 'move'; id: string; file: FileDisplay }
  | { kind: 'delete'; id: string; file: FileDisplay };

export function FileActionDialog({
  action,
  folders,
  onDone,
  onCancel,
}: {
  action: FileAction;
  folders: FolderDisplay[];
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(action.file.name);
  const [folderId, setFolderId] = useState(action.file.folderId || '');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setFieldError(null);
    setGeneralError(null);
    if (action.kind === 'rename') {
      const trimmed = name.trim();
      if (!trimmed) {
        setFieldError('Nama berkas wajib diisi.');
        return;
      }
      if (trimmed.length > 255) {
        setFieldError('Nama berkas maksimal 255 karakter.');
        return;
      }
    }

    setBusy(true);
    try {
      if (action.kind === 'rename') {
        await fileApi.patch(action.id, { name: name.trim() });
      } else if (action.kind === 'move') {
        await fileApi.patch(action.id, { folderId: folderId || null });
      } else {
        await fileApi.remove(action.id);
      }
      await onDone();
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
      const mapped = mapFileFieldError(apiError);
      if (mapped?.name) setFieldError(mapped.name);
      else setGeneralError(apiError.message);
    } finally {
      setBusy(false);
    }
  };

  const title =
    action.kind === 'rename'
      ? 'Ubah nama berkas'
      : action.kind === 'move'
        ? 'Pindahkan berkas'
        : 'Hapus berkas?';

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="aksi-berkas"
      aria-describedby="ringkasan-berkas"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
    >
      <div className="w-full max-w-md space-y-4 rounded-xl border border-line bg-panel p-6 shadow-panel">
        <h3 id="aksi-berkas" className="text-lg font-bold tracking-tight text-ink">
          {title}
        </h3>
        <p id="ringkasan-berkas" className="text-sm leading-6 text-ink-muted">
          {action.kind === 'delete'
            ? 'Berkas akan dipindahkan ke sampah dan tidak lagi tampil di daftar ini.'
            : `${action.file.name} · ${action.file.sizeLabel} · ${action.file.dateLabel}`}
        </p>

        {action.kind === 'rename' && (
          <Input
            name="renameFile"
            label="Nama baru"
            type="text"
            value={name}
            error={fieldError ?? undefined}
            onChange={(e) => setName(e.target.value)}
          />
        )}

        {action.kind === 'move' && (
          <Select
            name="targetFolder"
            label="Folder tujuan"
            value={folderId}
            onChange={(e) => setFolderId(e.target.value)}
          >
            <option value="">Semua berkas</option>
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.name}
              </option>
            ))}
          </Select>
        )}

        {generalError && (
          <p role="alert" className="rounded-lg border border-line bg-danger-tint p-3 text-sm text-danger">
            {generalError}
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <Button
            danger={action.kind === 'delete'}
            loading={busy}
            disabled={busy}
            onClick={submit}
          >
            {action.kind === 'rename'
              ? 'Simpan nama'
              : action.kind === 'move'
                ? 'Pindahkan'
                : 'Ya, hapus berkas'}
          </Button>
          <Button secondary disabled={busy} onClick={onCancel}>
            Batal
          </Button>
        </div>
      </div>
    </div>
  );
}
