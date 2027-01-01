import { useCallback, useEffect, useState } from 'react';
import {
  designBatchesApi,
  mapDesignBatchError,
  DESIGN_BATCH_PAGE_LIMIT,
  type DesignBatchCard,
  type DesignBatchDetail,
} from '../api/design-batches';
import type { QueryState } from './use-post-query';

export interface DesignBatchesListQuery {
  status: QueryState;
  batches: DesignBatchCard[];
  total: number;
  page: number;
  limit: number;
  error: string | null;
  retry: () => void;
}

/** Satu hook per resource daftar batch desain (4 state). */
export function useDesignBatchesQuery(page: number): DesignBatchesListQuery {
  const [status, setStatus] = useState<QueryState>('loading');
  const [batches, setBatches] = useState<DesignBatchCard[]>([]);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(DESIGN_BATCH_PAGE_LIMIT);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await designBatchesApi.list(page, DESIGN_BATCH_PAGE_LIMIT);
      setBatches(result.batches);
      setTotal(result.total);
      setLimit(result.limit);
      setStatus(result.batches.length ? 'ready' : 'empty');
    } catch (err) {
      setBatches([]);
      setTotal(0);
      setError(mapDesignBatchError(err, 'Daftar batch desain belum dapat dimuat. Coba lagi.'));
      setStatus('error');
    }
  }, [page, attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return {
    status, batches, total, page, limit, error,
    retry: () => setAttempt((n) => n + 1),
  };
}

export interface DesignBatchDetailQuery {
  status: QueryState;
  detail: DesignBatchDetail | null;
  error: string | null;
  retry: () => void;
}

/** Satu hook per resource detail satu batch desain (4 state). */
export function useDesignBatchDetailQuery(batchId: string | null): DesignBatchDetailQuery {
  const [status, setStatus] = useState<QueryState>(batchId ? 'loading' : 'empty');
  const [detail, setDetail] = useState<DesignBatchDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    if (!batchId) {
      setStatus('empty');
      setDetail(null);
      setError(null);
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const result = await designBatchesApi.get(batchId);
      setDetail(result);
      setStatus(result ? 'ready' : 'empty');
    } catch (err) {
      setDetail(null);
      setError(mapDesignBatchError(err, 'Detail batch belum dapat dimuat. Coba lagi.'));
      setStatus('error');
    }
  }, [batchId, attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, detail, error, retry: () => setAttempt((n) => n + 1) };
}
