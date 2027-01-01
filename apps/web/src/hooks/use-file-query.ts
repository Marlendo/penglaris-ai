import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { fileApi, type FileMetadata, type ListFilesParams } from '../api/files';
import type { QueryState } from './use-post-query';

/** Satu hook per resource berkas dengan 4 state eksplisit dan deps primitif. */
export function useFileQuery(params: ListFilesParams) {
  const { folderId = null, search = '', type = '', sort = 'createdAt', order = 'desc', page = 1 } = params;
  const [status, setStatus] = useState<QueryState>('loading');
  const [files, setFiles] = useState<FileMetadata[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(
    () => fileApi.list({ folderId, search, type, sort, order, page }),
    [folderId, search, type, sort, order, page],
  );
  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await load();
      setFiles(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setFiles([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [load, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { status, files, error, retry, refetch };
}
