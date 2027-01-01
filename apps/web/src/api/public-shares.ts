import { API_BASE } from './client';
import {
  formatMetric,
  knownFormat,
  labelOf,
  type MetricFormat,
} from './analytics';

/**
 * Kontrak aktual BE 4j (apps/api/src/routes/public-shares.ts + public-share-service.ts):
 * Semua endpoint TANPA auth, token-scoped, rate-limit 30/60s per token+IP,
 * respons sukses JSON mentah (BUKAN envelope {success,data}), error envelope generik.
 * Token dari URL hanya dipakai di path permintaan, TIDAK PERNAH dirender.
 */
export type PublicShareErrorCode = 'NOT_FOUND' | 'RATE_LIMITED' | 'NETWORK_ERROR' | 'ERROR';

export class PublicShareError extends Error {
  constructor(readonly code: PublicShareErrorCode) {
    super(code);
    this.name = 'PublicShareError';
  }
}

export const PUBLIC_SHARE_MESSAGES: Record<PublicShareErrorCode, string> = {
  NOT_FOUND: 'Konten tidak ditemukan atau tidak tersedia. Tautan mungkin telah kedaluwarsa atau dinonaktifkan.',
  RATE_LIMITED: 'Terlalu banyak permintaan. Coba lagi nanti.',
  NETWORK_ERROR: 'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.',
  ERROR: 'Laporan belum dapat dimuat. Coba lagi nanti.',
};

const path = (suffix: string, token: string) =>
  `${API_BASE}${suffix}/${encodeURIComponent(token)}`;

async function publicFetch(pathname: string): Promise<Response> {
  let response: Response;
  try {
    // Tanpa kredensial sesi & tanpa header org aktif untuk jalur publik.
    response = await fetch(pathname, {
      method: 'GET',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new PublicShareError('NETWORK_ERROR');
  }
  if (response.status === 404) throw new PublicShareError('NOT_FOUND');
  if (response.status === 429) throw new PublicShareError('RATE_LIMITED');
  if (!response.ok) throw new PublicShareError('ERROR');
  return response;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function humanDate(value: unknown, withTime = false): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' } : {}),
  }).format(date);
}

// ── Whitelist normalizers (hanya field yang boleh ditampilkan) ──

export interface PublicKpi {
  label: string;
  displayValue: string;
  percentageChange?: number;
}

export interface PublicAnalyticsReport {
  rangeLabel: string;
  kpis: PublicKpi[];
  series: Array<{ date: string; value: number; metricLabel: string }>;
  byChannel: Array<{ name: string; kpis: PublicKpi[] }>;
}

export function normalizePublicAnalyticsReport(payload: unknown): PublicAnalyticsReport {
  const obj = asRecord(payload) || {};
  const range = asRecord(obj.range);
  const rangeLabel =
    range && typeof range.from === 'string' && typeof range.to === 'string'
      ? `${humanDate(range.from)} – ${humanDate(range.to)}`
      : 'Rentang tidak tersedia';

  const kpis: PublicKpi[] = Array.isArray(obj.kpis)
    ? obj.kpis
        .map((entry): PublicKpi | null => {
          const k = asRecord(entry);
          if (!k) return null;
          const metric = typeof k.metric === 'string' ? k.metric : '';
          const total = finiteNumber(k.total);
          if (!metric || total === null) return null;
          const format = knownFormat(k.format);
          return {
            label: labelOf(metric, k.label),
            displayValue: formatMetric(total, format as MetricFormat),
            ...(finiteNumber(k.percentageChange) !== null
              ? { percentageChange: finiteNumber(k.percentageChange)! }
              : {}),
          };
        })
        .filter((k): k is PublicKpi => k !== null)
    : [];

  const seriesMap = asRecord(obj.series);
  const firstMetric = Object.keys(seriesMap || {})[0] || '';
  const rawPoints = firstMetric && Array.isArray(seriesMap?.[firstMetric])
    ? (seriesMap![firstMetric] as unknown[])
    : [];
  const series = rawPoints
    .map((entry): PublicAnalyticsReport['series'][number] | null => {
      const p = asRecord(entry);
      if (!p) return null;
      const date = typeof p.date === 'string' ? p.date : '';
      const value = finiteNumber(p.value);
      if (!date || value === null) return null;
      return { date, value, metricLabel: labelOf(firstMetric, undefined) };
    })
    .filter((p): p is PublicAnalyticsReport['series'][number] => p !== null);

  const byChannel: PublicAnalyticsReport['byChannel'] = Array.isArray(obj.byChannel)
    ? obj.byChannel
        .map((entry): PublicAnalyticsReport['byChannel'][number] | null => {
          const c = asRecord(entry);
          if (!c || typeof c.name !== 'string') return null;
          const channelKpis: PublicKpi[] = Array.isArray(c.kpis)
            ? c.kpis
                .map((k): PublicKpi | null => {
                  const item = asRecord(k);
                  if (!item) return null;
                  const metric = typeof item.metric === 'string' ? item.metric : '';
                  const total = finiteNumber(item.total);
                  if (!metric || total === null) return null;
                  return {
                    label: labelOf(metric, item.label),
                    displayValue: formatMetric(total, 'number'),
                  };
                })
                .filter((k): k is PublicKpi => k !== null)
            : [];
          return { name: c.name, kpis: channelKpis };
        })
        .filter((c): c is PublicAnalyticsReport['byChannel'][number] => c !== null)
    : [];

  return { rangeLabel, kpis, series, byChannel };
}

const POST_STATE_LABELS: Record<string, string> = {
  DRAFT: 'Draf',
  QUEUE: 'Terjadwal',
  PUBLISHING: 'Sedang terbit',
  PUBLISHED: 'Terbit',
  ERROR: 'Gagal terbit',
};

export interface PublicCampaignReport {
  name: string;
  description?: string;
  dateLabel: string;
  stateSummary: Array<{ label: string; count: number }>;
  posts: Array<{
    title?: string;
    content: string;
    stateLabel: string;
    dateLabel: string;
    channelName: string;
  }>;
}

export function normalizePublicCampaignReport(payload: unknown): PublicCampaignReport {
  const obj = asRecord(payload) || {};
  const campaign = asRecord(obj.campaign) || {};
  const stateCounts = asRecord(obj.stateCounts) || {};
  const stateSummary = Object.entries(stateCounts)
    .map(([state, count]) => ({
      label: POST_STATE_LABELS[state],
      count: finiteNumber(count),
    }))
    .filter(
      (entry): entry is { label: string; count: number } =>
        Boolean(entry.label) && entry.count !== null,
    );

  const posts: PublicCampaignReport['posts'] = Array.isArray(obj.posts)
    ? obj.posts
        .map((entry): PublicCampaignReport['posts'][number] | null => {
          const p = asRecord(entry);
          if (!p) return null;
          const integration = asRecord(p.integration);
          const state = typeof p.state === 'string' ? p.state : '';
          return {
            ...(typeof p.title === 'string' && p.title ? { title: p.title } : {}),
            content: typeof p.content === 'string' ? p.content : '',
            stateLabel: POST_STATE_LABELS[state] || 'Status tidak diketahui',
            dateLabel: humanDate(p.publishDate, true),
            channelName:
              typeof integration?.name === 'string' ? integration.name : 'Channel',
          };
        })
        .filter((p): p is PublicCampaignReport['posts'][number] => p !== null)
    : [];

  return {
    name: typeof campaign.name === 'string' ? campaign.name : 'Kampanye bersama',
    ...(typeof campaign.description === 'string' && campaign.description
      ? { description: campaign.description }
      : {}),
    dateLabel:
      campaign.startDate || campaign.endDate
        ? `${humanDate(campaign.startDate)} – ${humanDate(campaign.endDate)}`
        : 'Tanggal belum ditentukan',
    stateSummary,
    posts,
  };
}

export interface PublicDesignMetadata {
  name: string;
  width: number;
  height: number;
  updatedAtLabel: string;
  expiresAtLabel: string;
}

export function normalizePublicDesignMetadata(payload: unknown): PublicDesignMetadata | null {
  const obj = asRecord(payload);
  if (!obj || typeof obj.name !== 'string') return null;
  const width = finiteNumber(obj.width);
  const height = finiteNumber(obj.height);
  return {
    name: obj.name,
    width: width ?? 0,
    height: height ?? 0,
    updatedAtLabel: humanDate(obj.updatedAt, true),
    expiresAtLabel: humanDate(obj.expiresAt, true),
  };
}

export const publicShareApi = {
  async report(kind: 'analytics' | 'campaign' | 'design', token: string): Promise<unknown> {
    const suffix =
      kind === 'analytics'
        ? '/public/analytics-report'
        : kind === 'campaign'
          ? '/public/campaign-report'
          : '/public/design-share';
    const response = await publicFetch(path(suffix, token));
    return response.json();
  },
  /** Blob pratinjau; 404 → null (pratinjau tidak tersedia, tanpa gambar palsu). */
  async designPreview(token: string): Promise<Blob | null> {
    let response: Response;
    try {
      response = await fetch(`${path('/public/design-share', token)}/preview`, {
        method: 'GET',
        credentials: 'omit',
        headers: { Accept: 'image/*, application/json' },
      });
    } catch {
      throw new PublicShareError('NETWORK_ERROR');
    }
    if (response.status === 404) return null;
    if (response.status === 429) throw new PublicShareError('RATE_LIMITED');
    if (!response.ok) throw new PublicShareError('ERROR');
    return response.blob();
  },
};
