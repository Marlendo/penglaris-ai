import { useRef, useState } from 'react';
import { Badge } from '../ui/button';
import { Button } from '../ui/form/button';
import { PageSkeleton } from '../States';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import { findIntegrationByProvider, type IntegrationDisplay } from '../../api/integrations';
import {
  BLUESKY_APP_PASSWORD_HELP_COPY,
  BLUESKY_APP_PASSWORD_MAX_CHARS,
  BLUESKY_CAPABILITY_COPY,
  BLUESKY_CONNECTED_NOTE_COPY,
  BLUESKY_HANDLE_MAX_CHARS,
  BLUESKY_PROVIDER_IDENTIFIER,
  blueskyConnectApi,
  mapBlueskyCreateError,
  takeBlueskyPassword,
  validateBlueskyCredentials,
} from '../../api/bluesky-connect';
import type { QueryState } from '../../hooks/use-post-query';

export interface BlueskyChannelCardViewProps {
  status: QueryState;
  error: string | null;
  onRetry: () => void;
  /** Status terhubung murni dari metadata integrations 4c. */
  connectedChannel: IntegrationDisplay | null;
  handleError: string | null;
  passwordError: string | null;
  formError: string | null;
  submitting: boolean;
  onSubmit: () => void;
}

/** Kartu Bluesky: form handle + app password tanpa OAuth; status murni dari integrasi 4c. */
export function BlueskyChannelCardView({
  status, error, onRetry, connectedChannel,
  handleError, passwordError, formError, submitting, onSubmit,
}: BlueskyChannelCardViewProps) {
  return (
    <section
      aria-labelledby="hubungkan-bluesky"
      className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 id="hubungkan-bluesky" className="text-base font-bold text-ink">Bluesky</h3>
          <p className="text-xs leading-5 text-ink-muted">{BLUESKY_CAPABILITY_COPY}</p>
        </div>
        {connectedChannel && (
          <Badge tone={connectedChannel.statusText === 'Aktif' ? 'positive' : 'brand'}>
            {connectedChannel.statusText}
          </Badge>
        )}
      </div>

      {status === 'loading' && <PageSkeleton />}
      {status === 'error' && (
        <SettingsErrorBox
          message={error || 'Daftar channel belum dapat dimuat.'}
          onRetry={onRetry}
        />
      )}

      {connectedChannel && (
        <div className="space-y-2">
          <p className="text-sm text-ink-muted">
            {connectedChannel.label} · {connectedChannel.tokenText}
          </p>
          <p className="text-xs leading-5 text-ink-muted">{BLUESKY_CONNECTED_NOTE_COPY}</p>
        </div>
      )}

      {!connectedChannel && (status === 'empty' || status === 'ready') && (
        <form noValidate onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-4">
          <div>
            <label htmlFor="bluesky-handle" className="text-sm font-semibold text-ink">
              Handle Bluesky
            </label>
            <input
              id="bluesky-handle"
              name="handle"
              type="text"
              autoComplete="off"
              maxLength={BLUESKY_HANDLE_MAX_CHARS}
              placeholder="nama.bsky.social"
              aria-invalid={Boolean(handleError)}
              aria-describedby={handleError ? 'bluesky-handle-error' : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {handleError && (
              <p id="bluesky-handle-error" role="alert" className="mt-1 text-xs text-danger">
                {handleError}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="bluesky-app-password" className="text-sm font-semibold text-ink">
              App password
            </label>
            <input
              id="bluesky-app-password"
              name="appPassword"
              type="password"
              autoComplete="off"
              maxLength={BLUESKY_APP_PASSWORD_MAX_CHARS}
              aria-invalid={Boolean(passwordError)}
              aria-describedby={passwordError ? 'bluesky-app-password-error' : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {passwordError && (
              <p id="bluesky-app-password-error" role="alert" className="mt-1 text-xs text-danger">
                {passwordError}
              </p>
            )}
            <p className="mt-1 text-xs leading-5 text-ink-muted">{BLUESKY_APP_PASSWORD_HELP_COPY}</p>
          </div>

          {formError && <SettingsErrorBox message={formError} />}

          <Button type="submit" loading={submitting} disabled={submitting}>
            {submitting ? 'Menyimpan channel Bluesky…' : 'Simpan channel Bluesky'}
          </Button>
        </form>
      )}
    </section>
  );
}

export function BlueskyChannelCard({
  status, error, onRetry, channels, onCreated,
}: {
  status: QueryState;
  error: string | null;
  onRetry: () => void;
  channels: readonly IntegrationDisplay[];
  onCreated: () => void;
}) {
  // Input tidak terkontrol: app password tidak pernah masuk state React/storage.
  const handleRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [handleError, setHandleError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const connectedChannel = findIntegrationByProvider(channels, BLUESKY_PROVIDER_IDENTIFIER);

  const handleSubmit = () => {
    setHandleError(null);
    setPasswordError(null);
    setFormError(null);
    const handle = (handleRef.current?.value ?? '').trim();
    // Bersihkan dari DOM segera setelah dibaca, sebelum validasi maupun request.
    const password = takeBlueskyPassword(passwordRef.current);
    const errors = validateBlueskyCredentials(handle, password);
    if (errors.name || errors.token) {
      setHandleError(errors.name ?? null);
      setPasswordError(errors.token ?? null);
      return;
    }
    setSubmitting(true);
    void (async () => {
      try {
        await blueskyConnectApi.create(handle, password);
        if (handleRef.current) handleRef.current.value = '';
        // Status kartu berubah hanya dari refetch integrasi 4c (bukan optimistic).
        onCreated();
      } catch (err) {
        setFormError(mapBlueskyCreateError(err));
      } finally {
        if (passwordRef.current) passwordRef.current.value = '';
        setSubmitting(false);
      }
    })();
  };

  return (
    <BlueskyChannelCardView
      status={status}
      error={error}
      onRetry={onRetry}
      connectedChannel={connectedChannel}
      handleError={handleError}
      passwordError={passwordError}
      formError={formError}
      submitting={submitting}
      onSubmit={handleSubmit}
    />
  );
}
