import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { integrationApi, type IntegrationDisplay } from '../api/integrations';
import type { QueryState } from './use-post-query';

/** Satu hook per resource channel dengan 4 state eksplisit. */
export function useIntegrationQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [channels, setChannels] = useState<IntegrationDisplay[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await integrationApi.list();
      setChannels(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setChannels([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { status, channels, error, retry, refetch };
}
