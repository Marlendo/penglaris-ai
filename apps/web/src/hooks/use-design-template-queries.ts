import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  designTemplatesApi,
  type DesignTemplateItem,
  type DesignTemplateListFilter,
  type DesignTemplateListPage,
  type TemplateFolderNode,
} from '../api/design-templates';
import type { QueryState } from './use-post-query';

interface ResourceState<T> {
  status: QueryState;
  data: T | null;
  error: ApiError | null;
  retry: () => void;
  refetch: () => Promise<T | null>;
}

function asApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
}

/** Satu hook per resource daftar template (4 state eksplisit). */
export function useDesignTemplatesQuery(filter: DesignTemplateListFilter): ResourceState<DesignTemplateListPage> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<DesignTemplateListPage | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await designTemplatesApi.list(filter);
      setData(result);
      setStatus(result.templates.length ? 'ready' : 'empty');
      return result;
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
      return null;
    }
  }, [
    attempt,
    filter.scope,
    filter.query,
    filter.category,
    filter.folderId,
    filter.sort,
    filter.page,
    filter.limit,
  ]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource pohon folder template. */
export function useTemplateFoldersQuery(): ResourceState<TemplateFolderNode[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<TemplateFolderNode[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await designTemplatesApi.folders();
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
      return result;
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
      return null;
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource detail satu template. */
export function useDesignTemplateDetailQuery(id: string | null): ResourceState<DesignTemplateItem> {
  const [status, setStatus] = useState<QueryState>(id ? 'loading' : 'empty');
  const [data, setData] = useState<DesignTemplateItem | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    if (!id) {
      setStatus('empty');
      setData(null);
      setError(null);
      return null;
    }
    setStatus('loading');
    setError(null);
    try {
      const result = await designTemplatesApi.get(id);
      setData(result);
      setStatus(result ? 'ready' : 'empty');
      return result;
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
      return null;
    }
  }, [id, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}
