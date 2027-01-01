import { apiRequest } from './client';

/**
 * Kontrak BE 4e (apps/api/src/routes/notifications.ts + notification-service.ts):
 * - GET /notifications?page=0&limit=20 (0-based) → { notifications, total }
 * - PATCH /notifications/:id/read → { success: true }
 * - POST /notifications/read-all → { success: true }
 * Item: { id, type, title, content, link?, metadata, read, createdAt }
 */
export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  content: string;
  read: boolean;
  createdAt?: string;
}

/** Bentuk aman untuk tampilan: tanpa id, metadata, atau link/path internal. */
export interface NotificationDisplay {
  title: string;
  content: string;
  categoryLabel: string;
  dateLabel: string;
  read: boolean;
}

export const CATEGORY_LABELS: Record<string, string> = {
  post_published: 'Postingan terbit',
  post_failed: 'Postingan gagal terbit',
  channels: 'Channel',
  comments: 'Komentar',
  budget: 'Anggaran',
  media: 'Media',
  announcements: 'Pengumuman',
  streak: 'Rangkaian aktivitas',
  agent: 'Agen',
  analytics: 'Analitik',
};

export function categoryLabel(type: string): string {
  return CATEGORY_LABELS[type] || 'Pembaruan';
}

export function notificationDate(value: string | undefined): string {
  if (!value) return 'Tanggal tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function normalizeNotification(raw: unknown): NotificationItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.title !== 'string') return null;
  return {
    id: typeof r.id === 'string' ? r.id : '',
    type: typeof r.type === 'string' ? r.type : '',
    title: r.title,
    content: typeof r.content === 'string' ? r.content : '',
    read: r.read === true,
    ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
  };
}

export function normalizeNotifications(payload: unknown): {
  items: NotificationItem[];
  total: number;
} {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const raw = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.notifications)
      ? obj.notifications
      : [];
  return {
    items: raw.map(normalizeNotification).filter((n): n is NotificationItem => n !== null),
    total: typeof obj?.total === 'number' ? obj.total : raw.length,
  };
}

export function toNotificationDisplay(item: NotificationItem): NotificationDisplay {
  return {
    title: item.title,
    content: item.content,
    categoryLabel: categoryLabel(item.type),
    dateLabel: notificationDate(item.createdAt),
    read: item.read,
  };
}

export const notificationApi = {
  list: (page = 0, limit = 20) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    return apiRequest<unknown>(`/notifications?${query}`).then(normalizeNotifications);
  },
  markRead: (id: string) =>
    apiRequest<unknown>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    }),
  markAllRead: () =>
    apiRequest<unknown>('/notifications/read-all', { method: 'POST' }),
};
