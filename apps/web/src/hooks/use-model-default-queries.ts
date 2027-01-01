import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  defaultsApi,
  type CatalogOption,
  type DefaultSlot,
  type SlotCatalog,
} from '../api/model-defaults';
import type { QueryState } from './use-post-query';

interface CatalogEntryState {
  status: QueryState;
  options: CatalogOption[];
  error: ApiError | null;
}

interface CatalogsState {
  status: QueryState;
  entries: Record<string, CatalogEntryState>;
  allEmpty: boolean;
  error: ApiError | null;
  retry: () => void;
  refetch: () => Promise<void>;
}

function asApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
}

function useDefaultSlotsLoader(resource: 'ai' | 'media') {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<DefaultSlot[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await defaultsApi(resource).list();
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
      return result;
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
      return null;
    }
  }, [resource, attempt]);

  useEffect(() => { void refetch(); }, [refetch]);

  return {
    status,
    slots: data,
    error,
    retry: () => setAttempt((n) => n + 1),
    refetch,
  };
}

function useSlotCatalogsLoader(resource: 'ai' | 'media', categories: readonly string[]): CatalogsState {
  const [status, setStatus] = useState<QueryState>('loading');
  const [entries, setEntries] = useState<Record<string, CatalogEntryState>>({});
  const [allEmpty, setAllEmpty] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = categories.join(',');

  const refetch = useCallback(async () => {
    if (!categories.length) {
      setStatus('empty');
      setEntries({});
      setAllEmpty(false);
      setError(null);
      return;
    }
    setStatus('loading');
    setError(null);
    const results = await Promise.all(
      categories.map(async (category) => {
        try {
          const catalog: SlotCatalog | null = await defaultsApi(resource).catalog(category);
          return [category, {
            status: (catalog?.options.length ? 'ready' : 'empty') as QueryState,
            options: catalog?.options ?? [],
            error: null,
          }] as const;
        } catch (err) {
          return [category, {
            status: 'error' as QueryState,
            options: [],
            error: asApiError(err),
          }] as const;
        }
      }),
    );
    const next = Object.fromEntries(results) as Record<string, CatalogEntryState>;
    setEntries(next);
    const failed = results.filter(([, v]) => v.status === 'error');
    const hasOptions = results.some(([, v]) => v.options.length > 0);
    setAllEmpty(failed.length === 0 && !hasOptions);
    setError(failed.length === results.length ? failed[0]![1].error : null);
    setStatus(failed.length === results.length ? 'error' : failed.length ? 'ready' : hasOptions ? 'ready' : 'empty');
  }, [resource, key, attempt]);

  useEffect(() => { void refetch(); }, [refetch]);

  return {
    status,
    entries,
    allEmpty,
    error,
    retry: () => setAttempt((n) => n + 1),
    refetch,
  };
}

/** Satu hook per resource daftar default AI. */
export function useAiDefaultsQuery() {
  return useDefaultSlotsLoader('ai');
}

/** Satu hook per resource katalog default AI (per slot, section terisolasi). */
export function useAiCatalogsQuery(categories: readonly string[]) {
  return useSlotCatalogsLoader('ai', categories);
}

/** Satu hook per resource daftar default media. */
export function useMediaDefaultsQuery() {
  return useDefaultSlotsLoader('media');
}

/** Satu hook per resource katalog default media (per slot, section terisolasi). */
export function useMediaCatalogsQuery(categories: readonly string[]) {
  return useSlotCatalogsLoader('media', categories);
}
