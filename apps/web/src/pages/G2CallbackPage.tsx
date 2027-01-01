import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import { Link, useSearchParams } from 'react-router';
import { PageSkeleton } from '../components/States';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import {
  G2_FAMILY_LABELS,
  G2_FAMILY_SPECS,
  g2InstanceApi,
  mapG2CallbackError,
  type G2FamilyId,
  type G2Identifier,
} from '../api/g2-instance-connect';
import type { QueryState } from '../hooks/use-post-query';

export interface G2CallbackViewProps {
  family: G2FamilyId;
  identifier: G2Identifier;
  status: QueryState;
  error: string | null;
  onRetry: () => void;
  canRetry: boolean;
}

/** Tampilan murni callback G2 per-instance; tidak pernah menampilkan session, code, state, atau token. */
export function G2CallbackView({
  family, identifier, status, error, onRetry, canRetry,
}: G2CallbackViewProps) {
  const label = G2_FAMILY_LABELS[identifier];
  const missingCopy = G2_FAMILY_SPECS[family].callbackQuery === 'session'
    ? `Tautan penghubungan ${label} tidak memiliki sesi yang diperlukan. Mulai lagi dari halaman channel.`
    : `Tautan penghubungan ${label} tidak memiliki kode atau state yang diperlukan. Mulai lagi dari halaman channel.`;
  return (
    <div className="mx-auto max-w-2xl space-y-6 py-8">
      <header className="space-y-2 border-b border-line-soft pb-5">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Penghubungan channel
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink">{label}</h1>
      </header>

      <section
        aria-labelledby="status-penghubungan"
        className="space-y-4 rounded-xl border border-line bg-panel p-6 shadow-panel"
      >
        <h2 id="status-penghubungan" className="text-xl font-bold tracking-tight text-ink">
          {status === 'loading' && 'Menyelesaikan penghubungan…'}
          {status === 'ready' && `${label} terhubung.`}
          {status === 'error' && 'Penghubungan belum selesai'}
          {status === 'empty' && 'Tautan penghubungan tidak lengkap'}
        </h2>

        {status === 'loading' && (
          <>
            <PageSkeleton />
            <p role="status" aria-live="polite" className="text-sm text-ink-muted">
              Menyelesaikan penghubungan…
            </p>
          </>
        )}

        {status === 'ready' && (
          <>
            <p role="status" className="text-sm leading-6 text-ink-muted">
              Channel {label} tersimpan terenkripsi di server dan tidak ditampilkan kembali.
            </p>
            <Link
              to="/settings/channels"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
            >
              Kembali ke halaman channel →
            </Link>
          </>
        )}

        {status === 'error' && (
          <div className="space-y-4">
            <SettingsErrorBox message={error} {...(canRetry ? { onRetry } : {})} />
            <Link
              to="/settings/channels"
              className="inline-flex min-h-9 items-center text-sm font-semibold text-brand-ink hover:underline"
            >
              Kembali ke halaman channel
            </Link>
          </div>
        )}

        {status === 'empty' && (
          <div className="space-y-4">
            <p className="text-sm leading-6 text-ink-muted">{missingCopy}</p>
            <Link
              to="/settings/channels"
              className="inline-flex min-h-9 items-center text-sm font-semibold text-brand-ink hover:underline"
            >
              Kembali ke halaman channel
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}

/** Callback G2 per identifier exact; MiAuth memetakan ?session= ke {code: session, state: session}. */
export function G2CallbackPage({
  family, identifier,
}: {
  family: G2FamilyId;
  identifier: G2Identifier;
}) {
  const useSession = G2_FAMILY_SPECS[family].callbackQuery === 'session';
  const [searchParams, setSearchParams] = useSearchParams();
  const [params] = useState(() => ({
    code: useSession ? null : searchParams.get('code'),
    state: useSession ? null : searchParams.get('state'),
    session: useSession ? searchParams.get('session') : null,
  }));
  const [status, setStatus] = useState<QueryState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const submitted = useRef(-1);

  // Parameter callback tidak disimpan di URL yang tertampil setelah dibaca sekali.
  useEffect(() => {
    if (
      searchParams.has('session') || searchParams.has('code') || searchParams.has('state')
    ) {
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (submitted.current === attempt) return;
    submitted.current = attempt;
    const session = params.session;
    const code = useSession ? session : params.code;
    const state = useSession ? session : params.state;
    const validSession = useSession
      ? Boolean(session && /^[a-f0-9]{32}$/.test(session))
      : Boolean(code && state && code.length <= 4096 && state.length <= 128 &&
          /^[a-f0-9]{32,128}$/i.test(state));
    if (!validSession) {
      const hasParams = useSession ? Boolean(session) : Boolean(code && state);
      setRetryable(false);
      setStatus(hasParams ? 'error' : 'empty');
      setError(hasParams ? mapG2CallbackError(new ApiError('VALIDATION_ERROR', 400), identifier) : null);
      return;
    }
    setStatus('loading');
    setError(null);
    setRetryable(false);
    void (async () => {
      try {
        await g2InstanceApi.callback(identifier, code!, state!);
        setStatus('ready');
      } catch (err) {
        setError(mapG2CallbackError(err, identifier));
        setRetryable(!(err instanceof ApiError) || err.status >= 500);
        setStatus('error');
      }
    })();
  }, [params, attempt, identifier, useSession]);

  return (
    <G2CallbackView
      family={family}
      identifier={identifier}
      status={status}
      error={error}
      canRetry={status === 'error' && retryable}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
}
