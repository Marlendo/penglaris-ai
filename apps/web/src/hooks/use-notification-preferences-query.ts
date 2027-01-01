import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  notificationPreferencesApi,
  type NotificationPreferences,
} from '../api/notification-preferences';
import type { QueryState } from './use-post-query';

/** Satu hook per resource preferensi notifikasi dengan 4 state eksplisit. */
export function useNotificationPreferencesQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await notificationPreferencesApi.get();
      setPreferences(data);
      setStatus('ready');
    } catch (err) {
      setPreferences(null);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { status, preferences, error, retry, refetch };
}
