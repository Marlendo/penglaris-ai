import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '../components/ui/form/button';
import { EmptyState } from '../components/ui/empty-state';
import { PageSkeleton } from '../components/States';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import {
  STOCK_IMPORT_HONEST_COPY,
  buildStockImportBody,
  mapStockImportError,
  stockImportApi,
} from '../api/stock-import';
import type { FolderDisplay } from '../api/folders';
import { useFolderQuery } from '../hooks/use-folder-query';
import {
  EMPTY_STOCK_FILTERS,
  STOCK_EMPTY_COPY,
  STOCK_KIND_LABELS,
  STOCK_UNAVAILABLE_COPY,
  STOCK_UNCONFIGURED_COPY,
  type StockCard,
  type StockColor,
  type StockFilters,
  type StockKind,
  type StockOrientation,
  type StockSearchResult,
  type StockSize,
} from '../api/stock-media';
import {
  useDebouncedValue,
  useStockRelatedQuery,
  useStockSearchQuery,
} from '../hooks/use-stock-queries';
import type { QueryState } from '../hooks/use-post-query';

const TABS: readonly StockKind[] = ['photos', 'videos', 'vectors', 'stickers', 'icons', 'audio'];
const ORIENTATION_OPTIONS: readonly { value: StockOrientation | ''; label: string }[] = [
  { value: '', label: 'Semua orientasi' },
  { value: 'landscape', label: 'Lanskap' },
  { value: 'portrait', label: 'Potret' },
  { value: 'squarish', label: 'Persegi' },
];
const COLOR_OPTIONS: readonly { value: StockColor | ''; label: string }[] = [
  { value: '', label: 'Semua warna' },
  { value: 'black_and_white', label: 'Hitam putih' },
  { value: 'black', label: 'Hitam' },
  { value: 'white', label: 'Putih' },
  { value: 'gray', label: 'Abu-abu' },
  { value: 'red', label: 'Merah' },
  { value: 'orange', label: 'Oranye' },
  { value: 'yellow', label: 'Kuning' },
  { value: 'green', label: 'Hijau' },
  { value: 'blue', label: 'Biru' },
  { value: 'purple', label: 'Ungu' },
  { value: 'brown', label: 'Cokelat' },
];
const SIZE_OPTIONS: readonly { value: StockSize | ''; label: string }[] = [
  { value: '', label: 'Semua ukuran' },
  { value: 'small', label: 'Kecil' },
  { value: 'medium', label: 'Sedang' },
  { value: 'large', label: 'Besar' },
];

function StockThumb({ card }: { card: StockCard }) {
  const [failed, setFailed] = useState(false);
  if (!card.imageSrc || failed) {
    return (
      <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-line bg-soft px-4 text-center text-xs text-ink-muted">
        Pratinjau tidak tersedia
      </div>
    );
  }
  return (
    <img
      src={card.imageSrc}
      alt={card.title || 'Pratinjau hasil stok'}
      onError={() => setFailed(true)}
      loading="lazy"
      className="h-40 w-full rounded-lg border border-line-soft bg-canvas object-contain p-2"
    />
  );
}

export interface StockBrowserViewProps {
  activeKind: StockKind;
  onSelectKind: (kind: StockKind) => void;
  filters: StockFilters;
  onQueryChange: (value: string) => void;
  onOrientationChange: (value: StockOrientation | '') => void;
  onColorChange: (value: StockColor | '') => void;
  onSizeChange: (value: StockSize | '') => void;
  onPageChange: (page: number) => void;
  search: StockSearchResult;
  onRetry: () => void;
  relatedKind: 'photos' | 'videos' | null;
  relatedId: string | null;
  relatedStatus: QueryState;
  relatedCards: readonly StockCard[];
  relatedError: string | null;
  onOpenRelated: (kind: 'photos' | 'videos', id: string) => void;
  onCloseRelated: () => void;
  onRetryRelated: () => void;
  folderOptions: readonly FolderDisplay[];
  foldersStatus: QueryState;
  foldersError: string | null;
  onFoldersRetry: () => void;
  importTarget: StockCard | null;
  importName: string;
  importFolderId: string;
  importBusy: boolean;
  importError: string | null;
  importSuccess: boolean;
  onStartImport: (card: StockCard) => void;
  onImportNameChange: (value: string) => void;
  onImportFolderChange: (value: string) => void;
  onCancelImport: () => void;
  onConfirmImport: () => void;
}

/** Tampilan murni: pratinjau + impor satu aset; tanpa unduhan massal atau ping atribusi. */
export function StockBrowserView({
  activeKind, onSelectKind, filters,
  onQueryChange, onOrientationChange, onColorChange, onSizeChange, onPageChange,
  search, onRetry,
  relatedKind, relatedId, relatedStatus, relatedCards, relatedError,
  onOpenRelated, onCloseRelated, onRetryRelated,
  folderOptions, foldersStatus, foldersError, onFoldersRetry,
  importTarget, importName, importFolderId, importBusy, importError, importSuccess,
  onStartImport, onImportNameChange, onImportFolderChange, onCancelImport, onConfirmImport,
}: StockBrowserViewProps) {
  const showOrientation = activeKind === 'photos' || activeKind === 'videos' || activeKind === 'vectors';
  const showColor = activeKind === 'photos' || activeKind === 'vectors';
  const showSize = activeKind === 'videos';

  return (
    <div className="space-y-8">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">Pustaka konten</p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">Jelajahi stok</h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">
          Telusuri foto, video, vektor, stiker, ikon, dan audio dari penyedia stok organisasi.
          Pratinjau tersedia; satu aset dapat disalin ke pustaka media organisasi.
        </p>
        <Link to="/media" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline">
          ← Kembali ke pustaka media
        </Link>
      </header>

      <nav aria-label="Jenis stok" className="flex flex-wrap gap-2">
        {TABS.map((kind) => (
          <button
            key={kind}
            type="button"
            aria-current={activeKind === kind ? 'page' : undefined}
            onClick={() => onSelectKind(kind)}
            className={[
              'min-h-11 rounded-lg border px-4 text-sm font-semibold',
              activeKind === kind
                ? 'border-brand bg-brand text-white'
                : 'border-line bg-panel text-ink-muted hover:bg-hover hover:text-ink',
            ].join(' ')}
          >
            {STOCK_KIND_LABELS[kind]}
          </button>
        ))}
      </nav>

      <section aria-labelledby="panel-stock" className="space-y-6">
        <h2 id="panel-stock" className="text-2xl font-bold tracking-tight text-ink">
          {STOCK_KIND_LABELS[activeKind]}
        </h2>

        {search.status === 'unconfigured' && (
          <div role="status" className="rounded-xl border border-line bg-panel p-6 shadow-panel">
            <p className="text-sm leading-6 text-ink-muted">{STOCK_UNCONFIGURED_COPY}</p>
          </div>
        )}

        {search.status !== 'unconfigured' && (
          <form
            noValidate
            onSubmit={(e) => e.preventDefault()}
            className="grid gap-4 rounded-xl border border-line bg-panel p-5 shadow-panel sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="sm:col-span-2">
              <label htmlFor="stock-query" className="text-sm font-semibold text-ink">
                Cari {STOCK_KIND_LABELS[activeKind].toLowerCase()}
              </label>
              <input
                id="stock-query"
                type="search"
                value={filters.query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="Kata kunci…"
                maxLength={200}
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              />
            </div>
            {showOrientation && (
              <div>
                <label htmlFor="stock-orientation" className="text-sm font-semibold text-ink">Orientasi</label>
                <select
                  id="stock-orientation"
                  value={filters.orientation}
                  onChange={(e) => onOrientationChange(e.target.value as StockOrientation | '')}
                  className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                >
                  {ORIENTATION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
            )}
            {showColor && (
              <div>
                <label htmlFor="stock-color" className="text-sm font-semibold text-ink">Warna</label>
                <select
                  id="stock-color"
                  value={filters.color}
                  onChange={(e) => onColorChange(e.target.value as StockColor | '')}
                  className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                >
                  {COLOR_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
            )}
            {showSize && (
              <div>
                <label htmlFor="stock-size" className="text-sm font-semibold text-ink">Ukuran</label>
                <select
                  id="stock-size"
                  value={filters.size}
                  onChange={(e) => onSizeChange(e.target.value as StockSize | '')}
                  className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                >
                  {SIZE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
            )}
          </form>
        )}

        {search.status === 'loading' && <PageSkeleton />}
        {search.status === 'error' && (
          <SettingsErrorBox message={search.error || STOCK_UNAVAILABLE_COPY} onRetry={onRetry} />
        )}
        {search.status === 'empty' && (
          <EmptyState title={STOCK_EMPTY_COPY} description="Coba kata kunci atau filter lain." />
        )}
        {search.status === 'ready' && (
          <>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {search.cards.map((card) => (
                <li key={card.id} className="space-y-3 rounded-xl border border-line-soft bg-panel p-4 shadow-panel">
                  {card.imageSrc ? (
                    <StockThumb card={card} />
                  ) : card.audioSrc ? (
                    <audio controls preload="none" src={card.audioSrc} className="w-full" />
                  ) : (
                    <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-line bg-soft text-xs text-ink-muted">
                      Pratinjau tidak tersedia
                    </div>
                  )}
                  <div className="space-y-1">
                    {card.title && (
                      <p className="line-clamp-2 text-sm font-semibold text-ink">{card.title}</p>
                    )}
                    <p className="text-xs text-ink-muted">
                      {[
                        card.credit,
                        card.attributionLabel,
                        card.license ? `Lisensi: ${card.license}` : null,
                        card.duration ? `${Math.round(card.duration)} detik` : null,
                      ].filter(Boolean).join(' · ') || 'Atribusi tidak tersedia'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {card.hasRelated && (
                        <Button
                          secondary
                          onClick={() => onOpenRelated(
                            activeKind === 'videos' ? 'videos' : 'photos',
                            card.id,
                          )}
                        >
                          Lihat hasil terkait
                        </Button>
                      )}
                      {card.importUrl && card.importSource && (
                        <Button
                          secondary
                          disabled={importBusy && importTarget?.id === card.id}
                          loading={importBusy && importTarget?.id === card.id}
                          onClick={() => onStartImport(card)}
                        >
                          Impor ke pustaka
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {search.totalPages > 1 && (
              <nav aria-label="Halaman hasil" className="flex flex-wrap items-center gap-3">
                <Button
                  secondary
                  disabled={search.page <= 1}
                  onClick={() => onPageChange(Math.max(1, search.page - 1))}
                >
                  Sebelumnya
                </Button>
                <span className="text-sm text-ink-muted">
                  Halaman {search.page} dari {search.totalPages}
                </span>
                <Button
                  secondary
                  disabled={search.page >= search.totalPages}
                  onClick={() => onPageChange(Math.min(search.totalPages, search.page + 1))}
                >
                  Berikutnya
                </Button>
              </nav>
            )}
          </>
        )}
      </section>

      {(relatedKind || relatedId) && (
        <section aria-labelledby="panel-terkait" className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="panel-terkait" className="text-lg font-bold tracking-tight text-ink">
              Hasil terkait
            </h2>
            <Button secondary onClick={onCloseRelated}>Tutup</Button>
          </div>
          {relatedStatus === 'loading' && <PageSkeleton />}
          {relatedStatus === 'error' && (
            <SettingsErrorBox message={relatedError || STOCK_UNAVAILABLE_COPY} onRetry={onRetryRelated} />
          )}
          {relatedStatus === 'empty' && (
            <p className="text-sm text-ink-muted">{STOCK_EMPTY_COPY}</p>
          )}
          {relatedStatus === 'ready' && relatedCards.length > 0 && (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {relatedCards.map((card) => (
                <li key={card.id} className="space-y-2 rounded-lg border border-line-soft p-3">
                  <StockThumb card={card} />
                  {card.title && <p className="text-xs font-semibold text-ink">{card.title}</p>}
                  {card.credit && <p className="text-xs text-ink-muted">{card.credit}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {importSuccess && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel p-5 shadow-panel">
          <p className="text-sm font-medium text-positive">Aset berhasil disalin ke pustaka media organisasi.</p>
          <Link to="/media" className="inline-flex min-h-9 items-center text-sm font-semibold text-brand-ink hover:underline">
            Buka pustaka media →
          </Link>
        </div>
      )}

      {importTarget && (
        <section role="dialog" aria-labelledby="dialog-impor-stok" className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h2 id="dialog-impor-stok" className="text-lg font-bold tracking-tight text-ink">
            Impor ke pustaka media
          </h2>
          <p className="text-sm leading-6 text-ink-muted">{STOCK_IMPORT_HONEST_COPY}</p>
          {importError && <SettingsErrorBox message={importError} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="import-name" className="text-sm font-semibold text-ink">Nama berkas</label>
              <input
                id="import-name"
                value={importName}
                onChange={(e) => onImportNameChange(e.target.value)}
                maxLength={200}
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              />
            </div>
            <div>
              <label htmlFor="import-folder" className="text-sm font-semibold text-ink">Folder tujuan (opsional)</label>
              <select
                id="import-folder"
                value={importFolderId}
                onChange={(e) => onImportFolderChange(e.target.value)}
                disabled={foldersStatus !== 'ready'}
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink disabled:opacity-60"
              >
                <option value="">Tanpa folder</option>
                {folderOptions.map((folder) => (
                  <option key={folder.id} value={folder.id}>{folder.name}</option>
                ))}
              </select>
              {foldersStatus === 'error' && (
                <SettingsErrorBox message={foldersError || 'Daftar folder belum dapat dimuat.'} onRetry={onFoldersRetry} />
              )}
              {foldersStatus === 'loading' && (
                <p className="mt-1 text-xs text-ink-muted">Memuat folder…</p>
              )}
              {foldersStatus === 'empty' && (
                <p className="mt-1 text-xs text-ink-muted">Belum ada folder; berkas disimpan di akar pustaka.</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button disabled={importBusy} loading={importBusy} onClick={onConfirmImport}>
              {importBusy ? 'Mengimpor…' : 'Impor aset'}
            </Button>
            <Button secondary disabled={importBusy} onClick={onCancelImport}>Batal</Button>
          </div>
        </section>
      )}
    </div>
  );
}

function kindFromParam(value: string | null): StockKind {
  return TABS.includes(value as StockKind) ? (value as StockKind) : 'photos';
}

export function StockBrowserPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeKind = kindFromParam(searchParams.get('tab'));
  const [allFilters, setAllFilters] = useState<Record<StockKind, StockFilters>>({
    photos: EMPTY_STOCK_FILTERS, videos: EMPTY_STOCK_FILTERS,
    vectors: EMPTY_STOCK_FILTERS, stickers: EMPTY_STOCK_FILTERS,
    icons: EMPTY_STOCK_FILTERS, audio: EMPTY_STOCK_FILTERS,
  });
  const debouncedQuery = useDebouncedValue(allFilters[activeKind].query, 300);
  const activeFilters: StockFilters = {
    ...allFilters[activeKind],
    query: debouncedQuery,
  };
  const [related, setRelated] = useState<{ kind: 'photos' | 'videos'; id: string } | null>(null);
  const folders = useFolderQuery();
  const [importTarget, setImportTarget] = useState<StockCard | null>(null);
  const [importName, setImportName] = useState('');
  const [importFolderId, setImportFolderId] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState(false);

  const searches = {
    photos: useStockSearchQuery('photos', activeKind === 'photos' ? activeFilters : allFilters.photos, activeKind === 'photos'),
    videos: useStockSearchQuery('videos', activeKind === 'videos' ? activeFilters : allFilters.videos, activeKind === 'videos'),
    vectors: useStockSearchQuery('vectors', activeKind === 'vectors' ? activeFilters : allFilters.vectors, activeKind === 'vectors'),
    stickers: useStockSearchQuery('stickers', activeKind === 'stickers' ? activeFilters : allFilters.stickers, activeKind === 'stickers'),
    icons: useStockSearchQuery('icons', activeKind === 'icons' ? activeFilters : allFilters.icons, activeKind === 'icons'),
    audio: useStockSearchQuery('audio', activeKind === 'audio' ? activeFilters : allFilters.audio, activeKind === 'audio'),
  };
  const relatedQuery = useStockRelatedQuery(related?.kind ?? null, related?.id ?? null);

  const updateActive = (patch: Partial<StockFilters>) => {
    setRelated(null);
    setImportTarget(null);
    setAllFilters((prev) => ({
      ...prev,
      [activeKind]: { ...prev[activeKind], ...patch, page: patch.page ?? 1 },
    }));
  };

  const handleStartImport = (card: StockCard) => {
    setImportTarget(card);
    setImportName(card.defaultName);
    setImportFolderId('');
    setImportError(null);
    setImportSuccess(false);
  };

  const handleConfirmImport = () => {
    const body = buildStockImportBody({
      url: importTarget?.importUrl ?? null,
      source: importTarget?.importSource ?? null,
      name: importName,
      folderId: importFolderId,
    });
    if (!body) {
      setImportError('Aset ini tidak memiliki alamat sumber yang dapat diimpor.');
      return;
    }
    setImportBusy(true);
    setImportError(null);
    setImportSuccess(false);
    void (async () => {
      try {
        await stockImportApi.importOne(body);
        setImportTarget(null);
        setImportSuccess(true);
      } catch (err) {
        setImportError(mapStockImportError(err));
      } finally {
        setImportBusy(false);
      }
    })();
  };

  return (
    <StockBrowserView
      activeKind={activeKind}
      onSelectKind={(kind) => {
        setRelated(null);
        setSearchParams(kind === 'photos' ? {} : { tab: kind });
      }}
      filters={allFilters[activeKind]}
      onQueryChange={(query) => updateActive({ query })}
      onOrientationChange={(orientation) => updateActive({ orientation })}
      onColorChange={(color) => updateActive({ color })}
      onSizeChange={(size) => updateActive({ size })}
      onPageChange={(page) => {
        setRelated(null);
        setAllFilters((prev) => ({ ...prev, [activeKind]: { ...prev[activeKind], page } }));
      }}
      search={searches[activeKind]}
      onRetry={searches[activeKind].retry}
      relatedKind={related?.kind ?? null}
      relatedId={related?.id ?? null}
      relatedStatus={relatedQuery.status}
      relatedCards={relatedQuery.cards}
      relatedError={relatedQuery.error}
      onOpenRelated={(kind, id) => setRelated({ kind, id })}
      onCloseRelated={() => setRelated(null)}
      onRetryRelated={relatedQuery.retry}
      folderOptions={folders.folders}
      foldersStatus={folders.status}
      foldersError={folders.error?.message || null}
      onFoldersRetry={folders.retry}
      importTarget={importTarget}
      importName={importName}
      importFolderId={importFolderId}
      importBusy={importBusy}
      importError={importError}
      importSuccess={importSuccess}
      onStartImport={handleStartImport}
      onImportNameChange={setImportName}
      onImportFolderChange={setImportFolderId}
      onCancelImport={() => { setImportTarget(null); setImportError(null); }}
      onConfirmImport={handleConfirmImport}
    />
  );
}
