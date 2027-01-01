import { apiRequest, ApiError } from './client';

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

export const ANNOUNCEMENT_TITLE_MAX = 200;
export const ANNOUNCEMENT_DESCRIPTION_MAX = 2000;

/** Nilai enum persis BE (ANNOUNCEMENT_COLORS) + label kerja manusiawi. */
export const ANNOUNCEMENT_COLOR_OPTIONS: ReadonlyArray<{
  color: 'INFO' | 'WARNING' | 'ERROR';
  tone: AnnouncementTone;
  label: string;
}> = [
  { color: 'INFO', tone: 'info', label: 'Informasi' },
  { color: 'WARNING', tone: 'warning', label: 'Peringatan' },
  { color: 'ERROR', tone: 'error', label: 'Galat' },
];

export interface AnnouncementFormValues {
  title: string;
  description: string;
  color: 'INFO' | 'WARNING' | 'ERROR';
}

export const EMPTY_ANNOUNCEMENT_FORM: AnnouncementFormValues = {
  title: '',
  description: '',
  color: 'INFO',
};

export interface AnnouncementFieldErrors {
  title?: string;
  description?: string;
}

export function validateAnnouncementForm(values: AnnouncementFormValues): {
  errors: AnnouncementFieldErrors;
  payload?: { title: string; description: string; color?: 'INFO' | 'WARNING' | 'ERROR' };
} {
  const errors: AnnouncementFieldErrors = {};
  const title = values.title.trim();
  const description = values.description.trim();
  if (!title) errors.title = 'Judul wajib diisi.';
  else if (title.length > ANNOUNCEMENT_TITLE_MAX)
    errors.title = `Judul maksimal ${ANNOUNCEMENT_TITLE_MAX} karakter.`;
  if (!description) errors.description = 'Deskripsi wajib diisi.';
  else if (description.length > ANNOUNCEMENT_DESCRIPTION_MAX)
    errors.description = `Deskripsi maksimal ${ANNOUNCEMENT_DESCRIPTION_MAX} karakter.`;
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    payload: {
      title,
      description,
      ...(values.color ? { color: values.color } : {}),
    },
  };
}

/** Body POST persis createSchema BE: { title, description, color? } strict. */
export function buildCreateAnnouncementPayload(
  values: AnnouncementFormValues,
): { title: string; description: string; color?: 'INFO' | 'WARNING' | 'ERROR' } | null {
  const { payload } = validateAnnouncementForm(values);
  return payload ?? null;
}

export function mapAnnouncementError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 403) {
    return 'Hanya admin platform yang dapat mengelola pengumuman.';
  }
  return err instanceof ApiError ? err.message : fallback;
}

export const announcementsApi = {
  list: () => apiRequest<unknown>('/announcements').then(normalizeAnnouncements),
  create: (body: { title: string; description: string; color?: 'INFO' | 'WARNING' | 'ERROR' }) =>
    apiRequest<unknown>('/announcements', { method: 'POST', body }),
  remove: (id: string) =>
    apiRequest<unknown>(`/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
