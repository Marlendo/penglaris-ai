import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildInboxParams,
  mapSocialCommentsError,
  socialCommentsApi,
  type InboxFilterValues,
  type SocialCommentCard,
} from '../api/social-comments';
import type { QueryState } from './use-post-query';

export interface InboxQueryState {
  status: QueryState;
  comments: SocialCommentCard[];
  nextCursor: string | null;
  error: string | null;
  loadingMore: boolean;
  moreError: string | null;
  retry: () => void;
  loadMore: () => void;
}

/** Satu hook per resource inbox sosial; cursor pagination akumulatif, tanpa optimistic update. */
export function useInboxQuery(filters: InboxFilterValues): InboxQueryState {
  const key = buildInboxParams({ ...filters, cursor: null });
  const latest = useRef(filters);
  latest.current = filters;
  const generation = useRef(0);
  const [status, setStatus] = useState<QueryState>('loading');
  const [comments, setComments] = useState<SocialCommentCard[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const fetchPage = useCallback(async (cursor: string | null, append: boolean, gen: number) => {
    if (append) {
      setLoadingMore(true);
      setMoreError(null);
    } else {
      setStatus('loading');
      setError(null);
    }
    try {
      const page = await socialCommentsApi.getInbox({ ...latest.current, cursor });
      if (gen !== generation.current) return;
      setComments((prev) => append ? [...prev, ...page.comments] : page.comments);
      setNextCursor(page.nextCursor);
      if (!append) setStatus(page.comments.length ? 'ready' : 'empty');
    } catch (err) {
      if (gen !== generation.current) return;
      const message = mapSocialCommentsError(err, 'Daftar komentar channel belum dapat dimuat. Coba lagi.');
      if (append) setMoreError(message);
      else {
        setComments([]);
        setNextCursor(null);
        setError(message);
        setStatus('error');
      }
    } finally {
      if (gen === generation.current && append) setLoadingMore(false);
    }
  }, [key, attempt]);

  useEffect(() => {
    generation.current += 1;
    const gen = generation.current;
    setComments([]);
    setNextCursor(null);
    void fetchPage(null, false, gen);
  }, [fetchPage]);

  return {
    status, comments, nextCursor, error, loadingMore, moreError,
    retry: () => setAttempt((n) => n + 1),
    loadMore: () => {
      if (!nextCursor || loadingMore) return;
      void fetchPage(nextCursor, true, generation.current);
    },
  };
}

export interface CountQueryState {
  status: QueryState;
  count: number;
  error: string | null;
  retry: () => void;
}

function useCountQuery(load: () => Promise<number>, fallback: string): CountQueryState {
  const [status, setStatus] = useState<QueryState>('loading');
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const result = await load();
      setCount(result);
      setStatus('ready');
    } catch (err) {
      setCount(0);
      setError(mapSocialCommentsError(err, fallback));
      setStatus('error');
    }
  }, [load, attempt]);

  useEffect(() => { void refetch(); }, [refetch]);
  return { status, count, error, retry: () => setAttempt((n) => n + 1) };
}

/** Hitungan belum dibaca inbox terisolasi dari daftar. */
export function useInboxUnreadCountQuery(): CountQueryState {
  const load = useCallback(() => socialCommentsApi.getInboxUnreadCount(), []);
  return useCountQuery(load, 'Hitungan belum dibaca belum dapat dimuat.');
}

/** Hitungan belum dibaca satu postingan terisolasi dari daftar komentar. */
export function usePostSocialUnreadCountQuery(postId: string): CountQueryState {
  const load = useCallback(
    () => socialCommentsApi.getPostUnreadCount(postId),
    [postId],
  );
  return useCountQuery(load, 'Hitungan belum dibaca belum dapat dimuat.');
}

/** Satu hook per resource komentar sosial satu postingan; read-only + cursor. */
export function usePostSocialCommentsQuery(postId: string): InboxQueryState {
  const [status, setStatus] = useState<QueryState>('loading');
  const [comments, setComments] = useState<SocialCommentCard[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);

  const fetchPage = useCallback(async (cursor: string | null, append: boolean, gen: number) => {
    if (append) {
      setLoadingMore(true);
      setMoreError(null);
    } else {
      setStatus('loading');
      setError(null);
    }
    try {
      const page = await socialCommentsApi.getPostComments(postId, cursor);
      if (gen !== generation.current) return;
      setComments((prev) => append ? [...prev, ...page.comments] : page.comments);
      setNextCursor(page.nextCursor);
      if (!append) setStatus(page.comments.length ? 'ready' : 'empty');
    } catch (err) {
      if (gen !== generation.current) return;
      const message = mapSocialCommentsError(err, 'Komentar channel postingan ini belum dapat dimuat. Coba lagi.');
      if (append) setMoreError(message);
      else {
        setComments([]);
        setNextCursor(null);
        setError(message);
        setStatus('error');
      }
    } finally {
      if (gen === generation.current && append) setLoadingMore(false);
    }
  }, [postId, attempt]);

  useEffect(() => {
    generation.current += 1;
    const gen = generation.current;
    setComments([]);
    setNextCursor(null);
    void fetchPage(null, false, gen);
  }, [fetchPage]);

  return {
    status, comments, nextCursor, error, loadingMore, moreError,
    retry: () => setAttempt((n) => n + 1),
    loadMore: () => {
      if (!nextCursor || loadingMore) return;
      void fetchPage(nextCursor, true, generation.current);
    },
  };
}
