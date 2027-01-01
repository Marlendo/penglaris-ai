import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { folderApi, type FolderDisplay } from '../api/folders';
import {
  mediaProviderConfigsApi,
  type MediaCatalogItem,
  type MediaConfigItem,
} from '../api/media-provider-configs';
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

/** Satu hook per resource katalog config media org (tanpa katalog karangan). */
export function useMediaProvidersQuery(): ResourceState<MediaCatalogItem[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<MediaCatalogItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await mediaProviderConfigsApi.catalog();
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

/** Satu hook per resource metadata config media (+ baris warisan AI). */
export function useMediaConfigsQuery(): ResourceState<MediaConfigItem[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<MediaConfigItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await mediaProviderConfigsApi.config();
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

/** Satu hook per resource folder berkas untuk storage root. */
export function useMediaFoldersQuery(): ResourceState<FolderDisplay[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<FolderDisplay[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await folderApi.list();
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
