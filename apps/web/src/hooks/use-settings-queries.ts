import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import {
  settingsApi,
  type OrgMember,
  type OrgRole,
  type ProfileData,
  type SubscriptionDisplay,
} from '../api/settings';
import type { QueryState } from './use-post-query';

function asApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
}

/** Satu hook per resource profil. */
export function useProfileQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      setProfile(await settingsApi.getProfile());
      setStatus('ready');
    } catch (err) {
      setProfile(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, profile, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource anggota org. */
export function useMembersQuery(orgId?: string) {
  const [status, setStatus] = useState<QueryState>(orgId ? 'loading' : 'empty');
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    if (!orgId) {
      setMembers([]);
      setStatus('empty');
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const data = await settingsApi.listMembers(orgId);
      setMembers(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setMembers([]);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [orgId, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, members, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource katalog peran (read-only). */
export function useRolesQuery() {
  const [status, setStatus] = useState<QueryState>('loading');
  const [roles, setRoles] = useState<OrgRole[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await settingsApi.listRoles();
      setRoles(data);
      setStatus(data.length ? 'ready' : 'empty');
    } catch (err) {
      setRoles([]);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, roles, error, retry: () => setAttempt((n) => n + 1), refetch };
}

/** Satu hook per resource status langganan org. */
export function useSubscriptionQuery(orgId?: string) {
  const [status, setStatus] = useState<QueryState>(orgId ? 'loading' : 'empty');
  const [subscription, setSubscription] = useState<SubscriptionDisplay | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    if (!orgId) {
      setSubscription(null);
      setStatus('empty');
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      setSubscription(await settingsApi.getSubscription(orgId));
      setStatus('ready');
    } catch (err) {
      setSubscription(null);
      setError(asApiError(err));
      setStatus('error');
    }
  }, [orgId, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, subscription, error, retry: () => setAttempt((n) => n + 1), refetch };
}
