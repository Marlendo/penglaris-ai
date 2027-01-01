import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { toFileDisplay } from '../api/files';
import { FileActionDialog, type FileAction } from '../components/media/FileActionDialog';
import { FolderManager } from '../components/media/FolderManager';
import { MediaUploader } from '../components/media/MediaUploader';
import { Badge } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { Input } from '../components/ui/form/input';
import { Select } from '../components/ui/form/select';
import { PageSkeleton } from '../components/States';
import { useFileQuery } from '../hooks/use-file-query';
import { useFolderQuery } from '../hooks/use-folder-query';

const TYPE_OPTIONS = [
  { value: '', label: 'Semua jenis' },
  { value: 'image', label: 'Gambar' },
  { value: 'video', label: 'Video' },
  { value: 'audio', label: 'Audio' },
  { value: 'document', label: 'Dokumen' },
] as const;

const SORT_OPTIONS = [
  { value: 'createdAt', label: 'Terbaru' },
  { value: 'name', label: 'Nama' },
  { value: 'size', label: 'Ukuran' },
  { value: 'type', label: 'Jenis' },
] as const;

export function MediaPage() {
  const [folderId, setFolderId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [sort, setSort] = useState<'createdAt' | 'name' | 'size' | 'type'>('createdAt');
  const [action, setAction] = useState<FileAction | null>(null);
  const uploadRef = useRef<HTMLDivElement | null>(null);

  const files = useFileQuery({ folderId, search, type, sort, order: 'desc' });
  const folders = useFolderQuery();

  const focusUpload = () => {
    uploadRef.current?.scrollIntoView({ block: 'center' });
    document.querySelector<HTMLButtonElement>('#unggah-berkas button')?.focus();
  };

  const handleDone = async () => {
    await Promise.all([files.refetch(), folders.refetch()]);
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Pustaka konten
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Media
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            Simpan gambar, video, audio, dan dokumen organisasi dalam satu pustaka. Pratinjau
            dan unduhan memakai tautan konten terautentikasi, bukan lokasi penyimpanan server.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            to="/media/stock"
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
          >
            Jelajahi stok
          </Link>
          <Link
            to="/media/ai-designer"
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink-muted hover:bg-hover hover:text-ink"
          >
            Katalog studio
          </Link>
          <Button onClick={focusUpload}>Unggah berkas</Button>
        </div>
      </header>

      <FolderManager
        selectedFolderId={folderId}
        onSelectFolder={setFolderId}
        onChanged={files.refetch}
      />

      <div ref={uploadRef}>
        <MediaUploader folderId={folderId} onUploaded={handleDone} />
      </div>

      <section aria-labelledby="daftar-media" className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="daftar-media" className="text-xl font-bold tracking-tight text-ink">
            Berkas
          </h2>
          <div className="flex w-full flex-wrap gap-3 sm:w-auto">
            <div className="min-w-[12rem] flex-1 sm:w-56 sm:flex-none">
              <Input
                name="fileSearch"
                label="Cari nama berkas"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari berkas…"
              />
            </div>
            <div className="w-40">
              <Select
                name="fileType"
                label="Jenis"
                value={type}
                onChange={(e) => setType(e.target.value)}
              >
                {TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-40">
              <Select
                name="fileSort"
                label="Urutkan"
                value={sort}
                onChange={(e) =>
                  setSort(e.target.value as 'createdAt' | 'name' | 'size' | 'type')
                }
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </div>

        {files.status === 'loading' && <PageSkeleton />}
        {files.status === 'error' && (
          <section role="alert" className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8">
            <div className="flex flex-col items-start gap-3">
              <Badge>Daftar belum termuat</Badge>
              <h3 className="text-lg font-bold text-ink">Daftar berkas belum dapat dimuat</h3>
              <p className="max-w-xl text-sm leading-6 text-ink-muted">
                {files.error?.message ||
                  'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.'}
              </p>
              <Button onClick={files.retry} className="mt-1">
                Coba lagi
              </Button>
            </div>
          </section>
        )}
        {files.status === 'empty' && (
          <EmptyState
            title="Belum ada berkas di tampilan ini"
            description={
              search || type || folderId
                ? 'Coba ubah pencarian atau saringan, atau unggah berkas baru ke folder ini.'
                : 'Unggah berkas pertama untuk mulai membangun pustaka media organisasi Anda.'
            }
            action={<Button onClick={focusUpload}>Unggah berkas</Button>}
          />
        )}
        {files.status === 'ready' && (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {files.files.map((raw) => {
              const file = toFileDisplay(raw);
              return (
                <li
                  key={raw.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-panel"
                >
                  <div className="flex h-44 items-center justify-center border-b border-line-soft bg-soft">
                    {file.isImage && file.contentUrl ? (
                      <img
                        src={file.contentUrl}
                        alt={file.name}
                        className="h-full w-full object-contain"
                        loading="lazy"
                      />
                    ) : file.isVideo && file.contentUrl ? (
                      <video
                        src={file.contentUrl}
                        controls
                        preload="metadata"
                        className="h-full w-full bg-ink object-contain"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-center">
                        <Badge>{file.typeLabel}</Badge>
                        <span className="max-w-[14rem] truncate px-3 text-sm font-semibold text-ink">
                          {file.name}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-3 p-4">
                    <div className="min-w-0 space-y-1">
                      <h3 className="truncate text-sm font-bold text-ink" title={file.name}>
                        {file.name}
                      </h3>
                      <p className="text-xs text-ink-muted">
                        {file.typeLabel} · {file.sizeLabel} · {file.dateLabel}
                      </p>
                    </div>
                    <div className="mt-auto flex flex-wrap gap-2 border-t border-line-soft pt-3">
                      <Button
                        secondary
                        onClick={() => setAction({ kind: 'rename', id: raw.id, file })}
                      >
                        Ubah nama
                      </Button>
                      <Button
                        secondary
                        onClick={() => setAction({ kind: 'move', id: raw.id, file })}
                      >
                        Pindah
                      </Button>
                      <Button
                        secondary
                        onClick={() => setAction({ kind: 'delete', id: raw.id, file })}
                      >
                        Hapus
                      </Button>
                      {file.contentUrl && (
                        <a
                          href={file.contentUrl}
                          download={file.name}
                          className="inline-flex min-h-10 items-center rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-brand-ink hover:bg-hover"
                        >
                          Unduh
                        </a>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {action && (
        <FileActionDialog
          action={action}
          folders={folders.folders}
          onDone={handleDone}
          onCancel={() => setAction(null)}
        />
      )}
    </div>
  );
}
