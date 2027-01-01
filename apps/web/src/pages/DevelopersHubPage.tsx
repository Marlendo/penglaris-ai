import { Badge, LinkButton } from '../components/ui/button';
import { Button } from '../components/ui/form/button';
import {
  buildDeveloperHubCards,
  type HubCardState,
} from '../api/developer-hub';
import { useApiKeysQuery, useShortlinksQuery } from '../hooks/use-shortlink-queries';
import { useWebhooksQuery } from '../hooks/use-webhooks-query';

export type { HubCardState } from '../api/developer-hub';

/** Tiga kartu mandiri: satu sumber gagal tidak menumbangkan kartu lain. */
export function DeveloperHubView({ cards }: { cards: readonly HubCardState[] }) {
  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Pengaturan
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Pengembang
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-ink-muted">
            Ringkasan dan tautan ke pengaturan kunci API, webhook, serta tautan pendek.
          </p>
        </div>
        <Badge>Ringkasan</Badge>
      </header>

      <div className="grid gap-4 lg:grid-cols-3">
        {cards.map((card) => (
          <section
            key={card.key}
            aria-labelledby={`hub-${card.key}`}
            className="flex flex-col justify-between gap-5 rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
          >
            <div className="space-y-3">
              <h2 id={`hub-${card.key}`} className="text-lg font-bold tracking-tight text-ink">
                {card.title}
              </h2>
              <p
                role={card.status === 'loading' ? 'status' : undefined}
                className={[
                  'text-sm font-semibold',
                  card.status === 'error' ? 'text-ink-muted' : 'text-brand-ink',
                ].join(' ')}
              >
                {card.summary}
              </p>
              {card.status === 'error' && card.onRetry && (
                <Button secondary onClick={card.onRetry}>
                  Coba lagi
                </Button>
              )}
              <p className="text-sm leading-6 text-ink-muted">{card.description}</p>
            </div>
            <LinkButton to={card.to} variant="secondary">
              {card.ctaLabel}
            </LinkButton>
          </section>
        ))}
      </div>
    </div>
  );
}

export function DevelopersHubPage() {
  const keys = useApiKeysQuery();
  const webhooks = useWebhooksQuery();
  const shortlinks = useShortlinksQuery();

  const cards = buildDeveloperHubCards({
    keys,
    webhooks,
    shortlinks,
  });

  return <DeveloperHubView cards={cards} />;
}
