import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { commentInboxApi, type CommentInboxPage } from '../api/comment-inbox';
import type { QueryState } from './use-post-query';

/** Satu hook per resource inbox komentar internal (4 state eksplisit). */
export function useCommentInboxQuery(page: number, unreadOnly: boolean) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<CommentInboxPage | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await commentInboxApi.list(page, unreadOnly);
      setData(result);
      setStatus(result.items.length ? 'ready' : 'empty');
    } catch (err) {
      setData(null);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [page, unreadOnly, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}
