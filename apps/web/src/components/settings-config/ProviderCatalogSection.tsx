import { Badge } from '../ui/button';
import { EmptyState } from '../ui/empty-state';
import { PageSkeleton } from '../States';
import type { QueryState } from '../../hooks/use-post-query';
import { SettingsErrorBox } from './SettingsErrorBox';

export interface CatalogCardView {
  label: string;
  badge?: string;
  note?: string;
  featured?: boolean;
}

/** Katalog provider read-only yang konsisten di tiga halaman konfigurasi. */
export function ProviderCatalogSection({
  title,
  status,
  errorMessage,
  onRetry,
  cards,
  emptyTitle,
}: {
  title: string;
  status: QueryState;
  errorMessage: string | null;
  onRetry: () => void;
  cards: readonly CatalogCardView[];
  emptyTitle: string;
}) {
  return (
    <section aria-labelledby="config-provider-catalog" className="space-y-4">
      <h2 id="config-provider-catalog" className="text-2xl font-bold tracking-tight text-ink">
        {title}
      </h2>
      {status === 'loading' && <PageSkeleton />}
      {status === 'error' && (
        <SettingsErrorBox
          message={errorMessage || 'Daftar penyedia belum dapat dimuat.'}
          onRetry={onRetry}
        />
      )}
      {status === 'empty' && <EmptyState title={emptyTitle} description="Coba muat ulang halaman ini." />}
      {status === 'ready' && cards.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <li
              key={card.label}
              className="rounded-xl border border-line-soft bg-panel p-4 shadow-panel"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-ink">{card.label}</h3>
                {card.featured && <Badge>Unggulan</Badge>}
                {card.badge && <Badge>{card.badge}</Badge>}
              </div>
              {card.note && <p className="mt-1 text-xs text-ink-muted">{card.note}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
