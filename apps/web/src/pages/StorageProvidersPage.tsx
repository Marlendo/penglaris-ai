import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { STORAGE_ACTIVE_COPY, lifecycleLabel, type StorageAdapter } from '../api/storage-settings';
import { useStorageAdaptersQuery } from '../hooks/use-storage-queries';
import type { QueryState } from '../hooks/use-post-query';

export interface StorageProvidersViewProps {
  status: QueryState;
  errorMessage: string | null;
  onRetry: () => void;
  adapters: readonly StorageAdapter[];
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

/** Katalog adapter read-only: tanpa tombol pasang/uji. */
export function StorageProvidersView({
  status,
  errorMessage,
  onRetry,
  adapters,
}: StorageProvidersViewProps) {
  return (
    <div className="space-y-8">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Pengaturan
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Penyedia penyimpanan
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{STORAGE_ACTIVE_COPY}</p>
        <LinkButton to="/settings/storage" variant="secondary">
          Kembali ke penyimpanan
        </LinkButton>
      </header>

      <section aria-labelledby="storage-adapters" className="space-y-4">
        <h2 id="storage-adapters" className="text-2xl font-bold tracking-tight text-ink">
          Daftar penyedia yang tersedia
        </h2>
        {status === 'loading' && <PageSkeleton />}
        {status === 'error' && (
          <ErrorBox message={errorMessage || 'Daftar penyedia belum dapat dimuat.'} onRetry={onRetry} />
        )}
        {status === 'empty' && (
          <EmptyState
            title="Daftar penyedia belum tersedia"
            description="Coba muat ulang halaman ini."
          />
        )}
        {status === 'ready' && adapters.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {adapters.map((adapter) => (
              <li
                key={adapter.type}
                className="rounded-xl border border-line-soft bg-panel p-4 shadow-panel"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-ink">{adapter.label}</h3>
                  {adapter.featured && <Badge>Unggulan</Badge>}
                  {adapter.status !== 'active' && <Badge>{lifecycleLabel(adapter.status)}</Badge>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function StorageProvidersPage() {
  const query = useStorageAdaptersQuery();
  return (
    <StorageProvidersView
      status={query.status}
      errorMessage={query.error ? 'Daftar penyedia belum dapat dimuat.' : null}
      onRetry={query.retry}
      adapters={query.items}
    />
  );
}
