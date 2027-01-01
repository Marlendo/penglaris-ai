import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  analyticsApi,
  type AlertRuleDisplay,
  type AnalyticsPreset,
  type AnalyticsSummary,
  type PostAnalytics,
} from '../api/analytics';
import { postCommentsApi, type PostComment } from '../api/engagement';
import type { QueryState } from './use-post-query';

function asApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
}

const EMPTY_SUMMARY: AnalyticsSummary = {
  hasData: false,
  dataSourceLabel: 'Dari data tersimpan',
  kpis: [],
  series: [],
  channels: [],
};

const EMPTY_POST: PostAnalytics = {
  hasData: false,
  dataSourceLabel: 'Dari data tersimpan',
  metrics: [],
  series: [],
};

/** Satu hook per resource ringkasan analytics org (4 state eksplisit). */
export function useAnalyticsSummaryQuery(days: AnalyticsPreset) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [summary, setSummary] = useState<AnalyticsSummary>(EMPTY_SUMMARY);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await analyticsApi.summary(days);
      setSummary(data);
      setStatus(data.hasData ? 'ready' : 'empty');
    } catch (err) {
      setSummary(EMPTY_SUMMARY);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [days, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, summary, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource analytics satu postingan. */
export function usePostAnalyticsQuery(postId: string) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [summary, setSummary] = useState<PostAnalytics>(EMPTY_POST);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await analyticsApi.post(postId);
      setSummary(data);
      setStatus(data.hasData ? 'ready' : 'empty');
    } catch (err) {
      setSummary(EMPTY_POST);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [postId, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, summary, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource aturan peringatan (read-only). */
export function useAlertRulesQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [rules, setRules] = useState<AlertRuleDisplay[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await analyticsApi.alertRules(true);
      setRules(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setRules([]);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, rules, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource komentar postingan (filter ?unread=true bila aktif). */
export function usePostCommentsQuery(postId: string, unreadOnly = false) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [comments, setComments] = useState<PostComment[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await postCommentsApi.list(postId, unreadOnly);
      setComments(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setComments([]);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [postId, unreadOnly, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, comments, error, retry: () => setAttempt((n) => n + 1), refetch };
}
