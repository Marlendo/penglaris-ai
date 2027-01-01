import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  shortlinksApi,
  type ShortlinkConfigSummary,
  type ShortlinkItem,
  type ShortlinkSnapshotDisplay,
} from '../api/shortlinks';
import { apiKeysApi, type ApiKeyItem } from '../api/api-keys';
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

/** Satu hook per resource konfigurasi provider shortlink org. */
export function useShortlinkConfigQuery(): ResourceState<ShortlinkConfigSummary> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<ShortlinkConfigSummary | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await shortlinksApi.config();
      setData(result);
      setStatus('ready');
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource daftar tautan pendek org. */
export function useShortlinksQuery(): ResourceState<ShortlinkItem[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<ShortlinkItem[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await shortlinksApi.listLinks();
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource snapshot klik (dimuat hanya saat user membuka rincian satu tautan). */
export function useShortlinkSnapshotsQuery(linkId: string | null): ResourceState<ShortlinkSnapshotDisplay[]> {
  const [status, setStatus] = useState<QueryState>(linkId ? 'loading' : 'empty');
  const [data, setData] = useState<ShortlinkSnapshotDisplay[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    if (!linkId) {
      setStatus('empty');
      setData(null);
      setError(null);
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const result = await shortlinksApi.linkSnapshots(linkId);
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [linkId, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource kunci API pengguna. */
export function useApiKeysQuery(): ResourceState<ApiKeyItem[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<ApiKeyItem[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await apiKeysApi.list();
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}
