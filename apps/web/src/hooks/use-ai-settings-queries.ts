import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  aiSettingsApi,
  type AiConfigSummary,
  type AiProviderCatalogItem,
  type AiSpendDisplay,
  type AiStatusDisplay,
} from '../api/ai-settings';
import type { QueryState } from './use-post-query';

interface ResourceState<T> {
  status: QueryState;
  data: T | null;
  error: ApiError | null;
  retry: () => void;
  refetch: () => Promise<void>;
}

function asApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
}

/** Satu hook per resource katalog 31 provider AI. */
export function useAiCatalogQuery(): ResourceState<AiProviderCatalogItem[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<AiProviderCatalogItem[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await aiSettingsApi.catalog();
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource status AI org (/ai/status). */
export function useAiStatusQuery(
  catalog: ReadonlyMap<string, AiProviderCatalogItem>,
): ResourceState<AiStatusDisplay> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<AiStatusDisplay | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await aiSettingsApi.status(catalog);
      setData(result);
      setStatus('ready');
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [catalog, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource ringkasan config org metadata-only. */
export function useAiConfigQuery(
  catalog: ReadonlyMap<string, AiProviderCatalogItem>,
): ResourceState<AiConfigSummary> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<AiConfigSummary | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await aiSettingsApi.config(catalog);
      setData(result);
      setStatus('ready');
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [catalog, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource log penggunaan terakhir org. */
export function useAiSpendQuery(
  catalog: ReadonlyMap<string, AiProviderCatalogItem>,
): ResourceState<AiSpendDisplay[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<AiSpendDisplay[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await aiSettingsApi.spend(catalog);
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [catalog, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}
