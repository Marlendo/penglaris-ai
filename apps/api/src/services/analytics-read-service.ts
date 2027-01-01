import { and, asc, desc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import {
  analyticsAlertRules,
  analyticsSnapshots,
  integrations,
  postAnalyticsSnapshots,
  posts,
} from '@penglaris/db';
import { dayIso, metricInfo, round, sortMetrics } from '../lib/analytics-metrics';

const DAY_MS = 86_400_000;
const MAX_WINDOW_DAYS = 366;

export interface DateRange {
  from: string;
  to: string;
  fromMs: number;
  toMs: number;
  days: number;
}

export function parseDateRange(from?: string, to?: string): DateRange {
  const isoDate = /^\d{4}-\d{2}-\d{2}$/;
  const todayMs = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  const toStr = to ?? new Date(todayMs).toISOString().slice(0, 10);
  const fromStr = from ?? new Date(todayMs - 29 * DAY_MS).toISOString().slice(0, 10);
  if (!isoDate.test(fromStr) || !isoDate.test(toStr)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Format tanggal harus YYYY-MM-DD.');
  }
  const fromMs = Date.parse(`${fromStr}T00:00:00.000Z`);
  const toMs = Date.parse(`${toStr}T00:00:00.000Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Tanggal akhir tidak boleh sebelum tanggal mulai.');
  }
  const days = Math.floor((toMs - fromMs) / DAY_MS) + 1;
  if (days > MAX_WINDOW_DAYS) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Rentang tanggal maksimal 366 hari.');
  }
  return { from: fromStr, to: toStr, fromMs, toMs, days };
}

function pctChange(current: number, previous: number): number {
  if (previous === 0) return current === 0 ? 0 : 100;
  return round(((current - previous) / previous) * 100);
}

export class AnalyticsReadService {
  constructor(private readonly db: LocalDbClient) {}

  private orgIntegrationMap(orgId: string) {
    const rows = this.db
      .select({
        id: integrations.id,
        name: integrations.name,
        providerIdentifier: integrations.providerIdentifier,
      })
      .from(integrations)
      .where(and(eq(integrations.organizationId, orgId), isNull(integrations.deletedAt)))
      .all();
    return new Map(rows.map((row) => [row.id, row]));
  }

  private resolveIntegrationIds(
    integrationsParam: string | undefined,
    orgChannels: Map<string, { name: string; providerIdentifier: string }>,
  ): string[] {
    if (!integrationsParam) return Array.from(orgChannels.keys());
    const requested = integrationsParam.split(',').map((s) => s.trim()).filter(Boolean);
    const unknown = requested.filter((id) => !orgChannels.has(id));
    if (unknown.length > 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Channel tidak ditemukan pada organisasi ini.');
    }
    return Array.from(new Set(requested));
  }

  /**
   * Agregasi jujur dari `analytics_snapshots` tersimpan:
   * total = SUM(value) per metric pada rentang [from 00:00 UTC, to 23:59:59.999 UTC],
   * series = SUM(value) per (metric, tanggal UTC),
   * byChannel = SUM(value) per (channel, metric) dengan nama/identifier display saja.
   */
  summary(orgId: string, range: DateRange, integrationsParam?: string) {
    const orgChannels = this.orgIntegrationMap(orgId);
    const channelIds = this.resolveIntegrationIds(integrationsParam, orgChannels);

    const empty = {
      range: { from: range.from, to: range.to },
      dataSource: 'snapshots',
      empty: true,
      kpis: [],
      series: {},
      byChannel: [],
    };
    if (channelIds.length === 0) return empty;

    const conditions = [
      eq(analyticsSnapshots.organizationId, orgId),
      gte(analyticsSnapshots.date, new Date(range.fromMs)),
      lte(analyticsSnapshots.date, new Date(range.toMs + DAY_MS - 1)),
      inArray(analyticsSnapshots.integrationId, channelIds),
    ];
    const rows = this.db.select().from(analyticsSnapshots).where(and(...conditions)).all();
    if (rows.length === 0) return empty;

    const prevFrom = range.fromMs - range.days * DAY_MS;
    const prevTo = range.fromMs - 1;
    const prevRows = this.db
      .select()
      .from(analyticsSnapshots)
      .where(
        and(
          eq(analyticsSnapshots.organizationId, orgId),
          gte(analyticsSnapshots.date, new Date(prevFrom)),
          lte(analyticsSnapshots.date, new Date(prevTo)),
          inArray(analyticsSnapshots.integrationId, channelIds),
        ),
      )
      .all();

    const totals = new Map<string, number>();
    const prevTotals = new Map<string, number>();
    const series: Record<string, { date: string; value: number }[]> = {};
    const byChannel = new Map<string, Map<string, number>>();

    for (const row of rows) {
      totals.set(row.metric, (totals.get(row.metric) ?? 0) + row.value);
      const date = dayIso(row.date.getTime());
      (series[row.metric] ??= []).push({ date, value: round(row.value) });
      const perChannel = byChannel.get(row.integrationId) ?? new Map<string, number>();
      perChannel.set(row.metric, (perChannel.get(row.metric) ?? 0) + row.value);
      byChannel.set(row.integrationId, perChannel);
    }
    for (const row of prevRows) {
      prevTotals.set(row.metric, (prevTotals.get(row.metric) ?? 0) + row.value);
    }
    for (const key of Object.keys(series)) {
      series[key].sort((a, b) => a.date.localeCompare(b.date));
    }

    const metrics = sortMetrics(Array.from(totals.keys()));
    return {
      range: { from: range.from, to: range.to },
      dataSource: 'snapshots',
      empty: false,
      kpis: metrics.map((metric) => {
        const total = round(totals.get(metric) ?? 0);
        const previousTotal = round(prevTotals.get(metric) ?? 0);
        const info = metricInfo(metric);
        return {
          metric,
          label: info.label,
          format: info.format,
          total,
          previousTotal,
          percentageChange: pctChange(total, previousTotal),
          sparkline: series[metric] ?? [],
        };
      }),
      series,
      byChannel: Array.from(byChannel.entries()).map(([channelId, perMetric]) => {
        const channel = orgChannels.get(channelId)!;
        return {
          name: channel.name,
          identifier: channel.providerIdentifier,
          kpis: metrics.map((metric) => ({
            metric,
            label: metricInfo(metric).label,
            total: round(perMetric.get(metric) ?? 0),
          })),
        };
      }),
    };
  }

  /** Agregasi jujur dari `post_analytics_snapshots` untuk satu post milik org. */
  postDetail(orgId: string, postId: string, range?: DateRange) {
    const post = this.db
      .select({ id: posts.id, title: posts.title, state: posts.state, publishDate: posts.publishDate })
      .from(posts)
      .where(and(eq(posts.id, postId), eq(posts.organizationId, orgId), isNull(posts.deletedAt)))
      .get();
    if (!post) throw new AppError(404, 'NOT_FOUND', 'Postingan tidak ditemukan.');

    const conditions = [
      eq(postAnalyticsSnapshots.organizationId, orgId),
      eq(postAnalyticsSnapshots.postId, postId),
    ];
    if (range) {
      conditions.push(
        gte(postAnalyticsSnapshots.date, new Date(range.fromMs)),
        lte(postAnalyticsSnapshots.date, new Date(range.toMs + DAY_MS - 1)),
      );
    }
    const rows = this.db
      .select()
      .from(postAnalyticsSnapshots)
      .where(and(...conditions))
      .orderBy(asc(postAnalyticsSnapshots.date))
      .all();

    const totals = new Map<string, number>();
    const latest = new Map<string, { date: string; value: number }>();
    const counts = new Map<string, number>();
    const series: Record<string, { date: string; value: number }[]> = {};
    for (const row of rows) {
      const date = dayIso(row.date.getTime());
      totals.set(row.metric, (totals.get(row.metric) ?? 0) + row.value);
      counts.set(row.metric, (counts.get(row.metric) ?? 0) + 1);
      latest.set(row.metric, { date, value: round(row.value) });
      (series[row.metric] ??= []).push({ date, value: round(row.value) });
    }

    const metrics = sortMetrics(Array.from(totals.keys())).map((metric) => {
      const info = metricInfo(metric);
      return {
        metric,
        label: info.label,
        format: info.format,
        total: round(totals.get(metric) ?? 0),
        latest: latest.get(metric) ?? null,
        snapshots: counts.get(metric) ?? 0,
      };
    });

    return {
      post: {
        postId: post.id,
        title: post.title,
        state: post.state,
        publishDate: post.publishDate.toISOString(),
      },
      range: range ? { from: range.from, to: range.to } : null,
      dataSource: 'snapshots',
      empty: rows.length === 0,
      metrics,
      series,
    };
  }

  /** Read-only daftar aturan alert milik org (tanpa engine alert di phase ini). */
  alertRules(orgId: string, enabledOnly = false) {
    const conditions = [eq(analyticsAlertRules.organizationId, orgId)];
    if (enabledOnly) conditions.push(eq(analyticsAlertRules.enabled, true));
    const rows = this.db
      .select()
      .from(analyticsAlertRules)
      .where(and(...conditions))
      .orderBy(desc(analyticsAlertRules.createdAt))
      .all();
    const channelNames = new Map(
      this.db
        .select({ id: integrations.id, name: integrations.name })
        .from(integrations)
        .where(eq(integrations.organizationId, orgId))
        .all()
        .map((row) => [row.id, row.name]),
    );
    return rows.map((row) => ({
      id: row.id,
      metric: row.metric,
      label: metricInfo(row.metric).label,
      comparator: row.comparator,
      threshold: row.threshold,
      direction: row.direction,
      enabled: row.enabled ?? false,
      channelName: row.integrationId ? channelNames.get(row.integrationId) ?? null : null,
      lastFiredAt: row.lastFiredAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }
}
