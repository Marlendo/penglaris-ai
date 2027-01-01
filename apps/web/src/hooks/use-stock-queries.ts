import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildStockParams,
  mapStockError,
  stockMediaApi,
  type StockCard,
  type StockFilters,
  type StockKind,
  type StockSearchResult,
} from '../api/stock-media';
import type { QueryState } from './use-post-query';

export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/** Satu hook per resource jenis stok; `enabled` menjaga state tab lain tetap terisolasi. */
export function useStockSearchQuery(
  kind: StockKind,
  filters: StockFilters,
  enabled: boolean,
): StockSearchResult & { retry: () => void; refetch: () => Promise<void> } {
  const key = buildStockParams(kind, filters);
  const latest = useRef({ kind, filters, page: filters.page });
  latest.current = { kind, filters, page: filters.page };
  const [state, setState] = useState<StockSearchResult>({
    status: 'loading', cards: [], page: filters.page, totalPages: 0, error: null,
  });
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    const current = latest.current;
    setState({ status: 'loading', cards: [], page: current.page, totalPages: 0, error: null });
    try {
      const result = await stockMediaApi.search(current.kind, current.filters);
      setState(result);
    } catch (err) {
      setState({
        status: 'error', cards: [], page: current.page, totalPages: 0,
        error: mapStockError(err),
      });
    }
  }, [key, attempt]);

  useEffect(() => {
    if (enabled) void refetch();
  }, [enabled, refetch]);

  return { ...state, retry: () => setAttempt((n) => n + 1), refetch };
}

export interface RelatedStockState {
  status: QueryState;
  cards: StockCard[];
  error: string | null;
  retry: () => void;
}

/** Satu hook per resource hasil terkait foto/video. */
export function useStockRelatedQuery(
  kind: 'photos' | 'videos' | null,
  id: string | null,
): RelatedStockState {
  const [status, setStatus] = useState<QueryState>('empty');
  const [cards, setCards] = useState<StockCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(async () => {
    if (!kind || !id) {
      setStatus('empty');
      setCards([]);
      setError(null);
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const result = await stockMediaApi.related(kind, id);
      setCards(result);
      setStatus(result.length ? 'ready' : 'empty');
    } catch (err) {
      setCards([]);
      setError(mapStockError(err));
      setStatus('error');
    }
  }, [kind, id, attempt]);

  useEffect(() => { void load(); }, [load]);

  return { status, cards, error, retry: () => setAttempt((n) => n + 1) };
}
