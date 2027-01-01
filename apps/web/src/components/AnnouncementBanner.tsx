import { useState } from 'react';
import {
  ANNOUNCEMENT_TONE_CLASSES,
  toAnnouncementDisplay,
  type AnnouncementItem,
} from '../api/announcements';
import { useAnnouncementsQuery } from '../hooks/use-announcements-query';
import type { QueryState } from '../hooks/use-post-query';

/** Hanya satu announcement terbaru; error/empty/dismissed → null (diam). */
export function selectBannerAnnouncement(
  status: QueryState,
  items: AnnouncementItem[],
  dismissedId: string | null,
): AnnouncementItem | null {
  if (status !== 'ready' || items.length === 0) return null;
  const latest = items[0]!;
  return dismissedId === latest.id ? null : latest;
}

/**
 * Banner satu pengumuman terbaru di area terproteksi.
 * Dismiss hanya state lokal sesi; BE tidak mencatat status baca.
 * Kegagalan fetch atau daftar kosong → tidak merender apa pun (diam, tidak memblokir UI).
 */
export function AnnouncementBanner() {
  const { status, items } = useAnnouncementsQuery();
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const latest = selectBannerAnnouncement(status, items, dismissedId);

  if (!latest) return null;

  const view = toAnnouncementDisplay(latest);

  return (
    <aside
      aria-label="Pemberitahuan platform"
      className={[
        'mb-6 rounded-xl border p-4 shadow-panel sm:p-5',
        ANNOUNCEMENT_TONE_CLASSES[latest.tone],
      ].join(' ')}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="text-sm font-bold tracking-tight sm:text-base">{view.title}</h2>
          <p className="whitespace-pre-wrap break-words text-sm leading-6">
            {view.description}
          </p>
          <p className="text-xs opacity-80">{view.dateLabel}</p>
        </div>
        <button
          type="button"
          onClick={() => setDismissedId(latest.id)}
          aria-label="Tutup pemberitahuan untuk sesi ini"
          className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 text-sm font-semibold text-ink hover:bg-hover"
        >
          Tutup
        </button>
      </div>
    </aside>
  );
}
