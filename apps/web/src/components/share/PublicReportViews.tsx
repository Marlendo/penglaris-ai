import { Badge } from '../ui/button';
import type {
  PublicAnalyticsReport,
  PublicCampaignReport,
  PublicDesignMetadata,
} from '../../api/public-shares';

export function PublicAnalyticsView({ report }: { report: PublicAnalyticsReport }) {
  if (!report.kpis.length && !report.series.length && !report.byChannel.length) {
    return (
      <p className="rounded-xl border border-line bg-panel p-6 text-sm leading-6 text-ink-muted">
        Belum ada data analitik untuk periode ini.
      </p>
    );
  }

  return (
    <div className="space-y-8">
      <p className="text-sm text-ink-muted">Periode: {report.rangeLabel}</p>

      {report.kpis.length > 0 && (
        <section aria-labelledby="share-kpi" className="space-y-3">
          <h2 id="share-kpi" className="text-lg font-bold text-ink">
            Metrik utama
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {report.kpis.map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-xl border border-line-soft bg-panel p-4 shadow-panel"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  {kpi.label}
                </p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-ink">
                  {kpi.displayValue}
                </p>
                {kpi.percentageChange !== undefined && (
                  <p className="mt-1 text-xs text-ink-muted">
                    Perubahan: {kpi.percentageChange > 0 ? '+' : ''}
                    {kpi.percentageChange}%
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {report.series.length > 0 && (
        <section
          aria-labelledby="share-seri"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="share-seri" className="text-lg font-bold text-ink">
              Perkembangan harian
            </h2>
            <Badge>{report.series[0]?.metricLabel}</Badge>
          </div>
          <table className="mt-4 w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line-soft text-xs uppercase tracking-wider text-ink-muted">
                <th className="py-2 font-semibold">Tanggal</th>
                <th className="py-2 text-right font-semibold">
                  {report.series[0]?.metricLabel}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {report.series.map((point) => (
                <tr key={point.date}>
                  <td className="py-2 text-ink-muted">{point.date}</td>
                  <td className="py-2 text-right font-semibold tabular-nums text-ink">
                    {point.value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {report.byChannel.length > 0 && (
        <section
          aria-labelledby="share-channel"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h2 id="share-channel" className="text-lg font-bold text-ink">
            Rincian per channel
          </h2>
          <ul className="mt-4 divide-y divide-line-soft">
            {report.byChannel.map((channel) => (
              <li key={channel.name} className="space-y-2 py-3">
                <p className="text-sm font-bold text-ink">{channel.name}</p>
                <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-muted">
                  {channel.kpis.map((kpi) => (
                    <li key={kpi.label}>
                      <span className="font-semibold text-ink">{kpi.label}:</span>{' '}
                      {kpi.displayValue}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function PublicCampaignView({ report }: { report: PublicCampaignReport }) {
  return (
    <div className="space-y-8">
      <header className="space-y-2 rounded-xl border border-line bg-panel p-6 shadow-panel">
        <h2 className="text-2xl font-bold tracking-tight text-ink">{report.name}</h2>
        <p className="text-sm text-ink-muted">{report.dateLabel}</p>
        {report.description && (
          <p className="whitespace-pre-wrap text-sm leading-6 text-ink">
            {report.description}
          </p>
        )}
      </header>

      <section aria-labelledby="share-ringkasan" className="space-y-3">
        <h2 id="share-ringkasan" className="text-lg font-bold text-ink">
          Ringkasan postingan
        </h2>
        {report.stateSummary.filter((entry) => entry.count > 0).length === 0 ? (
          <p className="text-sm text-ink-muted">Belum ada postingan pada kampanye ini.</p>
        ) : (
          <ul className="flex flex-wrap gap-3">
            {report.stateSummary
              .filter((entry) => entry.count > 0)
              .map((entry) => (
                <li
                  key={entry.label}
                  className="rounded-lg border border-line-soft bg-panel px-3 py-2 text-sm"
                >
                  <span className="font-semibold text-ink">{entry.label}:</span>{' '}
                  <span className="tabular-nums text-ink-muted">{entry.count}</span>
                </li>
              ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="share-postingan" className="space-y-3">
        <h2 id="share-postingan" className="text-lg font-bold text-ink">
          Postingan kampanye
        </h2>
        {report.posts.length === 0 ? (
          <p className="text-sm text-ink-muted">Belum ada postingan untuk ditampilkan.</p>
        ) : (
          <ul className="space-y-3">
            {report.posts.map((post, index) => (
              <li
                key={`${post.title || post.content}-${index}`}
                className="rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
              >
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  <Badge>{post.stateLabel}</Badge>
                  <span>{post.channelName}</span>
                  <span>· {post.dateLabel}</span>
                </div>
                {post.title && (
                  <h3 className="mt-3 text-base font-bold text-ink">{post.title}</h3>
                )}
                {post.content && (
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-ink">
                    {post.content}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function PublicDesignView({
  report,
  preview,
}: {
  report: PublicDesignMetadata;
  preview: {
    status: 'loading' | 'ready' | 'unavailable' | 'error';
    url: string | null;
    message: string | null;
    onRetry: () => void;
  };
}) {
  return (
    <div className="space-y-6">
      <section className="space-y-2 rounded-xl border border-line bg-panel p-6 shadow-panel">
        <h2 className="text-2xl font-bold tracking-tight text-ink">{report.name}</h2>
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm text-ink-muted">
          <div>
            <dt className="font-semibold text-ink">Ukuran</dt>
            <dd>
              {report.width > 0 && report.height > 0
                ? `${report.width} × ${report.height}`
                : 'Ukuran tidak tersedia'}
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ink">Terakhir diperbarui</dt>
            <dd>{report.updatedAtLabel}</dd>
          </div>
          <div>
            <dt className="font-semibold text-ink">Berlaku hingga</dt>
            <dd>{report.expiresAtLabel}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="share-pratinjau" className="space-y-3">
        <h2 id="share-pratinjau" className="text-lg font-bold text-ink">
          Pratinjau desain
        </h2>
        {preview.status === 'loading' && (
          <div
            role="status"
            className="h-64 animate-pulse rounded-xl border border-line bg-soft"
          />
        )}
        {preview.status === 'ready' && preview.url && (
          <div className="overflow-hidden rounded-xl border border-line bg-panel p-3 shadow-panel">
            <img
              src={preview.url}
              alt={`Pratinjau ${report.name}`}
              className="mx-auto max-h-[70vh] w-auto max-w-full rounded-lg object-contain"
            />
          </div>
        )}
        {preview.status === 'unavailable' && (
          <p className="rounded-xl border border-line bg-panel p-6 text-sm leading-6 text-ink-muted">
            Pratinjau tidak tersedia untuk tautan ini.
          </p>
        )}
        {preview.status === 'error' && (
          <div
            role="alert"
            className="flex flex-col items-start gap-3 rounded-xl border border-line bg-danger-tint p-6 text-sm leading-6 text-danger"
          >
            <p>{preview.message || 'Pratinjau belum dapat dimuat.'}</p>
            <button
              type="button"
              onClick={preview.onRetry}
              className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-ink"
            >
              Coba lagi
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
