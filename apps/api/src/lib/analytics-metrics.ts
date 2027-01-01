/** Label & format manusiawi dari METRIC_REGISTRY (analytics.metrics.ts:11-50). */
export const METRIC_LABELS: Record<
  string,
  { label: string; format: 'number' | 'percent' | 'currency' | 'time' }
> = {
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

export const PRIMARY_METRICS = ['views', 'impressions', 'video_views', 'likes', 'comments', 'clicks'];

export function sortMetrics(metrics: string[]): string[] {
  return [...metrics].sort((a, b) => {
    const ia = PRIMARY_METRICS.indexOf(a);
    const ib = PRIMARY_METRICS.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return a.localeCompare(b);
  });
}

export function metricInfo(metric: string) {
  return METRIC_LABELS[metric] ?? { label: metric, format: 'number' as const };
}

export function dayIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function round(value: number): number {
  return Math.round(value * 100) / 100;
}
