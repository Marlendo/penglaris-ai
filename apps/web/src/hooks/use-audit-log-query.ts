import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { auditLogApi, type AuditLogPage } from '../api/audit-log';
import type { QueryState } from './use-post-query';

/** Satu hook per resource log audit (4 state eksplisit). */
export function useAuditLogQuery(limit: number, offset: number) {
  const [status, setStatus] = useState<QueryState>('loading');
  const [page, setPage] = useState<AuditLogPage | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refetch = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const data = await auditLogApi.list(limit, offset);
      setPage(data);
      setStatus(data.items.length ? 'ready' : 'empty');
    } catch (err) {
      setPage(null);
      setError(err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0));
      setStatus('error');
    }
  }, [limit, offset, attempt]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { status, page, error, retry: () => setAttempt((n) => n + 1), refetch };
}
