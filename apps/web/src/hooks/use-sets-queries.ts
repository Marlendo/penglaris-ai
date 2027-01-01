import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { setsApi, tagsApi, type PostSet, type Tag } from '../api/sets';
import type { QueryState } from './use-post-query';

function asApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
}

/** Satu hook per resource set postingan (4 state eksplisit). */
export function useSetsQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<PostSet[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await setsApi.list();
      setItems(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, items, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource tag (4 state eksplisit). */
export function useTagsQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<Tag[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await tagsApi.list();
      setItems(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, items, error, retry: () => setAttempt((n) => n + 1), refetch };
}
