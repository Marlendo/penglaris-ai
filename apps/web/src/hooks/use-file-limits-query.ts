import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { fileApi, type FileLimits } from '../api/files';
import type { QueryState } from './use-post-query';

/** Satu hook per resource batas unggah dengan 4 state eksplisit. */
export function useFileLimitsQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [limits, setLimits] = useState<FileLimits | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await fileApi.limits();
      setLimits(data);
      setStatus(data.allowedMimeTypes.length ? 'ready' : 'empty');
    } catch (err) {
      setLimits(null);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { status, limits, error, retry, refetch };
}
