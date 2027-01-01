import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ApiError, setActiveOrgHeader } from '../api/client';
import { orgApi, type Organization } from '../api/organizations';
import { useMe } from './AuthProvider';

export type OrgStatus = 'loading' | 'ready' | 'empty' | 'error';

interface OrgContextValue {
  status: OrgStatus;
  /** Rekaman internal; `id` hanya untuk path/header org-scoped, tidak dirender. */
  orgs: Organization[];
  activeOrg: Organization | null;
  error: ApiError | null;
  selectOrg: (name: string) => void;
  retry: () => void;
  refresh: () => Promise<void>;
}

const OrgContext = createContext<OrgContextValue | null>(null);

/** Satu sumber daftar org untuk shell, header X-Org-Id, dan halaman organizations. */
export function OrgProvider({ children }: { children: ReactNode }) {
  const { status: authStatus } = useMe();
  const [status, setStatus] = useState<OrgStatus>('loading');
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [activeName, setActiveName] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refresh = useCallback(async () => {
    if (authStatus !== 'authenticated') return;
    setStatus('loading');
    setError(null);
    try {
      const list = await orgApi.listRecords();
      setOrgs(list);
      setActiveName((current) =>
        current && list.some((o) => o.name === current) ? current : (list[0]?.name ?? null),
      );
      setStatus(list.length ? 'ready' : 'empty');
    } catch (err) {
      setOrgs([]);
      setActiveName(null);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [authStatus]);

  useEffect(() => {
    if (authStatus === 'authenticated') void refresh();
  }, [authStatus, refresh, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const selectOrg = useCallback((name: string) => setActiveName(name), []);

  const activeOrg = useMemo(
    () => orgs.find((o) => o.name === activeName) ?? orgs[0] ?? null,
    [orgs, activeName],
  );

  useEffect(() => {
    setActiveOrgHeader(activeOrg?.id ?? null);
    return () => setActiveOrgHeader(null);
  }, [activeOrg?.id]);

  const value = useMemo<OrgContextValue>(
    () => ({ status, orgs, activeOrg, error, selectOrg, retry, refresh }),
    [status, orgs, activeOrg, error, selectOrg, retry, refresh],
  );

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

export function useOrganizations(): OrgContextValue {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error('useOrganizations harus dipakai di dalam OrgProvider');
  return ctx;
}
