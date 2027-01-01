import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { portabilityApi, type ExportJobItem } from '../api/org-portability';
import type { QueryState } from './use-post-query';

interface ResourceState<T> {
  status: QueryState;
  data: T;
  error: ApiError | null;
  retry: () => void;
  refetch: () => Promise<T>;
}

function asApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
}

/** Satu hook per resource riwayat ekspor (owner-only, 4 state). */
export function useExportJobsQuery(): ResourceState<ExportJobItem[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<ExportJobItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await portabilityApi.listJobs();
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
      return result;
    } catch (err) {
      setData([]);
      setError(asApiError(err));
      setStatus('error');
      return [];
    }
  }, [attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource detail satu ekspor. */
export function useExportJobDetailQuery(id: string | null): ResourceState<ExportJobItem | null> {
  const [status, setStatus] = useState<QueryState>(id ? 'loading' : 'empty');
  const [data, setData] = useState<ExportJobItem | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    if (!id) {
      setStatus('empty');
      setData(null);
      setError(null);
      return null;
    }
    setStatus('loading');
    setError(null);
    try {
      const result = await portabilityApi.getJob(id);
      setData(result);
      setStatus(result ? 'ready' : 'empty');
      return result;
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
      return null;
    }
  }, [id, attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}
