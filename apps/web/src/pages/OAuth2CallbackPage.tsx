import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import { Link, useSearchParams } from 'react-router';
import { PageSkeleton } from '../components/States';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import {
  OAUTH2_CONNECT_SPECS,
  mapOAuth2CallbackError,
  oauth2ConnectApi,
  type OAuth2ProviderId,
} from '../api/oauth2-connect';
import type { QueryState } from '../hooks/use-post-query';

export interface OAuth2CallbackViewProps {
  providerId: OAuth2ProviderId;
  status: QueryState;
  error: string | null;
  onRetry: () => void;
  canRetry: boolean;
}

/** Tampilan murni callback OAuth2 host-tetap; tidak pernah menampilkan code, state, atau token. */
export function OAuth2CallbackView({
  providerId, status, error, onRetry, canRetry,
}: OAuth2CallbackViewProps) {
  const spec = OAUTH2_CONNECT_SPECS[providerId];
  return (
    <div className="mx-auto max-w-2xl space-y-6 py-8">
      <header className="space-y-2 border-b border-line-soft pb-5">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Penghubungan channel
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink">{spec.displayName}</h1>
      </header>

      <section
        aria-labelledby="status-penghubungan"
        className="space-y-4 rounded-xl border border-line bg-panel p-6 shadow-panel"
      >
        <h2 id="status-penghubungan" className="text-xl font-bold tracking-tight text-ink">
          {status === 'loading' && 'Menyelesaikan penghubungan…'}
          {status === 'ready' && `${spec.displayName} terhubung.`}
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
              Channel {spec.displayName} tersimpan terenkripsi di server dan tidak ditampilkan kembali.
            </p>
            <Link
              to={spec.channelsPath}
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
              to={spec.channelsPath}
              className="inline-flex min-h-9 items-center text-sm font-semibold text-brand-ink hover:underline"
            >
              Kembali ke halaman channel
            </Link>
          </div>
        )}

        {status === 'empty' && (
          <div className="space-y-4">
            <p className="text-sm leading-6 text-ink-muted">
              Tautan penghubungan {spec.displayName} tidak memiliki kode atau state yang diperlukan.
              Mulai lagi dari halaman channel.
            </p>
            <Link
              to={spec.channelsPath}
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

/** Callback OAuth2 untuk provider terdaftar pada path persis spec BE. */
export function OAuth2CallbackPage({ providerId }: { providerId: OAuth2ProviderId }) {
  const spec = OAUTH2_CONNECT_SPECS[providerId];
  const [searchParams, setSearchParams] = useSearchParams();
  const [params] = useState(() => ({
    code: searchParams.get('code'),
    state: searchParams.get('state'),
  }));
  const [status, setStatus] = useState<QueryState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const submitted = useRef(-1);

  // code/state tidak disimpan di URL yang tertampil setelah dibaca sekali.
  useEffect(() => {
    if (searchParams.has('code') || searchParams.has('state')) {
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (submitted.current === attempt) return;
    submitted.current = attempt;
    const { code, state } = params;
    if (
      !code || !state ||
      code.length > 4096 || state.length > 128 ||
      !/^[a-f0-9]{32,128}$/i.test(state)
    ) {
      setError(null);
      setRetryable(false);
      setStatus(code && state ? 'error' : 'empty');
      if (code && state) {
        setError(`Tautan penghubungan ${spec.displayName} tidak valid. Mulai lagi dari halaman channel.`);
      }
      return;
    }
    setStatus('loading');
    setError(null);
    setRetryable(false);
    void (async () => {
      try {
        await oauth2ConnectApi.callback(providerId, code, state);
        setStatus('ready');
      } catch (err) {
        setError(mapOAuth2CallbackError(providerId, err));
        setRetryable(!(err instanceof ApiError) || err.status >= 500);
        setStatus('error');
      }
    })();
  }, [params, attempt, providerId, spec.displayName]);

  return (
    <OAuth2CallbackView
      providerId={providerId}
      status={status}
      error={error}
      canRetry={status === 'error' && retryable}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
}
