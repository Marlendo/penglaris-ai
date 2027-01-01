import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { notificationApi, type NotificationItem } from '../api/notifications';
import type { QueryState } from './use-post-query';

/** Satu hook per resource notifikasi dengan 4 state eksplisit & page 0-based. */
export function useNotificationsQuery(page: number, limit = 20) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await notificationApi.list(page, limit);
      setItems(data.items);
      setTotal(data.total);
      setStatus(data.items.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setTotal(0);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [page, limit, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { status, items, total, error, retry, refetch };
}
