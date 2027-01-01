import { apiRequest } from './client';

/**
 * Kontrak BE 4l (apps/api/src/routes/announcements.ts + platform-read-service.ts):
 * GET /announcements (auth + org context) → { announcements: [{id,title,description,color,createdAt}] }
 * Urutan BE: createdAt descending (terbaru lebih dulu). Tidak ada read-tracking/audience/periode.
 * `color` adalah data ('INFO'|'WARNING'|'ERROR'), BUKAN CSS — dipetakan ke preset aman.
 */

export type AnnouncementTone = 'info' | 'warning' | 'error';

const COLOR_TO_TONE: Record<string, AnnouncementTone> = {
  INFO: 'info',
  WARNING: 'warning',
  ERROR: 'error',
};

/** Token semantik existing; tanpa token kustom atau CSS mentah dari data BE. */
export const ANNOUNCEMENT_TONE_CLASSES: Record<AnnouncementTone, string> = {
  info: 'border-line bg-brand-tint text-brand-ink',
  warning: 'border-line bg-soft text-ink',
  error: 'border-danger bg-danger-tint text-danger',
};

export interface AnnouncementItem {
  id: string;
  title: string;
  description: string;
  dateLabel: string;
  tone: AnnouncementTone;
}

export interface AnnouncementDisplay {
  title: string;
  description: string;
  dateLabel: string;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function humanDate(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(date);
}

/** `id` hanya untuk menandai dismiss lokal sesi, tidak pernah dirender. */
export function normalizeAnnouncements(payload: unknown): AnnouncementItem[] {
  const obj = record(payload) || {};
  const raw = Array.isArray(obj.announcements)
    ? obj.announcements
    : Array.isArray(payload)
      ? payload
      : [];
  return raw
    .map((entry): AnnouncementItem | null => {
      const r = record(entry);
      if (!r || typeof r.id !== 'string' || typeof r.title !== 'string' || typeof r.description !== 'string') {
        return null;
      }
      const tone =
        typeof r.color === 'string' && COLOR_TO_TONE[r.color]
          ? COLOR_TO_TONE[r.color]!
          : 'info';
      return {
        id: r.id,
        title: r.title,
        description: r.description,
        dateLabel: humanDate(r.createdAt),
        tone,
      };
    })
    .filter((a): a is AnnouncementItem => a !== null);
}

export function toAnnouncementDisplay(item: AnnouncementItem): AnnouncementDisplay {
  return {
    title: item.title,
    description: item.description,
    dateLabel: item.dateLabel,
  };
}

export const announcementsApi = {
  list: () => apiRequest<unknown>('/announcements').then(normalizeAnnouncements),
};
