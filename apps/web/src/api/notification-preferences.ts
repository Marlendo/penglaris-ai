import { apiRequest } from './client';
import { CATEGORY_LABELS } from './notifications';

/**
 * Kontrak BE 4e (apps/api/src/routes/notifications.ts + lib/notifications.ts):
 * GET /notification-preferences → { preferences: { masters, categories, digestFrequency } }
 * PATCH|POST /notification-preferences strict:
 *   { masters?: {email?,push?,inApp?}, categories?: {<10 kategori>: {email?,push?,inApp?}},
 *     digestFrequency?: 'instant'|'daily'|'weekly'|'never' }
 */
export const NOTIFICATION_CATEGORIES = [
  'post_published',
  'post_failed',
  'channels',
  'comments',
  'budget',
  'media',
  'announcements',
  'streak',
  'agent',
  'analytics',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CHANNELS = ['email', 'push', 'inApp'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const CHANNEL_LABELS: Record<NotificationChannel, string> = {
  email: 'Email',
  push: 'Notifikasi perangkat',
  inApp: 'Di aplikasi',
};

export const DIGEST_LABELS = {
  instant: 'Langsung',
  daily: 'Harian',
  weekly: 'Mingguan',
  never: 'Tidak pernah',
} as const;
export type DigestFrequency = keyof typeof DIGEST_LABELS;

export type ChannelToggles = Record<NotificationChannel, boolean>;

export interface NotificationPreferences {
  masters: ChannelToggles;
  categories: Record<NotificationCategory, ChannelToggles>;
  digestFrequency: DigestFrequency;
}

const DEFAULT_MASTERS: ChannelToggles = { email: true, push: true, inApp: true };

/** Lockstep dengan DEFAULT_CATEGORY_TOGGLES di BE (10 kategori). */
const DEFAULT_TOGGLES: Record<NotificationCategory, ChannelToggles> = {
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

export function normalizePreferences(payload: unknown): NotificationPreferences {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const src =
    obj && obj.preferences && typeof obj.preferences === 'object'
      ? (obj.preferences as Record<string, unknown>)
      : obj || {};

  const mastersRaw = src.masters as Partial<ChannelToggles> | undefined;
  const masters: ChannelToggles = {
    email: mastersRaw?.email !== false,
    push: mastersRaw?.push !== false,
    inApp: mastersRaw?.inApp !== false,
  };

  const categoriesRaw = (src.categories || {}) as Record<string, Partial<ChannelToggles>>;
  const categories = {} as Record<NotificationCategory, ChannelToggles>;
  for (const category of NOTIFICATION_CATEGORIES) {
    const entry = categoriesRaw[category];
    categories[category] = { ...DEFAULT_TOGGLES[category], ...(entry || {}) };
  }

  const rawFrequency = src.digestFrequency;
  const digestFrequency: DigestFrequency =
    rawFrequency === 'instant' ||
    rawFrequency === 'daily' ||
    rawFrequency === 'weekly' ||
    rawFrequency === 'never'
      ? rawFrequency
      : 'instant';

  return { masters, categories, digestFrequency };
}

/** Fallback jujur bila GET belum berhasil: default master aktif + inApp per kategori. */
export function defaultPreferences(): NotificationPreferences {
  return {
    masters: { ...DEFAULT_MASTERS },
    categories: Object.fromEntries(
      NOTIFICATION_CATEGORIES.map((category) => [category, { ...DEFAULT_TOGGLES[category] }]),
    ) as Record<NotificationCategory, ChannelToggles>,
    digestFrequency: 'instant',
  };
}

export function categoryDisplayName(category: NotificationCategory): string {
  return CATEGORY_LABELS[category] || category;
}

export const notificationPreferencesApi = {
  get: () =>
    apiRequest<unknown>('/notification-preferences').then(normalizePreferences),
  save: (preferences: NotificationPreferences) =>
    apiRequest<unknown>('/notification-preferences', {
      method: 'PATCH',
      body: {
        masters: preferences.masters,
        categories: preferences.categories,
        digestFrequency: preferences.digestFrequency,
      },
    }).then(normalizePreferences),
};
