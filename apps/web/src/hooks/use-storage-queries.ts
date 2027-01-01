import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  storageSettingsApi,
  type StorageAdapter,
  type StorageConfigItem,
} from '../api/storage-settings';
import type { QueryState } from './use-post-query';

/** Satu hook per resource: katalog adapter storage (read-only, 4 state). */
export function useStorageAdaptersQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<StorageAdapter[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await storageSettingsApi.adapters();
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

/** Satu hook per resource: konfigurasi penyimpanan org (4 state). */
export function useStorageConfigsQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<StorageConfigItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await storageSettingsApi.list();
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
