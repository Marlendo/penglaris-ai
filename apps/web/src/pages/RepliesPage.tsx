import { useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '../components/ui/button';
import { Button } from '../components/ui/form/button';
import { EmptyState } from '../components/ui/empty-state';
import { PageSkeleton } from '../components/States';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import { SocialCommentCardView } from '../components/social-comments/SocialCommentCardView';
import {
  EMPTY_INBOX_FILTERS,
  SOCIAL_COMMENTS_HONEST_COPY,
  SOCIAL_PRIORITY_LABELS,
  SOCIAL_SENTIMENT_LABELS,
  SOCIAL_STATUS_LABELS,
  type InboxFilterValues,
  type SocialCommentCard,
  type SocialPriority,
  type SocialSentiment,
  type SocialStatus,
} from '../api/social-comments';
import type { IntegrationDisplay } from '../api/integrations';
import type { Campaign } from '../api/campaigns';
import type { QueryState } from '../hooks/use-post-query';
import { useCampaignsQuery } from '../hooks/use-campaign-queries';
import { useIntegrationQuery } from '../hooks/use-integration-query';
import {
  useInboxQuery,
  useInboxUnreadCountQuery,
} from '../hooks/use-social-comments-queries';

export interface RepliesViewProps {
  filters: InboxFilterValues;
  onFiltersChange: (patch: Partial<InboxFilterValues>) => void;
  channelOptions: readonly IntegrationDisplay[];
  channelsStatus: QueryState;
  channelsError: string | null;
  onChannelsRetry: () => void;
  campaignOptions: readonly Campaign[];
  campaignsStatus: QueryState;
  campaignsError: string | null;
  onCampaignsRetry: () => void;
  unreadStatus: QueryState;
  unreadCount: number;
  unreadError: string | null;
  onUnreadRetry: () => void;
  listStatus: QueryState;
  listError: string | null;
  onListRetry: () => void;
  comments: readonly SocialCommentCard[];
  nextCursor: string | null;
  loadingMore: boolean;
  moreError: string | null;
  onLoadMore: () => void;
}

/** Tampilan murni inbox komentar SOSIAL (bukan /comments internal), read-only. */
export function RepliesView({
  filters, onFiltersChange,
  channelOptions, channelsStatus, channelsError, onChannelsRetry,
  campaignOptions, campaignsStatus, campaignsError, onCampaignsRetry,
  unreadStatus, unreadCount, unreadError, onUnreadRetry,
  listStatus, listError, onListRetry,
  comments, nextCursor, loadingMore, moreError, onLoadMore,
}: RepliesViewProps) {
  return (
    <div className="space-y-8">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">Inbox sosial</p>
          {unreadStatus === 'loading' && (
            <span role="status" className="text-xs text-ink-muted">Memuat hitungan…</span>
          )}
          {unreadStatus === 'ready' && (
            <Badge tone="positive" aria-label="Komentar belum dibaca">{unreadCount}</Badge>
          )}
          {unreadStatus === 'error' && (
            <span className="text-xs text-ink-muted">
              Hitungan belum tersedia ·{' '}
              <button type="button" onClick={onUnreadRetry} className="font-semibold text-brand-ink hover:underline">
                Coba lagi
              </button>
            </span>
          )}
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Komentar channel
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{SOCIAL_COMMENTS_HONEST_COPY}</p>
        <nav aria-label="Navigasi komentar" className="flex flex-wrap gap-4">
          <Link to="/comments" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline">
            Lihat komentar internal →
          </Link>
          <Link to="/posts" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline">
            Lihat postingan →
          </Link>
        </nav>
        {unreadStatus === 'error' && unreadError && (
          <p className="text-xs text-ink-muted">{unreadError}</p>
        )}
      </header>

      <section aria-labelledby="filter-inbox-sosial" className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h2 id="filter-inbox-sosial" className="text-lg font-bold tracking-tight text-ink">
          Filter komentar channel
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="social-status" className="text-sm font-semibold text-ink">Status</label>
            <select
              id="social-status"
              value={filters.status}
              onChange={(e) => onFiltersChange({ status: e.target.value as SocialStatus, cursor: null })}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            >
              <option value="">Semua status</option>
              {Object.entries(SOCIAL_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="social-channel" className="text-sm font-semibold text-ink">Channel</label>
            <select
              id="social-channel"
              value={filters.integrationId}
              onChange={(e) => onFiltersChange({ integrationId: e.target.value, cursor: null })}
              disabled={channelsStatus !== 'ready'}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink disabled:opacity-60"
            >
              <option value="">Semua channel</option>
              {channelOptions.map((ch) => (
                <option key={ch.id} value={ch.id}>{ch.label}</option>
              ))}
            </select>
            {channelsStatus === 'error' && (
              <SettingsErrorBox message={channelsError || 'Daftar channel belum dapat dimuat.'} onRetry={onChannelsRetry} />
            )}
          </div>
          <div>
            <label htmlFor="social-campaign" className="text-sm font-semibold text-ink">Kampanye</label>
            <select
              id="social-campaign"
              value={filters.campaignId}
              onChange={(e) => onFiltersChange({ campaignId: e.target.value, cursor: null })}
              disabled={campaignsStatus !== 'ready'}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink disabled:opacity-60"
            >
              <option value="">Semua kampanye</option>
              {campaignOptions.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            {campaignsStatus === 'error' && (
              <SettingsErrorBox message={campaignsError || 'Daftar kampanye belum dapat dimuat.'} onRetry={onCampaignsRetry} />
            )}
          </div>
          <div>
            <label htmlFor="social-sentiment" className="text-sm font-semibold text-ink">Sentimen</label>
            <select
              id="social-sentiment"
              value={filters.sentiment}
              onChange={(e) => onFiltersChange({ sentiment: e.target.value as SocialSentiment, cursor: null })}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            >
              <option value="">Semua sentimen</option>
              {Object.entries(SOCIAL_SENTIMENT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="social-priority" className="text-sm font-semibold text-ink">Prioritas</label>
            <select
              id="social-priority"
              value={filters.priority}
              onChange={(e) => onFiltersChange({ priority: e.target.value as SocialPriority, cursor: null })}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            >
              <option value="">Semua prioritas</option>
              {Object.entries(SOCIAL_PRIORITY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="social-sort" className="text-sm font-semibold text-ink">Urutan</label>
            <select
              id="social-sort"
              value={filters.sortBy}
              onChange={(e) => onFiltersChange({ sortBy: e.target.value as '' | 'priority', cursor: null })}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            >
              <option value="">Terbaru dari channel</option>
              <option value="priority">Prioritas</option>
            </select>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={filters.unreadOnly}
            onChange={(e) => onFiltersChange({ unreadOnly: e.target.checked, cursor: null })}
            className="h-4 w-4 accent-brand"
          />
          Hanya belum dibaca
        </label>
      </section>

      <section aria-labelledby="daftar-balasan-channel" className="space-y-4">
        <h2 id="daftar-balasan-channel" className="text-2xl font-bold tracking-tight text-ink">
          Daftar komentar
        </h2>
        {listStatus === 'loading' && <PageSkeleton />}
        {listStatus === 'error' && <SettingsErrorBox message={listError} onRetry={onListRetry} />}
        {listStatus === 'empty' && (
          <EmptyState
            title="Belum ada komentar channel"
            description="Komentar tersimpan dari postingan channel akan tampil di sini."
          />
        )}
        {listStatus === 'ready' && comments.length > 0 && (
          <>
            <ul className="space-y-4">
              {comments.map((comment) => (
                <SocialCommentCardView key={comment.id} comment={comment} />
              ))}
            </ul>
            {moreError && <SettingsErrorBox message={moreError} />}
            {nextCursor && (
              <div className="flex justify-center">
                <Button secondary disabled={loadingMore} loading={loadingMore} onClick={onLoadMore}>
                  {loadingMore ? 'Memuat…' : 'Muat lebih banyak'}
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export function RepliesPage() {
  const [filters, setFilters] = useState<InboxFilterValues>(EMPTY_INBOX_FILTERS);
  const inbox = useInboxQuery(filters);
  const unread = useInboxUnreadCountQuery();
  const channels = useIntegrationQuery();
  const campaigns = useCampaignsQuery(0, 20);

  return (
    <RepliesView
      filters={filters}
      onFiltersChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
      channelOptions={channels.channels}
      channelsStatus={channels.status}
      channelsError={channels.error?.message || null}
      onChannelsRetry={channels.retry}
      campaignOptions={campaigns.items}
      campaignsStatus={campaigns.status}
      campaignsError={campaigns.error?.message || null}
      onCampaignsRetry={campaigns.retry}
      unreadStatus={unread.status}
      unreadCount={unread.count}
      unreadError={unread.error}
      onUnreadRetry={unread.retry}
      listStatus={inbox.status}
      listError={inbox.error}
      onListRetry={inbox.retry}
      comments={inbox.comments}
      nextCursor={inbox.nextCursor}
      loadingMore={inbox.loadingMore}
      moreError={inbox.moreError}
      onLoadMore={inbox.loadMore}
    />
  );
}
