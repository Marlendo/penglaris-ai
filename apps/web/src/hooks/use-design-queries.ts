import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  designsApi,
  type DesignItem,
  type DesignVersionDisplay,
  type DesignsListFilter,
  type DesignsListState,
} from '../api/designs';
import type { QueryState } from './use-post-query';

interface ResourceState<T> {
  status: QueryState;
  data: T | null;
  error: ApiError | null;
  retry: () => void;
  refetch: () => Promise<void>;
}

function asApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
}

/** Satu hook per resource daftar desain (4 state eksplisit). */
export function useDesignsListQuery(filter: DesignsListFilter): ResourceState<DesignsListState> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<DesignsListState | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await designsApi.list(filter);
      setData(result);
      setStatus(result.items.length ? 'ready' : 'empty');
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [filter.page, filter.limit, filter.query, filter.sort, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource detail satu desain. */
export function useDesignDetailQuery(id: string | null): ResourceState<DesignItem> {
  const [status, setStatus] = useState<QueryState>(id ? 'loading' : 'empty');
  const [data, setData] = useState<DesignItem | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    if (!id) {
      setStatus('empty');
      setData(null);
      setError(null);
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const result = await designsApi.get(id);
      setData(result);
      setStatus(result ? 'ready' : 'empty');
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [id, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource daftar versi desain (metadata tanpa doc). */
export function useDesignVersionsQuery(id: string | null): ResourceState<DesignVersionDisplay[]> {
  const [status, setStatus] = useState<QueryState>(id ? 'loading' : 'empty');
  const [data, setData] = useState<DesignVersionDisplay[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    if (!id) {
      setStatus('empty');
      setData(null);
      setError(null);
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const result = await designsApi.listVersions(id);
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [id, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}
