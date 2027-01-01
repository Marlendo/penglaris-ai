import { and, asc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import {
  analyticsShares,
  analyticsSnapshots,
  campaignItems,
  campaigns,
  designShares,
  designs,
  files,
  integrations,
  posts,
  sets,
} from '@penglaris/db';
import { ALLOWED_MIME_TYPES, readBlob } from '../lib/media-storage';
import { ENTITY_ENUM_TO_SLUG } from '../lib/campaign-entities';

const NOT_FOUND_MESSAGE = 'Tautan atau laporan tidak ditemukan.';
const DAY_MS = 86_400_000;

const METRIC_LABELS: Record<string, { label: string; format: 'number' | 'percent' | 'currency' | 'time' }> = {
  impressions: { label: 'Impressions', format: 'number' },
  unique_impressions: { label: 'Unique Impressions', format: 'number' },
  reach: { label: 'Reach', format: 'number' },
  engagement: { label: 'Engagement', format: 'number' },
  likes: { label: 'Likes', format: 'number' },
  comments: { label: 'Comments', format: 'number' },
  shares: { label: 'Shares', format: 'number' },
  saves: { label: 'Saves', format: 'number' },
  replies: { label: 'Replies', format: 'number' },
  retweets: { label: 'Retweets', format: 'number' },
  quotes: { label: 'Quotes', format: 'number' },
  bookmarks: { label: 'Bookmarks', format: 'number' },
  views: { label: 'Views', format: 'number' },
  clicks: { label: 'Clicks', format: 'number' },
  followers: { label: 'Followers', format: 'number' },
  page_views: { label: 'Page Views', format: 'number' },
  video_views: { label: 'Video Views', format: 'number' },
  minutes_watched: { label: 'Estimated Minutes Watched', format: 'number' },
  avg_view_percentage: { label: 'Average View Percentage', format: 'percent' },
  subscribers_gained: { label: 'Subscribers Gained', format: 'number' },
  subscribers_lost: { label: 'Subscribers Lost', format: 'number' },
};

const PRIMARY_METRICS = ['views', 'impressions', 'video_views', 'likes', 'comments', 'clicks'];
const POST_STATES = ['DRAFT', 'QUEUE', 'PUBLISHING', 'PUBLISHED', 'ERROR'] as const;

function dayIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function pctChange(current: number, previous: number): number {
  if (previous === 0) return current === 0 ? 0 : 100;
  return round(((current - previous) / previous) * 100);
}

function notFound(): never {
  throw new AppError(404, 'NOT_FOUND', NOT_FOUND_MESSAGE);
}

export interface PublicPreviewBytes {
  bytes: Uint8Array;
  mimeType: string;
  name: string;
}

export class PublicShareService {
  constructor(private readonly db: LocalDbClient) {}

  // ── Analytics report ─────────────────────────────────────────

  analyticsReport(token: string) {
    const share = this.db.select().from(analyticsShares).where(eq(analyticsShares.token, token)).get();
    if (!share || share.enabled !== true) notFound();

    const config = (share.config ?? {}) as { integrations?: unknown; rangePreset?: unknown };
    const days =
      config.rangePreset === '7d' ? 7 : config.rangePreset === '90d' ? 90 : 30;
    const todayStart = Math.floor(Date.now() / DAY_MS) * DAY_MS;
    const fromMs = todayStart - (days - 1) * DAY_MS;
    const toMs = todayStart + DAY_MS - 1;
    const prevFromMs = fromMs - days * DAY_MS;
    const prevToMs = fromMs - 1;

    const orgIntegrations = this.db
      .select({ id: integrations.id, name: integrations.name, providerIdentifier: integrations.providerIdentifier })
      .from(integrations)
      .where(and(eq(integrations.organizationId, share.organizationId), isNull(integrations.deletedAt)))
      .all();
    const allowedIds =
      Array.isArray(config.integrations) && config.integrations.length > 0
        ? new Set(config.integrations.filter((v): v is string => typeof v === 'string'))
        : null;
    const scoped = orgIntegrations.filter((i) => !allowedIds || allowedIds.has(i.id));
    if (allowedIds && scoped.length === 0) {
      return { range: { from: dayIso(fromMs), to: dayIso(toMs) }, kpis: [], series: {}, byChannel: [] };
    }
    const scopedIds = new Set(scoped.map((i) => i.id));

    const conditions = [
      eq(analyticsSnapshots.organizationId, share.organizationId),
      gte(analyticsSnapshots.date, new Date(fromMs)),
      lte(analyticsSnapshots.date, new Date(toMs)),
    ];
    if (allowedIds) conditions.push(inArray(analyticsSnapshots.integrationId, scoped.map((i) => i.id)));
    const rows = this.db
      .select()
      .from(analyticsSnapshots)
      .where(and(...conditions))
      .orderBy(asc(analyticsSnapshots.date))
      .all();

    const prevRows = this.db
      .select()
      .from(analyticsSnapshots)
      .where(
        and(
          eq(analyticsSnapshots.organizationId, share.organizationId),
          gte(analyticsSnapshots.date, new Date(prevFromMs)),
          lte(analyticsSnapshots.date, new Date(prevToMs)),
          ...(allowedIds ? [inArray(analyticsSnapshots.integrationId, scoped.map((i) => i.id))] : []),
        ),
      )
      .all();

    const series: Record<string, { date: string; value: number }[]> = {};
    const totals = new Map<string, number>();
    const prevTotals = new Map<string, number>();
    const byChannelMap = new Map<string, Map<string, number>>();

    for (const row of rows) {
      if (!scopedIds.has(row.integrationId)) continue;
      const date = dayIso(row.date.getTime());
      totals.set(row.metric, (totals.get(row.metric) ?? 0) + row.value);
      (series[row.metric] ??= []).push({ date, value: round(row.value) });
      const ch = byChannelMap.get(row.integrationId) ?? new Map<string, number>();
      ch.set(row.metric, (ch.get(row.metric) ?? 0) + row.value);
      byChannelMap.set(row.integrationId, ch);
    }
    for (const row of prevRows) {
      if (!scopedIds.has(row.integrationId)) continue;
      prevTotals.set(row.metric, (prevTotals.get(row.metric) ?? 0) + row.value);
    }

    const metrics = Array.from(totals.keys()).sort((a, b) => {
      const ia = PRIMARY_METRICS.indexOf(a);
      const ib = PRIMARY_METRICS.indexOf(b);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      return a.localeCompare(b);
    });

    // Whitelist eksplisit: hanya KPI/seri/range + nama & identifier channel.
    // Tidak ada organizationId, userId, token, integrationId, atau metadata internal.
    const kpis = metrics.map((metric) => {
      const def = METRIC_LABELS[metric] ?? { label: metric, format: 'number' as const };
      const total = round(totals.get(metric) ?? 0);
      const previousTotal = round(prevTotals.get(metric) ?? 0);
      return {
        metric,
        label: def.label,
        format: def.format,
        total,
        previousTotal,
        percentageChange: pctChange(total, previousTotal),
        sparkline: series[metric] ?? [],
      };
    });

    const byChannel = scoped
      .map((integration) => ({
        name: integration.name,
        identifier: integration.providerIdentifier,
        kpis: metrics.map((metric) => ({
          metric,
          label: (METRIC_LABELS[metric] ?? { label: metric }).label,
          total: round(byChannelMap.get(integration.id)?.get(metric) ?? 0),
        })),
      }))
      .filter((channel) => channel.kpis.some((kpi) => kpi.total > 0));

    return { range: { from: dayIso(fromMs), to: dayIso(toMs) }, kpis, series, byChannel };
  }

  // ── Campaign report ──────────────────────────────────────────

  campaignReport(token: string) {
    const campaign = this.db
      .select()
      .from(campaigns)
      .where(
        and(
          eq(campaigns.shareToken, token),
          eq(campaigns.shareEnabled, true),
          isNull(campaigns.deletedAt),
        ),
      )
      .get();
    if (!campaign) notFound();

    const postRows = this.db
      .select()
      .from(posts)
      .where(
        and(
          eq(posts.campaignId, campaign.id),
          eq(posts.organizationId, campaign.organizationId),
          isNull(posts.deletedAt),
        ),
      )
      .all();
    const itemRows = this.db
      .select()
      .from(campaignItems)
      .where(
        and(
          eq(campaignItems.campaignId, campaign.id),
          eq(campaignItems.organizationId, campaign.organizationId),
        ),
      )
      .all();
    const channelRows = this.db
      .select({ id: integrations.id, name: integrations.name })
      .from(integrations)
      .where(
        and(
          eq(integrations.organizationId, campaign.organizationId),
          isNull(integrations.deletedAt),
        ),
      )
      .all();
    const channelName = new Map(channelRows.map((row) => [row.id, row.name]));

    const stateCounts: Record<string, number> = {};
    for (const state of POST_STATES) stateCounts[state] = 0;
    const channelBreakdown: Record<string, { views: number; likes: number; comments: number; posts: number }> = {};
    let totalViews = 0;
    let totalLikes = 0;
    let totalComments = 0;
    let clickTotal = 0;

    const whitelistedPosts = postRows.map((post) => {
      stateCounts[post.state] = (stateCounts[post.state] ?? 0) + 1;
      const views = post.lastViews ?? 0;
      const likes = post.lastLikes ?? 0;
      const comments = post.lastComments ?? 0;
      totalViews += views;
      totalLikes += likes;
      totalComments += comments;
      clickTotal += 0;
      const channel = channelName.get(post.integrationId) || 'Channel';
      const stats = (channelBreakdown[channel] ??= { views: 0, likes: 0, comments: 0, posts: 0 });
      stats.views += views;
      stats.likes += likes;
      stats.comments += comments;
      stats.posts += 1;
      return {
        title: post.title,
        content: post.content,
        state: post.state,
        publishDate: post.publishDate.toISOString(),
        lastViews: views,
        lastLikes: likes,
        lastComments: comments,
        integration: { name: channel },
      };
    });

    const itemCounts: Record<string, number> = { post: postRows.length };
    const itemInventory: Record<string, Array<{ name?: string; entityType: string; subtitle?: string }>> = {
      post: postRows.map((p) => ({
        name: p.title || p.content.slice(0, 80),
        entityType: 'post',
      })),
    };
    for (const row of itemRows) {
      const slug = ENTITY_ENUM_TO_SLUG[row.entityType];
      itemCounts[slug] = (itemCounts[slug] ?? 0) + 1;
      const entry: { name?: string; entityType: string; subtitle?: string } = { entityType: slug };
      if (row.entityType === 'INTEGRATION') {
        entry.name = channelName.get(row.entityId);
      } else if (row.entityType === 'FILE') {
        entry.name = this.db
          .select({ name: files.name })
          .from(files)
          .where(and(eq(files.id, row.entityId), eq(files.organizationId, campaign.organizationId), isNull(files.deletedAt)))
          .get()?.name;
      } else if (row.entityType === 'SETS') {
        entry.name = this.db
          .select({ name: sets.name })
          .from(sets)
          .where(and(eq(sets.id, row.entityId), eq(sets.organizationId, campaign.organizationId)))
          .get()?.name;
      }
      (itemInventory[slug] ??= []).push(entry);
    }

    const count = postRows.length;
    const engagement = {
      totalViews,
      totalLikes,
      totalComments,
      clickTotal,
      avgViews: count ? round(totalViews / count) : 0,
      avgLikes: count ? round(totalLikes / count) : 0,
      avgComments: count ? round(totalComments / count) : 0,
    };
    const goalCurrent: Record<string, number> = {
      views: totalViews,
      likes: totalLikes,
      comments: totalComments,
      clicks: clickTotal,
      posts: count,
    };
    const goals = (campaign.goals ?? []).map((goal) => {
      const current = goalCurrent[goal.metric] ?? 0;
      return {
        metric: goal.metric,
        target: goal.target,
        current,
        pct: goal.target > 0 ? round((current / goal.target) * 100) : 0,
      };
    });

    // Whitelist eksplisit (tanpa campaign.id, organizationId, createdById,
    // shareToken, shareEnabled, token, entityId, integrationId).
    return {
      campaign: {
        name: campaign.name,
        color: campaign.color,
        description: campaign.description,
        startDate: campaign.startDate?.toISOString() ?? null,
        endDate: campaign.endDate?.toISOString() ?? null,
      },
      stateCounts,
      itemCounts,
      itemInventory,
      engagement,
      goals,
      channelBreakdown,
      posts: whitelistedPosts,
    };
  }

  // ── Design share ─────────────────────────────────────────────

  private activeDesignShare(token: string) {
    const share = this.db.select().from(designShares).where(eq(designShares.token, token)).get();
    if (!share || share.enabled !== true || share.expiresAt.getTime() <= Date.now()) notFound();
    const design = this.db
      .select()
      .from(designs)
      .where(
        and(
          eq(designs.id, share.designId),
          eq(designs.organizationId, share.organizationId),
          isNull(designs.deletedAt),
        ),
      )
      .get();
    if (!design) notFound();
    return { share, design };
  }

  designMetadata(token: string) {
    const { share, design } = this.activeDesignShare(token);
    // Whitelist: judul/waktu pratinjau & status share; tanpa id/path/token internal.
    return {
      name: design.name,
      width: design.width,
      height: design.height,
      updatedAt: design.updatedAt.toISOString(),
      expiresAt: share.expiresAt.toISOString(),
      commentsEnabled: share.commentsEnabled ?? false,
      approvedAt: share.approvedAt?.toISOString() ?? null,
      approvedBy: share.approvedBy,
    };
  }

  async designPreviewBlob(token: string): Promise<PublicPreviewBytes> {
    const { design } = this.activeDesignShare(token);
    if (!design.previewFileId) notFound();
    const file = this.db
      .select()
      .from(files)
      .where(
        and(
          eq(files.id, design.previewFileId),
          eq(files.organizationId, design.organizationId),
          isNull(files.deletedAt),
        ),
      )
      .get();
    if (!file) notFound();
    const metadata = (file.metadata ?? {}) as Record<string, unknown>;
    const mimeType = typeof metadata.mimeType === 'string' ? metadata.mimeType : file.type;
    // Hanya gambar dari whitelist MIME 4d yang aman di-inline; tanpa SVG.
    if (!mimeType.startsWith('image/') || !ALLOWED_MIME_TYPES.has(mimeType)) notFound();
    const bytes = await readBlob(file.path);
    if (!bytes) notFound();
    return { bytes, mimeType, name: file.originalName || file.name };
  }
}
