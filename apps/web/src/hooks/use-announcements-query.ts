import { useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { announcementsApi, type AnnouncementItem } from '../api/announcements';
import type { QueryState } from './use-post-query';

/**
 * Satu hook per resource pengumuman; fetch sekali saat shell terpasang.
 * Banner tidak menampilkan error/empty dan tidak menyediakan retry —
 * kegagalan fetch harus diam agar tidak memblokir aplikasi.
 */
export function useAnnouncementsQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    announcementsApi
      .list()
      .then((data) => {
        if (!active) return;
        setItems(data);
        setStatus(data.length ? 'ready' : 'empty');
      })
      .catch((err) => {
        if (!active) return;
        setItems([]);
        setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
        setStatus('error');
      });
    return () => {
      active = false;
    };
  }, []);

  return { status, items, error };
}
