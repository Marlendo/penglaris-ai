import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { brandsApi, type BrandItem } from '../api/brands';
import type { QueryState } from './use-post-query';

/** Satu hook per resource: daftar kit merek org (4 state eksplisit). */
export function useBrandsQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<BrandItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await brandsApi.list();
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

/** Satu hook per resource: satu kit merek berdasarkan id route. */
export function useBrandQuery(id: string | undefined) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [item, setItem] = useState<BrandItem | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    if (!id) {
      setStatus('error');
      setItem(null);
      setError(new ApiError('NOT_FOUND', 404));
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const data = await brandsApi.get(id);
      setItem(data);
      setStatus(data ? 'ready' : 'error');
      if (!data) setError(new ApiError('NOT_FOUND', 404));
    } catch (err) {
      setItem(null);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt, id]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, item, error, retry: () => setAttempt((n) => n + 1), refetch };
}
