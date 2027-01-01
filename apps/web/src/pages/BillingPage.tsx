import { useOrganizations } from '../auth/OrgProvider';
import { GATED_FEATURES, toBillingView } from '../api/billing';
import { mapSettingsError, type SubscriptionDisplay } from '../api/settings';
import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { useSubscriptionQuery } from '../hooks/use-settings-queries';

function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
    >
      <p>{message}</p>
      <Button secondary onClick={onRetry}>
        Coba lagi
      </Button>
    </div>
  );
}

/** Panel status & ringkasan fitur gate, tanpa tombol checkout/upgrade/pembayaran. */
export function BillingStatusPanel({ subscription }: { subscription: SubscriptionDisplay }) {
  const view = toBillingView(subscription);
  const isNone = subscription.status === 'none';

  return (
    <>
      <section
        aria-labelledby="status-langganan"
        className="space-y-5 rounded-xl border border-line bg-panel p-5 shadow-panel sm:p-6"
      >
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="status-langganan" className="text-xl font-bold tracking-tight text-ink">
            {view.statusLabel}
          </h2>
          <Badge tone={subscription.active ? 'positive' : 'brand'}>{view.accessLabel}</Badge>
        </div>

        <p
          role="note"
          className="rounded-lg border border-line bg-soft p-4 text-sm leading-6 text-ink"
        >
          {view.gateNotice}
        </p>

        {!isNone && (
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Paket
              </dt>
              <dd className="mt-1 text-sm font-bold text-ink">{view.tierLabel}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Periode
              </dt>
              <dd className="mt-1 text-sm font-bold text-ink">{view.periodLabel}</dd>
            </div>
            {view.details.map((detail) => (
              <div key={detail.label}>
                <dt className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  {detail.label}
                </dt>
                <dd className="mt-1 text-sm font-bold text-ink">{detail.value}</dd>
              </div>
            ))}
          </dl>
        )}

        <p className="text-xs leading-5 text-ink-muted">
          Halaman ini hanya menampilkan status. Pengelolaan pembayaran atau perubahan paket belum
          tersedia.
        </p>
      </section>

      <section aria-labelledby="fitur-terpengaruh" className="space-y-4">
        <h2 id="fitur-terpengaruh" className="text-xl font-bold tracking-tight text-ink">
          Fitur yang memerlukan akses langganan
        </h2>
        <p className="text-sm leading-6 text-ink-muted">
          Contoh area yang memerlukan akses langganan aktif ketika penagihan diaktifkan:
        </p>
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel">
          {GATED_FEATURES.map((feature) => (
            <li key={feature.title} className="px-5 py-3">
              <p className="text-sm font-bold text-ink">{feature.title}</p>
              <p className="mt-0.5 text-xs leading-5 text-ink-muted">{feature.description}</p>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-wrap gap-3">
        <LinkButton to="/settings" variant="secondary">
          Kembali ke Pengaturan
        </LinkButton>
      </div>
    </>
  );
}

/** Satu halaman informasi status langganan org aktif; tanpa pemilih org bebas. */
export function BillingPage() {
  const { activeOrg, status: orgStatus, retry: retryOrgs } = useOrganizations();
  const query = useSubscriptionQuery(activeOrg?.id);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Langganan
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Status langganan
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-ink-muted">
            Informasi langganan untuk organisasi {activeOrg ? activeOrg.name : 'yang sedang aktif'}.
          </p>
        </div>
        <Badge>Informasi</Badge>
      </header>

      {orgStatus === 'error' && (
        <ErrorBox
          message="Daftar organisasi belum dapat dimuat. Coba lagi."
          onRetry={retryOrgs}
        />
      )}
      {orgStatus === 'empty' && (
        <EmptyState
          title="Belum ada organisasi aktif"
          description="Buat atau pilih organisasi untuk melihat status langganan."
          action={<LinkButton to="/organizations">Kelola organisasi</LinkButton>}
        />
      )}
      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <ErrorBox
          message={mapSettingsError(query.error, 'Status langganan belum dapat dimuat.')}
          onRetry={query.retry}
        />
      )}
      {query.status === 'ready' && query.subscription && (
        <BillingStatusPanel subscription={query.subscription} />
      )}
    </div>
  );
}
