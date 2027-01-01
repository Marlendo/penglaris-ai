import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import type { Post } from '../api/posts';

export type QueryState = 'loading' | 'empty' | 'error' | 'ready';

interface PostQueryResult {
  status: QueryState;
  posts: Post[];
  error: ApiError | null;
  retry: () => void;
  refetch: () => Promise<void>;
}

/** Satu hook per resource dengan 4 state eksplisit; `load` stabil dari pemanggil. */
export function usePostQuery(
  key: string,
  load: () => Promise<Post[]>,
): PostQueryResult {
  const [status, setStatus] = useState<QueryState>('loading');
  const [posts, setPosts] = useState<Post[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await load();
      setPosts(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setPosts([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [key, load, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { status, posts, error, retry, refetch };
}
