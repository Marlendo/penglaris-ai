import { AppError } from '@penglaris/domain';

/** 10 kategori lockstep (agents/notifications.md; DTO & DEFAULT_CATEGORY_TOGGLES). */
export const NOTIFICATION_CATEGORIES = [
  'post_published', 'post_failed', 'channels', 'comments', 'budget',
  'media', 'announcements', 'streak', 'agent', 'analytics',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CHANNELS = ['email', 'push', 'inApp'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];
export type ChannelToggles = Record<NotificationChannel, boolean>;
export type DigestFrequency = 'instant' | 'daily' | 'weekly' | 'never';

export const DEFAULT_MASTERS: ChannelToggles = { email: true, push: true, inApp: true };

/** Persis notification-preference.service.ts:19-30. */
export const DEFAULT_CATEGORY_TOGGLES: Record<NotificationCategory, ChannelToggles> = {
  post_published: { email: true, push: false, inApp: true },
  post_failed: { email: true, push: true, inApp: true },
  channels: { email: true, push: true, inApp: true },
  comments: { email: true, push: false, inApp: true },
  budget: { email: true, push: false, inApp: true },
  media: { email: false, push: false, inApp: true },
  announcements: { email: true, push: false, inApp: true },
  streak: { email: true, push: false, inApp: true },
  agent: { email: false, push: false, inApp: false },
  analytics: { email: true, push: false, inApp: true },
};

export function parseCategory(raw: string): NotificationCategory {
  if (!NOTIFICATION_CATEGORIES.includes(raw as NotificationCategory)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Kategori notifikasi tidak dikenali.');
  }
  return raw as NotificationCategory;
}

/** enabled = channels[ch] && masters[ch] && categories[category][ch] (notification.service.ts:92-103). */
export function isChannelEnabled(
  channel: NotificationChannel,
  category: NotificationCategory,
  masters: ChannelToggles,
  categories: Partial<Record<NotificationCategory, Partial<ChannelToggles>>>,
  callerCap: Partial<ChannelToggles> = {},
  override = false,
): boolean {
  if (override) return true;
  if (callerCap[channel] === false) return false;
  const categoryToggles = categories[category] ?? DEFAULT_CATEGORY_TOGGLES[category];
  return Boolean(masters[channel] && categoryToggles[channel]);
}
