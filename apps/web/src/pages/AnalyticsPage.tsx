import { useState } from 'react';
import { ANALYTICS_PRESETS, type AnalyticsPreset } from '../api/analytics';
import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import {
  useAlertRulesQuery,
  useAnalyticsSummaryQuery,
} from '../hooks/use-analytics-queries';

/** Ringkasan analitik dari data tersimpan; data kosong ditampilkan jujur tanpa angka nol palsu. */
export function AnalyticsPage() {
  const [days, setDays] = useState<AnalyticsPreset>(30);
  const query = useAnalyticsSummaryQuery(days);
  const alerts = useAlertRulesQuery();
  const maxSeries = Math.max(1, ...query.summary.series.map((p) => p.value));
  const maxChannel = Math.max(1, ...query.summary.channels.map((c) => c.value));

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            {query.summary.dataSourceLabel}
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Analitik
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            Lihat performa konten organisasi dalam rentang tanggal yang dipilih. Data
            ditampilkan hanya bila tersedia dari data tersimpan.
          </p>
        </div>
        <div role="group" aria-label="Rentang tanggal" className="flex flex-wrap gap-2">
          {ANALYTICS_PRESETS.map((preset) => (
            <Button
              key={preset}
              secondary
              aria-pressed={days === preset}
              onClick={() => setDays(preset)}
            >
              {preset} hari
            </Button>
          ))}
        </div>
      </header>

      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <section
          role="alert"
          className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
        >
          <div className="flex flex-col items-start gap-3">
            <Badge>Ringkasan belum termuat</Badge>
            <h2 className="text-lg font-bold text-ink">Analitik belum dapat dimuat</h2>
            <p className="max-w-xl text-sm leading-6 text-ink-muted">
              {query.error?.message ||
                'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.'}
            </p>
            <Button onClick={query.retry} className="mt-1">
              Coba lagi
            </Button>
          </div>
        </section>
      )}
      {query.status === 'empty' && (
        <EmptyState
          title="Belum ada data analitik untuk periode ini"
          description="Data performa belum tersedia. Terbitkan postingan untuk mulai mengumpulkan data."
          action={<LinkButton to="/posts/post">Buat postingan</LinkButton>}
        />
      )}
      {query.status === 'ready' && (
        <div className="space-y-8">
          {query.summary.kpis.length > 0 && (
            <section aria-labelledby="kpi-analitik" className="space-y-4">
              <h2 id="kpi-analitik" className="text-xl font-bold tracking-tight text-ink">
                Metrik utama
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {query.summary.kpis.map((kpi) => (
                  <div
                    key={kpi.metric}
                    className="rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
                  >
                    <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      {kpi.label}
                    </p>
                    <p className="mt-2 text-2xl font-bold tabular-nums tracking-tight text-ink">
                      {kpi.displayValue}
                    </p>
                    {kpi.percentageChange !== undefined && (
                      <p className="mt-1 text-xs font-medium text-ink-muted">
                        Perubahan: {kpi.percentageChange > 0 ? '+' : ''}
                        {kpi.percentageChange}%
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {query.summary.series.length > 0 && (
            <section
              aria-labelledby="seri-analitik"
              className="rounded-xl border border-line bg-panel p-6 shadow-panel"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="seri-analitik" className="text-lg font-bold text-ink">
                  Perkembangan harian
                </h2>
                <Badge>{query.summary.series[0]?.metricLabel}</Badge>
              </div>
              <ul className="mt-5 flex items-end gap-2 overflow-x-auto pb-2">
                {query.summary.series.map((point) => (
                  <li
                    key={point.label}
                    className="flex min-w-12 flex-1 flex-col items-center gap-2"
                  >
                    <span className="text-xs font-semibold tabular-nums text-ink-muted">
                      {point.value}
                    </span>
                    <div
                      role="img"
                      aria-label={`${point.label}: ${point.value} ${point.metricLabel}`}
                      className="w-full max-w-14 rounded-t-md bg-brand"
                      style={{
                        height: `${Math.max(6, Math.round((point.value / maxSeries) * 140))}px`,
                      }}
                    />
                    <span className="w-full truncate text-center text-[11px] text-ink-muted">
                      {/^\d{4}-\d{2}-\d{2}/.test(point.label)
                        ? point.label.slice(5, 10)
                        : point.label}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {query.summary.channels.length > 0 && (
            <section
              aria-labelledby="channel-analitik"
              className="rounded-xl border border-line bg-panel p-6 shadow-panel"
            >
              <h2 id="channel-analitik" className="text-lg font-bold text-ink">
                Rincian per channel
              </h2>
              <ul className="mt-4 divide-y divide-line-soft">
                {query.summary.channels.map((row) => (
                  <li key={row.name} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-semibold text-ink">{row.name}</span>
                      <span className="tabular-nums text-ink-muted">
                        {row.value} {row.metricLabel.toLowerCase()}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-soft">
                      <div
                        className="h-full rounded-full bg-brand"
                        style={{
                          width: `${Math.max(4, Math.round((row.value / maxChannel) * 100))}%`,
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <section aria-labelledby="aturan-peringatan" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="aturan-peringatan" className="text-xl font-bold tracking-tight text-ink">
            Aturan peringatan aktif
          </h2>
          <Badge>Informasi</Badge>
        </div>
        {alerts.status === 'loading' && <PageSkeleton />}
        {alerts.status === 'error' && (
          <p role="alert" className="text-sm text-danger">
            {alerts.error?.message || 'Aturan peringatan belum dapat dimuat.'}
          </p>
        )}
        {alerts.status === 'empty' && (
          <p className="text-sm text-ink-muted">Belum ada aturan peringatan aktif.</p>
        )}
        {alerts.status === 'ready' && (
          <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
            {alerts.rules.map((rule) => (
              <li
                key={`${rule.label}-${rule.channelName}-${rule.threshold}`}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink">{rule.label}</span>
                  <span className="text-ink-muted">· {rule.channelName}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="tabular-nums text-ink-muted">Ambang: {rule.threshold}</span>
                  <Badge tone={rule.enabled ? 'positive' : 'brand'}>
                    {rule.enabled ? 'Aktif' : 'Nonaktif'}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
