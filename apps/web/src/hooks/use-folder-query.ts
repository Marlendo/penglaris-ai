import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { folderApi, type FolderDisplay } from '../api/folders';
import type { QueryState } from './use-post-query';

/** Satu hook per resource folder dengan 4 state eksplisit. */
export function useFolderQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [folders, setFolders] = useState<FolderDisplay[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await folderApi.list();
      setFolders(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setFolders([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { status, folders, error, retry, refetch };
}
