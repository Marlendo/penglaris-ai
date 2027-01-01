import type { ApiKeyItem } from './api-keys';
import type { WebhookItem } from './webhooks';
import type { ShortlinkItem } from './shortlinks';
import type { QueryState } from '../hooks/use-post-query';
import { WEBHOOK_DELIVERY_NOT_ACTIVE_COPY } from './webhooks';

/** Hub informatif: tanpa gate tier buatan FE dan tanpa aksi mutasi. */
export const DEVELOPER_HUB_LINKS = {
  apiKeys: '/settings#bagian-kunci-api',
  webhooks: '/settings/webhooks',
  shortlinks: '/settings/shortlinks',
} as const;

export const DEVELOPER_HUB_COPY = {
  apiKeys: 'Kunci hanya ditampilkan sekali saat dibuat. Kelola kunci di pengaturan profil.',
  webhooks: WEBHOOK_DELIVERY_NOT_ACTIVE_COPY,
  shortlinks: 'Kelola tautan pendek organisasi dan lihat ringkasan kliknya.',
} as const;

export function countActiveApiKeys(items: readonly ApiKeyItem[]): number {
  return items.filter((item) => item.status === 'active').length;
}

export function countWebhooks(items: readonly WebhookItem[]): number {
  return items.length;
}

export function countShortlinks(items: readonly ShortlinkItem[]): number {
  return items.length;
}

export interface HubCardState {
  key: 'apiKeys' | 'webhooks' | 'shortlinks';
  title: string;
  description: string;
  to: string;
  ctaLabel: string;
  status: 'loading' | 'ready' | 'error';
  summary: string;
  onRetry?: () => void;
}

function cardStatus(status: QueryState): 'loading' | 'ready' | 'error' {
  return status === 'error' ? 'error' : status === 'loading' ? 'loading' : 'ready';
}

/** Tiga kartu dengan state mandiri; kegagalan satu sumber tidak menumbangkan yang lain. */
export function buildDeveloperHubCards(input: {
  keys: { status: QueryState; data: ApiKeyItem[] | null; retry: () => void };
  webhooks: { status: QueryState; items: WebhookItem[]; retry: () => void };
  shortlinks: { status: QueryState; data: ShortlinkItem[] | null; retry: () => void };
}): HubCardState[] {
  return [
    {
      key: 'apiKeys',
      title: 'Kunci API',
      description: DEVELOPER_HUB_COPY.apiKeys,
      to: DEVELOPER_HUB_LINKS.apiKeys,
      ctaLabel: 'Kelola kunci API',
      status: cardStatus(input.keys.status),
      summary:
        input.keys.status === 'error'
          ? 'Jumlah kunci tidak tersedia'
          : input.keys.status === 'loading'
            ? 'Memuat jumlah kunci…'
            : `${countActiveApiKeys(input.keys.data ?? [])} kunci aktif`,
      onRetry: input.keys.status === 'error' ? input.keys.retry : undefined,
    },
    {
      key: 'webhooks',
      title: 'Webhook',
      description: DEVELOPER_HUB_COPY.webhooks,
      to: DEVELOPER_HUB_LINKS.webhooks,
      ctaLabel: 'Buka webhook',
      status: cardStatus(input.webhooks.status),
      summary:
        input.webhooks.status === 'error'
          ? 'Jumlah webhook tidak tersedia'
          : input.webhooks.status === 'loading'
            ? 'Memuat jumlah webhook…'
            : `${countWebhooks(input.webhooks.items)} webhook tersimpan`,
      onRetry: input.webhooks.status === 'error' ? input.webhooks.retry : undefined,
    },
    {
      key: 'shortlinks',
      title: 'Tautan pendek',
      description: DEVELOPER_HUB_COPY.shortlinks,
      to: DEVELOPER_HUB_LINKS.shortlinks,
      ctaLabel: 'Buka tautan pendek',
      status: cardStatus(input.shortlinks.status),
      summary:
        input.shortlinks.status === 'error'
          ? 'Jumlah tautan tidak tersedia'
          : input.shortlinks.status === 'loading'
            ? 'Memuat jumlah tautan…'
            : `${countShortlinks(input.shortlinks.data ?? [])} tautan pendek`,
      onRetry: input.shortlinks.status === 'error' ? input.shortlinks.retry : undefined,
    },
  ];
}
