import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { announcementsApi, type AnnouncementItem } from '../api/announcements';
import type { QueryState } from './use-post-query';

/**
 * Satu hook per resource pengumuman; fetch sekali saat shell terpasang.
 * Banner tidak menampilkan error/empty dan tidak menyediakan retry —
 * kegagalan fetch harus diam agar tidak memblokir aplikasi.
 * Halaman pengelolaan memakai retry/refetch yang sama setelah aksi create/delete.
 */
export function useAnnouncementsQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await announcementsApi.list();
      setItems(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, items, error, retry: () => setAttempt((n) => n + 1), refetch };
}
