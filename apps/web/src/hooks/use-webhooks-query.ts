import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { webhooksApi, type WebhookItem } from '../api/webhooks';
import type { QueryState } from './use-post-query';

/** Satu hook per resource daftar webhook org (4 state eksplisit). */
export function useWebhooksQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<WebhookItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await webhooksApi.list();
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
