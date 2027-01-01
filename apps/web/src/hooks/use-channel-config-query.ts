import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  channelConfigApi,
  type ChannelConfigDisplay,
} from '../api/channel-configs';
import type { QueryState } from './use-post-query';

/** Satu hook per resource konfigurasi channel dengan 4 state eksplisit. */
export function useChannelConfigQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [configs, setConfigs] = useState<ChannelConfigDisplay[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await channelConfigApi.list();
      setConfigs(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setConfigs([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { status, configs, error, retry, refetch };
}
