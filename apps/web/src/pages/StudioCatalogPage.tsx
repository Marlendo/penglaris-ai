import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '../components/ui/form/button';
import { EmptyState } from '../components/ui/empty-state';
import { PageSkeleton } from '../components/States';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import {
  EMPTY_STUDIO_FILTERS,
  STUDIO_CATALOG_HONEST_COPY,
  STUDIO_OPERATIONS,
  STUDIO_OPERATION_LABELS,
  STUDIO_PARAMETERS_HONEST_COPY,
  type StudioCatalogFilters,
  type StudioDetail,
  type StudioOperation,
  type StudioSummary,
} from '../api/studio-catalog';
import {
  useStudioCatalogQuery,
  useStudioCategoriesQuery,
  useStudioDetailQuery,
} from '../hooks/use-studio-catalog-queries';
import type { QueryState } from '../hooks/use-post-query';

export interface StudioCatalogViewProps {
  filters: StudioCatalogFilters;
  onFiltersChange: (patch: Partial<StudioCatalogFilters>) => void;
  categoriesStatus: QueryState;
  categories: readonly string[];
  categoriesError: string | null;
  onCategoriesRetry: () => void;
  listStatus: QueryState;
  listError: string | null;
  onListRetry: () => void;
  studios: readonly StudioSummary[];
  total: number;
  selectedProvider: string | null;
  detailStatus: QueryState;
  detail: StudioDetail | null;
  detailError: string | null;
  onDetailRetry: () => void;
  onCloseDetail: () => void;
}

/** Tampilan murni katalog metadata studio; read-only total tanpa tombol generate. */
export function StudioCatalogView({
  filters, onFiltersChange,
  categoriesStatus, categories, categoriesError, onCategoriesRetry,
  listStatus, listError, onListRetry, studios, total,
  selectedProvider, detailStatus, detail, detailError, onDetailRetry, onCloseDetail,
}: StudioCatalogViewProps) {
  return (
    <div className="space-y-8">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">Pustaka konten</p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">Katalog studio</h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{STUDIO_CATALOG_HONEST_COPY}</p>
        <Link to="/media" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline">
          ← Kembali ke pustaka media
        </Link>
      </header>

      <form
        noValidate
        onSubmit={(e) => e.preventDefault()}
        className="grid gap-4 rounded-xl border border-line bg-panel p-5 shadow-panel sm:grid-cols-3"
      >
        <div>
          <label htmlFor="studio-query" className="text-sm font-semibold text-ink">Cari studio</label>
          <input
            id="studio-query"
            type="search"
            value={filters.query}
            onChange={(e) => onFiltersChange({ query: e.target.value })}
            maxLength={120}
            placeholder="Kata kunci…"
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
        </div>
        <div>
          <label htmlFor="studio-category" className="text-sm font-semibold text-ink">Kategori media</label>
          <select
            id="studio-category"
            value={filters.category}
            onChange={(e) => onFiltersChange({ category: e.target.value })}
            disabled={categoriesStatus !== 'ready'}
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink disabled:opacity-60"
          >
            <option value="">Semua kategori</option>
            {categories.map((category) => (
              <option key={category} value={category}>{category}</option>
            ))}
          </select>
          {categoriesStatus === 'error' && (
            <SettingsErrorBox message={categoriesError} onRetry={onCategoriesRetry} />
          )}
        </div>
        <div>
          <label htmlFor="studio-operation" className="text-sm font-semibold text-ink">Operasi</label>
          <select
            id="studio-operation"
            value={filters.operation}
            onChange={(e) => onFiltersChange({ operation: e.target.value as '' | StudioOperation })}
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          >
            <option value="">Semua operasi</option>
            {STUDIO_OPERATIONS.map((operation) => (
              <option key={operation} value={operation}>{STUDIO_OPERATION_LABELS[operation]}</option>
            ))}
          </select>
        </div>
      </form>

      <section aria-labelledby="daftar-studio" className="space-y-4">
        <h2 id="daftar-studio" className="text-2xl font-bold tracking-tight text-ink">
          Daftar studio ({total})
        </h2>
        {listStatus === 'loading' && <PageSkeleton />}
        {listStatus === 'error' && <SettingsErrorBox message={listError} onRetry={onListRetry} />}
        {listStatus === 'empty' && (
          <EmptyState
            title="Tidak ada studio yang cocok"
            description="Coba kata kunci atau filter lain."
          />
        )}
        {listStatus === 'ready' && studios.length > 0 && (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {studios.map((studio) => (
              <li
                key={studio.provider}
                className="flex flex-col gap-3 rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
              >
                <div className="flex-1 space-y-2">
                  <h3 className="text-base font-bold text-ink">{studio.displayName}</h3>
                  <p className="text-xs text-ink-muted">{studio.tabCount} tab</p>
                  {studio.mediaCategories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {studio.mediaCategories.map((category) => (
                        <span
                          key={category}
                          className="rounded-full border border-line-soft bg-soft px-2.5 py-0.5 text-xs text-ink-muted"
                        >
                          {category}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <Link
                  to={`/media/ai-designer?studio=${encodeURIComponent(studio.provider)}`}
                  className="inline-flex min-h-9 items-center text-xs font-semibold text-brand-ink hover:underline"
                >
                  Lihat metadata →
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {selectedProvider && (
        <section aria-labelledby="detail-studio" className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="detail-studio" className="text-xl font-bold tracking-tight text-ink">
              {detail?.displayName || 'Detail studio'}
            </h2>
            <Button secondary onClick={onCloseDetail}>Tutup</Button>
          </div>
          {detailStatus === 'loading' && <PageSkeleton />}
          {detailStatus === 'error' && <SettingsErrorBox message={detailError} onRetry={onDetailRetry} />}
          {detailStatus === 'empty' && (
            <p className="text-sm text-ink-muted">Detail studio tidak tersedia.</p>
          )}
          {detailStatus === 'ready' && detail && (
            <div className="space-y-5">
              {detail.mediaCategories.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {detail.mediaCategories.map((category) => (
                    <span
                      key={category}
                      className="rounded-full border border-line-soft bg-soft px-2.5 py-0.5 text-xs text-ink-muted"
                    >
                      {category}
                    </span>
                  ))}
                </div>
              )}
              <p className="text-sm leading-6 text-ink-muted">{STUDIO_PARAMETERS_HONEST_COPY}</p>
              {detail.tabs.length === 0 ? (
                <p className="text-sm text-ink-muted">Studio ini tidak memiliki tab metadata.</p>
              ) : (
                <div className="space-y-4">
                  {detail.tabs.map((tab, index) => (
                    <div
                      key={`${tab.key}-${index}`}
                      className="space-y-3 rounded-lg border border-line-soft bg-soft p-4"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold text-ink">{tab.key}</span>
                        {tab.operation && (
                          <span className="text-xs text-ink-muted">
                            {STUDIO_OPERATION_LABELS[tab.operation] || tab.operation}
                          </span>
                        )}
                        {tab.model && <span className="text-xs text-ink-muted">{tab.model}</span>}
                      </div>
                      {tab.fields.length === 0 ? (
                        <p className="text-xs text-ink-muted">Tidak ada parameter pada tab ini.</p>
                      ) : (
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-line-soft text-ink-muted">
                              <th scope="col" className="py-2 pr-4 font-semibold">Nama parameter</th>
                              <th scope="col" className="py-2 font-semibold">Tipe</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line-soft">
                            {tab.fields.map((field) => (
                              <tr key={`${field.name}-${field.type}`}>
                                <td className="py-2 pr-4 text-ink">{field.name}</td>
                                <td className="py-2 text-ink-muted">{field.type}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export function StudioCatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState<StudioCatalogFilters>(EMPTY_STUDIO_FILTERS);
  const list = useStudioCatalogQuery(filters);
  const categories = useStudioCategoriesQuery();
  const selectedProvider = searchParams.get('studio');
  const detail = useStudioDetailQuery(selectedProvider);

  return (
    <StudioCatalogView
      filters={filters}
      onFiltersChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
      categoriesStatus={categories.status}
      categories={categories.categories}
      categoriesError={categories.error}
      onCategoriesRetry={categories.retry}
      listStatus={list.status}
      listError={list.error}
      onListRetry={list.retry}
      studios={list.studios}
      total={list.total}
      selectedProvider={selectedProvider}
      detailStatus={detail.status}
      detail={detail.detail}
      detailError={detail.error}
      onDetailRetry={detail.retry}
      onCloseDetail={() => setSearchParams({})}
    />
  );
}
