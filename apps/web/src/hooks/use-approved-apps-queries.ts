import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  approvedAppsApi,
  type ApprovedAppItem,
  type FederationGrantItem,
} from '../api/approved-apps';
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

/** Satu hook per resource aplikasi OAuth tersetujui (user-scoped, 4 state). */
export function useApprovedAppsQuery(): ResourceState<ApprovedAppItem[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<ApprovedAppItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await approvedAppsApi.listApps();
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

/** Satu hook per resource grant federasi akun (user-scoped, 4 state). */
export function useFederationGrantsQuery(): ResourceState<FederationGrantItem[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<FederationGrantItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await approvedAppsApi.listFederation();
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
