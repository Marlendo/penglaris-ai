import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { ApiError } from '../../api/client';
import { fileApi, validateUploadFile } from '../../api/files';
import { useFileLimitsQuery } from '../../hooks/use-file-limits-query';
import { Button } from '../ui/form/button';

interface UploadStatus {
  name: string;
  state: 'uploading' | 'done' | 'error';
  message?: string;
}

export function MediaUploader({
  folderId,
  onUploaded,
}: {
  folderId: string | null;
  onUploaded: () => Promise<void>;
}) {
  const limits = useFileLimitsQuery();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [items, setItems] = useState<UploadStatus[]>([]);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const uploadFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setGeneralError(null);
    if (limits.status !== 'ready' || !limits.limits) {
      setGeneralError(
        limits.error?.message ||
          'Batas ukuran dan jenis berkas belum dapat dimuat. Coba lagi sebelum mengunggah.',
      );
      return;
    }

    const results: UploadStatus[] = [];
    for (const file of files) {
      const validationError = validateUploadFile(file, limits.limits);
      if (validationError) {
        results.push({ name: file.name, state: 'error', message: validationError });
        continue;
      }
      results.push({ name: file.name, state: 'uploading' });
      setItems([...results]);
      try {
        await fileApi.upload(file, folderId);
        results[results.length - 1] = { name: file.name, state: 'done' };
      } catch (err) {
        const apiError = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
        results[results.length - 1] = {
          name: file.name,
          state: 'error',
          message: apiError.message,
        };
        if (apiError.status === 402) setGeneralError(apiError.message);
      }
      setItems([...results]);
    }
    if (results.some((r) => r.state === 'done')) await onUploaded();
  };

  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    void uploadFiles(files);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void uploadFiles(Array.from(event.dataTransfer.files || []));
  };

  const uploading = items.some((item) => item.state === 'uploading');

  return (
    <section aria-labelledby="unggah-berkas" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="unggah-berkas" className="text-lg font-bold tracking-tight text-ink">
            Unggah berkas
          </h2>
          {limits.status === 'ready' && limits.limits && (
            <p className="mt-1 text-xs text-ink-muted">
              Maksimal {limits.limits.maxFileSizeMb} MB per berkas ·{' '}
              {limits.limits.allowedMimeTypes.length} jenis berkas didukung
            </p>
          )}
        </div>
        <Button onClick={() => inputRef.current?.click()} disabled={uploading || limits.status !== 'ready'}>
          Pilih berkas
        </Button>
      </div>

      <input
        ref={inputRef}
        type="file"
        multiple
        className="sr-only"
        onChange={handleInput}
        aria-label="Pilih berkas untuk diunggah"
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={[
          'flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-center transition-colors duration-150',
          dragging ? 'border-brand bg-brand-tint' : 'border-line bg-panel',
        ].join(' ')}
      >
        <p className="text-sm font-semibold text-ink">
          Tarik berkas ke sini atau pilih berkas
        </p>
        <p className="text-xs leading-5 text-ink-muted">
          Berkas yang melebihi batas atau berjenis tak didukung akan ditolak sebelum dikirim.
        </p>
      </div>

      {limits.status === 'error' && (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
        >
          <p>
            {limits.error?.message ||
              'Batas unggahan belum dapat dimuat. Periksa koneksi lalu coba lagi.'}
          </p>
          <Button secondary onClick={limits.retry}>
            Coba lagi
          </Button>
        </div>
      )}
      {limits.status === 'empty' && (
        <p role="alert" className="rounded-lg border border-line bg-nav p-4 text-sm text-ink-muted">
          Daftar jenis berkas yang diizinkan belum tersedia. Coba muat ulang batas unggahan.
        </p>
      )}

      {generalError && (
        <div
          role="alert"
          className="rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
        >
          {generalError}
        </div>
      )}

      {items.length > 0 && (
        <ul className="space-y-2" aria-label="Status unggahan">
          {items.map((item, index) => (
            <li
              key={`${item.name}-${index}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel px-4 py-3 text-sm"
            >
              <span className="min-w-0 truncate font-medium text-ink">{item.name}</span>
              {item.state === 'uploading' && (
                <span role="status" className="text-xs font-semibold text-brand-ink">
                  Sedang mengunggah…
                </span>
              )}
              {item.state === 'done' && (
                <span role="status" className="text-xs font-semibold text-positive">
                  Berhasil diunggah
                </span>
              )}
              {item.state === 'error' && (
                <span role="alert" className="text-xs text-danger">
                  {item.message}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
