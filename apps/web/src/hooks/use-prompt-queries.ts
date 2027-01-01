import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  promptLibraryApi,
  promptTemplatesApi,
  type PromptLibraryItem,
  type PromptTemplateItem,
} from '../api/prompts';
import type { QueryState } from './use-post-query';

/** Satu hook per resource: template prompt milik org. */
export function usePromptTemplatesQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<PromptTemplateItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await promptTemplatesApi.list();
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

/** Satu hook per resource: pustaka prompt milik org. */
export function usePromptLibraryQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<PromptLibraryItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await promptLibraryApi.list();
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
