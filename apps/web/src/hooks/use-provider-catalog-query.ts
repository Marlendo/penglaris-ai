import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { providerCatalogApi } from '../api/integrations';
import type { QueryState } from './use-post-query';

/** Katalog penyedia social read-only dengan 4 state; gagal → fallback input teks. */
export function useProviderCatalogQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [providers, setProviders] = useState<string[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await providerCatalogApi.list('social');
      setProviders(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setProviders([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { status, providers, error, retry, refetch };
}
