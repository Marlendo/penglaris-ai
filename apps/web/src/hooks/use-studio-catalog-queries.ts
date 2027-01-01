import { useCallback, useEffect, useState } from 'react';
import {
  EMPTY_STUDIO_FILTERS,
  buildCatalogParams,
  mapStudioCatalogError,
  studioCatalogApi,
  type StudioCatalogFilters,
  type StudioDetail,
  type StudioSummary,
} from '../api/studio-catalog';
import type { QueryState } from './use-post-query';

export interface StudioCatalogListQuery {
  status: QueryState;
  studios: StudioSummary[];
  total: number;
  error: string | null;
  retry: () => void;
}

/** Satu hook per resource katalog studio terfilter (4 state). */
export function useStudioCatalogQuery(filters: StudioCatalogFilters): StudioCatalogListQuery {
  const key = buildCatalogParams(filters);
  const [status, setStatus] = useState<QueryState>('loading');
  const [studios, setStudios] = useState<StudioSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await studioCatalogApi.list(filters);
      setStudios(result.studios);
      setTotal(result.total);
      setStatus(result.studios.length ? 'ready' : 'empty');
    } catch (err) {
      setStudios([]);
      setTotal(0);
      setError(mapStudioCatalogError(err, 'Katalog studio belum dapat dimuat. Coba lagi.'));
      setStatus('error');
    }
  }, [key, attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, studios, total, error, retry: () => setAttempt((n) => n + 1) };
}

export interface StudioCategoriesQuery {
  status: QueryState;
  categories: string[];
  error: string | null;
  retry: () => void;
}

/** Opsi kategori diambil dari data katalog tak terfilter BE, tanpa taksonomi baru. */
export function useStudioCategoriesQuery(): StudioCategoriesQuery {
  const [status, setStatus] = useState<QueryState>('loading');
  const [categories, setCategories] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await studioCatalogApi.list(EMPTY_STUDIO_FILTERS);
      const distinct = [...new Set(result.studios.flatMap((s) => s.mediaCategories))].sort();
      setCategories(distinct);
      setStatus(distinct.length ? 'ready' : 'empty');
    } catch (err) {
      setCategories([]);
      setError(mapStudioCatalogError(err, 'Daftar kategori belum dapat dimuat. Coba lagi.'));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, categories, error, retry: () => setAttempt((n) => n + 1) };
}

export interface StudioDetailQuery {
  status: QueryState;
  detail: StudioDetail | null;
  error: string | null;
  retry: () => void;
}

/** Satu hook per resource detail satu studio (4 state). */
export function useStudioDetailQuery(provider: string | null): StudioDetailQuery {
  const [status, setStatus] = useState<QueryState>(provider ? 'loading' : 'empty');
  const [detail, setDetail] = useState<StudioDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    if (!provider) {
      setStatus('empty');
      setDetail(null);
      setError(null);
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const result = await studioCatalogApi.get(provider);
      setDetail(result);
      setStatus(result ? 'ready' : 'empty');
    } catch (err) {
      setDetail(null);
      setError(mapStudioCatalogError(err, 'Detail studio belum dapat dimuat. Coba lagi.'));
      setStatus('error');
    }
  }, [provider, attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, detail, error, retry: () => setAttempt((n) => n + 1) };
}
