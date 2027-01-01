import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  commsConfigApi,
  contentPackConfigApi,
  vpnConfigApi,
  type CommsCatalogItem,
  type CommsConfigItem,
  type CommsUserLinkItem,
  type ContentPackCatalogItem,
  type ContentPackConfigState,
  type VpnCatalogItem,
  type VpnConfigItem,
} from '../api/extended-configs';
import type { QueryState } from './use-post-query';

/** Satu hook per resource dengan 4 state eksplisit; section gagal terisolasi. */
export function useCommsCatalogQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<CommsCatalogItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await commsConfigApi.catalog();
      setItems(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, items, error, retry: () => setAttempt((n) => n + 1), refetch };
}

export function useCommsConfigQuery(catalog: readonly CommsCatalogItem[]) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<CommsConfigItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await commsConfigApi.config(catalog);
      setItems(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt, catalog]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, items, error, retry: () => setAttempt((n) => n + 1), refetch };
}

export function useCommsLinksQuery(catalog: readonly CommsCatalogItem[]) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<CommsUserLinkItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await commsConfigApi.links(catalog);
      setItems(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt, catalog]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, items, error, retry: () => setAttempt((n) => n + 1), refetch };
}

export function useVpnCatalogQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<VpnCatalogItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await vpnConfigApi.catalog();
      setItems(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, items, error, retry: () => setAttempt((n) => n + 1), refetch };
}

export function useVpnConfigQuery(catalog: readonly VpnCatalogItem[]) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<VpnConfigItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await vpnConfigApi.list(catalog);
      setItems(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt, catalog]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, items, error, retry: () => setAttempt((n) => n + 1), refetch };
}

export function useContentPackCatalogQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<ContentPackCatalogItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await contentPackConfigApi.catalog();
      setItems(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, items, error, retry: () => setAttempt((n) => n + 1), refetch };
}

export function useContentPackConfigQuery(catalog: readonly ContentPackCatalogItem[]) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [state, setState] = useState<ContentPackConfigState | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await contentPackConfigApi.config(catalog);
      setState(data);
      setStatus('ready');
    } catch (err) {
      setState(null);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [attempt, catalog]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, state, error, retry: () => setAttempt((n) => n + 1), refetch };
}
