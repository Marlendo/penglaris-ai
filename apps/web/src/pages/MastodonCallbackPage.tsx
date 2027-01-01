import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import { Link, useSearchParams } from 'react-router';
import { PageSkeleton } from '../components/States';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import {
  G2_MASTODON_LABELS,
  mapG2MastodonCallbackError,
  mastodonConnectApi,
  type G2MastodonIdentifier,
} from '../api/mastodon-connect';
import type { QueryState } from '../hooks/use-post-query';

export interface MastodonCallbackViewProps {
  identifier: G2MastodonIdentifier;
  status: QueryState;
  error: string | null;
  onRetry: () => void;
  canRetry: boolean;
}

/** Tampilan murni callback Mastodon-API; tidak pernah menampilkan code, state, atau token. */
export function MastodonCallbackView({
  identifier, status, error, onRetry, canRetry,
}: MastodonCallbackViewProps) {
  const label = G2_MASTODON_LABELS[identifier];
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
            <p className="text-sm leading-6 text-ink-muted">
              Tautan penghubungan {label} tidak memiliki kode atau state yang diperlukan.
              Mulai lagi dari halaman channel.
            </p>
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

/** Callback per identifier keluarga Mastodon-API (path exact, bukan wildcard). */
export function MastodonCallbackPage({ identifier }: { identifier: G2MastodonIdentifier }) {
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
      !/^[a-f0-9]{32,128}$/.test(state)
    ) {
      setError(null);
      setRetryable(false);
      setStatus(code && state ? 'error' : 'empty');
      if (code && state) {
        setError(mapG2MastodonCallbackError(new ApiError('VALIDATION_ERROR', 400), identifier));
      }
      return;
    }
    setStatus('loading');
    setError(null);
    setRetryable(false);
    void (async () => {
      try {
        await mastodonConnectApi.callback(identifier, code, state);
        setStatus('ready');
      } catch (err) {
        setError(mapG2MastodonCallbackError(err, identifier));
        setRetryable(!(err instanceof ApiError) || err.status >= 500);
        setStatus('error');
      }
    })();
  }, [params, attempt, identifier]);

  return (
    <MastodonCallbackView
      identifier={identifier}
      status={status}
      error={error}
      canRetry={status === 'error' && retryable}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
}
