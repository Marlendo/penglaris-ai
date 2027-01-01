import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  campaignApi,
  type Campaign,
} from '../api/campaigns';
import {
  campaignItemsApi,
  campaignNotesApi,
  type CampaignItem,
  type CampaignNote,
} from '../api/campaign-details';
import { postApi, type Post } from '../api/posts';
import type { QueryState } from './use-post-query';

function asApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
}

/** Satu hook per resource campaigns (list), 4 state eksplisit. */
export function useCampaignsQuery(page = 0, limit = 20) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<Campaign[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await campaignApi.list(page, limit);
      setItems(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [page, limit, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, items, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource campaign tunggal. */
export function useCampaignQuery(campaignId: string) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await campaignApi.get(campaignId);
      setCampaign(data);
      setStatus(data ? 'ready' : 'error');
      if (!data) setError(new ApiError('NOT_FOUND', 404));
    } catch (err) {
      setCampaign(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [campaignId, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, campaign, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource campaign items. */
export function useCampaignItemsQuery(campaignId: string) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [items, setItems] = useState<CampaignItem[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await campaignItemsApi.list(campaignId);
      setItems(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setItems([]);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [campaignId, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, items, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource campaign notes. */
export function useCampaignNotesQuery(campaignId: string, currentUserId?: string) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [notes, setNotes] = useState<CampaignNote[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await campaignNotesApi.list(campaignId, currentUserId);
      setNotes(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setNotes([]);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [campaignId, currentUserId, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, notes, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource postingan org (opsi tambah item post). */
export function useCampaignPostsQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [posts, setPosts] = useState<Post[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await postApi.list();
      setPosts(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setPosts([]);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, posts, error, retry: () => setAttempt((n) => n + 1), refetch };
}
