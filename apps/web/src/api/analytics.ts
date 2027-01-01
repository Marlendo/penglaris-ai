import { apiRequest } from './client';

/**
 * Kontrak aktual BE 4i (apps/api/src/routes/engagement.ts + analytics-read-service.ts):
 * - GET /analytics/summary?from=YYYY-MM-DD&to=YYYY-MM-DD&integrations=...
 *   → { summary: { range, dataSource:'snapshots', empty,
 *       kpis:[{metric,label,format,total,previousTotal,percentageChange,sparkline?}],
 *       series:{[metric]:[{date,value}]},
 *       byChannel:[{name,identifier,kpis:[{metric,label,total}]}] } }
 * - GET /analytics/posts/:id?date=YYYY-MM-DD
 *   → { analytics: { dataSource:'snapshots', empty,
 *       metrics:[{metric,label,format,total,latest:{date,value},snapshots}], series } }
 * - GET /analytics/alert-rules?enabled=true → { alertRules: [...] }
 * Path canonical /analytics dipakai (bukan alias /public/v1/analytics/...).
 */
export const ANALYTICS_PRESETS = [7, 30, 90] as const;
export type AnalyticsPreset = (typeof ANALYTICS_PRESETS)[number];

/** Label jujur tanpa istilah engine/teknis mentah ke pengguna. */
export const DATA_SOURCE_LABEL = 'Dari data tersimpan';

export function analyticsRange(days: AnalyticsPreset): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

/** Terjemahan manusiawi untuk metrik yang dikenali; fallback ke `label` dari BE. */
const METRIC_LABEL_ID: Record<string, string> = {
  impressions: 'Impresi',
  unique_impressions: 'Impresi unik',
  reach: 'Jangkauan',
  engagement: 'Interaksi',
  likes: 'Suka',
  comments: 'Komentar',
  shares: 'Pembagian',
  saves: 'Simpanan',
  replies: 'Balasan',
  retweets: 'Retweet',
  quotes: 'Kutipan',
  bookmarks: 'Markah',
  views: 'Tayangan',
  clicks: 'Klik',
  followers: 'Pengikut',
  page_views: 'Tampilan halaman',
  video_views: 'Tayangan video',
  minutes_watched: 'Menit ditonton',
  avg_view_percentage: 'Rata-rata persentase tontonan',
  subscribers_gained: 'Pelanggan baru',
  subscribers_lost: 'Pelanggan berhenti',
};

export type MetricFormat = 'number' | 'percent' | 'currency' | 'time';

export interface AnalyticsKpi {
  metric: string;
  label: string;
  format: MetricFormat;
  total: number;
  displayValue: string;
  percentageChange?: number;
}

export interface AnalyticsPoint {
  label: string;
  value: number;
  metricLabel: string;
}

export interface AnalyticsChannelRow {
  name: string;
  value: number;
  metricLabel: string;
}

export interface AnalyticsSummary {
  hasData: boolean;
  dataSourceLabel: string;
  kpis: AnalyticsKpi[];
  series: AnalyticsPoint[];
  channels: AnalyticsChannelRow[];
  range?: { from: string; to: string };
}

export interface PostAnalytics {
  hasData: boolean;
  dataSourceLabel: string;
  metrics: AnalyticsKpi[];
  series: AnalyticsPoint[];
}

export interface AlertRuleDisplay {
  label: string;
  channelName: string;
  threshold: number;
  enabled: boolean;
}

const EMPTY_SUMMARY: AnalyticsSummary = {
  hasData: false,
  dataSourceLabel: DATA_SOURCE_LABEL,
  kpis: [],
  series: [],
  channels: [],
};

const EMPTY_POST: PostAnalytics = {
  hasData: false,
  dataSourceLabel: DATA_SOURCE_LABEL,
  metrics: [],
  series: [],
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function formatMetric(value: number, format: MetricFormat): string {
  const formatted = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(value);
  return format === 'percent' ? `${formatted}%` : formatted;
}

export function knownFormat(value: unknown): MetricFormat {
  return value === 'percent' || value === 'currency' || value === 'time' ? value : 'number';
}

export function labelOf(metric: string, backendLabel: unknown): string {
  if (typeof backendLabel === 'string' && backendLabel) {
    return METRIC_LABEL_ID[metric] || backendLabel;
  }
  return METRIC_LABEL_ID[metric] || metric;
}

function normalizeKpi(entry: unknown): AnalyticsKpi | null {
  const obj = asRecord(entry);
  if (!obj) return null;
  const metric = typeof obj.metric === 'string' ? obj.metric : '';
  const total = finiteNumber(obj.total);
  if (!metric || total === null) return null;
  const format = knownFormat(obj.format);
  return {
    metric,
    label: labelOf(metric, obj.label),
    format,
    total,
    displayValue: formatMetric(total, format),
    ...(finiteNumber(obj.percentageChange) !== null
      ? { percentageChange: finiteNumber(obj.percentageChange)! }
      : {}),
  };
}

function normalizeSeriesMap(series: unknown, fallbackMetric = ''): AnalyticsPoint[] {
  const map = asRecord(series);
  if (!map) return [];
  const metric = Object.keys(map)[0] || fallbackMetric;
  const points = Array.isArray(map[metric]) ? (map[metric] as unknown[]) : [];
  return points
    .map((entry): AnalyticsPoint | null => {
      const obj = asRecord(entry);
      if (!obj) return null;
      const label = typeof obj.date === 'string' ? obj.date : '';
      const value = finiteNumber(obj.value);
      if (!label || value === null) return null;
      return { label, value, metricLabel: labelOf(metric, undefined) };
    })
    .filter((p): p is AnalyticsPoint => p !== null);
}

function normalizeChannelRows(rows: unknown): AnalyticsChannelRow[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((entry): AnalyticsChannelRow | null => {
      const obj = asRecord(entry);
      if (!obj) return null;
      const name = typeof obj.name === 'string' ? obj.name : '';
      if (!name) return null;
      const kpis = Array.isArray(obj.kpis) ? obj.kpis : [];
      const first = kpis.map(normalizeKpi).find((k): k is AnalyticsKpi => k !== null);
      if (!first) return null;
      // `identifier` sengaja tidak dipakai: tampilkan nama channel manusiawi saja.
      return { name, value: first.total, metricLabel: first.label };
    })
    .filter((c): c is AnalyticsChannelRow => c !== null);
}

export function normalizeAnalytics(payload: unknown): AnalyticsSummary {
  const inner = asRecord(payload);
  const summary = asRecord(inner && 'summary' in inner ? inner.summary : payload);
  if (!summary || summary.empty === true) return EMPTY_SUMMARY;

  const kpis = Array.isArray(summary.kpis)
    ? summary.kpis.map(normalizeKpi).filter((k): k is AnalyticsKpi => k !== null)
    : [];
  const series = normalizeSeriesMap(summary.series, kpis[0]?.metric || '');
  const channels = normalizeChannelRows(summary.byChannel);
  const range = asRecord(summary.range);
  return {
    hasData: kpis.length > 0 || series.length > 0 || channels.length > 0,
    dataSourceLabel: DATA_SOURCE_LABEL,
    kpis,
    series,
    channels,
    ...(range && typeof range.from === 'string' && typeof range.to === 'string'
      ? { range: { from: range.from, to: range.to } }
      : {}),
  };
}

export function normalizePostAnalytics(payload: unknown): PostAnalytics {
  const inner = asRecord(payload);
  const data = asRecord(inner && 'analytics' in inner ? inner.analytics : payload);
  if (!data || data.empty === true) return EMPTY_POST;

  const metrics = Array.isArray(data.metrics)
    ? data.metrics.map(normalizeKpi).filter((k): k is AnalyticsKpi => k !== null)
    : [];
  return {
    hasData: metrics.length > 0,
    dataSourceLabel: DATA_SOURCE_LABEL,
    metrics,
    series: normalizeSeriesMap(data.series, metrics[0]?.metric || ''),
  };
}

export function normalizeAlertRules(payload: unknown): AlertRuleDisplay[] {
  const obj = asRecord(payload);
  const raw = obj && Array.isArray(obj.alertRules) ? obj.alertRules : [];
  return raw
    .map((entry): AlertRuleDisplay | null => {
      const r = asRecord(entry);
      if (!r) return null;
      const metric = typeof r.metric === 'string' ? r.metric : '';
      const threshold = finiteNumber(r.threshold);
      if (!metric || threshold === null) return null;
      return {
        label: labelOf(metric, r.label),
        channelName: typeof r.channelName === 'string' && r.channelName ? r.channelName : 'Semua channel',
        threshold,
        enabled: r.enabled === true,
      };
    })
    .filter((r): r is AlertRuleDisplay => r !== null);
}

export const analyticsApi = {
  summary: (days: AnalyticsPreset, integrations?: string) => {
    const { from, to } = analyticsRange(days);
    const query = new URLSearchParams({ from, to });
    if (integrations) query.set('integrations', integrations);
    return apiRequest<unknown>(`/analytics/summary?${query}`).then(normalizeAnalytics);
  },
  post: (postId: string, date?: string) => {
    const query = date ? `?${new URLSearchParams({ date })}` : '';
    return apiRequest<unknown>(`/analytics/posts/${encodeURIComponent(postId)}${query}`).then(
      normalizePostAnalytics,
    );
  },
  alertRules: (enabledOnly = true) =>
    apiRequest<unknown>(`/analytics/alert-rules?enabled=${enabledOnly ? 'true' : 'false'}`).then(
      normalizeAlertRules,
    ),
};
