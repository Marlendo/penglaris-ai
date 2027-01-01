import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { integrationApi, type IntegrationDisplay } from '../api/integrations';
import { fileApi } from '../api/files';
import {
  signaturesApi,
  type SignatureItem,
} from '../api/signatures';
import type { QueryState } from './use-post-query';

interface ResourceState<T> {
  status: QueryState;
  data: T;
  error: ApiError | null;
  retry: () => void;
  refetch: () => Promise<T>;
}

function asApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
}

/** Satu hook per resource daftar tanda tangan (4 state eksplisit). */
export function useSignaturesQuery(): ResourceState<SignatureItem[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<SignatureItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await signaturesApi.list();
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
      return result;
    } catch (err) {
      setData([]);
      setError(asApiError(err));
      setStatus('error');
      return [];
    }
  }, [attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource tanda tangan default ({} bila kosong). */
export function useDefaultSignatureQuery(): ResourceState<SignatureItem | null> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<SignatureItem | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await signaturesApi.default();
      setData(result);
      setStatus(result ? 'ready' : 'empty');
      return result;
    } catch (err) {
      setData(null);
      setError(asApiError(err));
      setStatus('error');
      return null;
    }
  }, [attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource daftar tanda tangan otomatis. */
export function useAutoSignaturesQuery(): ResourceState<SignatureItem[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<SignatureItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await signaturesApi.auto();
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
      return result;
    } catch (err) {
      setData([]);
      setError(asApiError(err));
      setStatus('error');
      return [];
    }
  }, [attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource opsi channel dari GET /integrations. */
export function useSignatureChannelsQuery(): ResourceState<IntegrationDisplay[]> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<IntegrationDisplay[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await integrationApi.list();
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
      return result;
    } catch (err) {
      setData([]);
      setError(asApiError(err));
      setStatus('error');
      return [];
    }
  }, [attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource opsi gambar dari GET /files?type=image. */
export function useSignaturePicturesQuery(): ResourceState<Array<{ id: string; name: string }>> {
  const [status, setStatus] = useState<QueryState>('loading');
  const [data, setData] = useState<Array<{ id: string; name: string }>>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await fileApi.listImageOptions();
      setData(result);
      setStatus(result.length ? 'ready' : 'empty');
      return result;
    } catch (err) {
      setData([]);
      setError(asApiError(err));
      setStatus('error');
      return [];
    }
  }, [attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, data, error, retry: () => setAttempt((n) => n + 1), refetch };
}
