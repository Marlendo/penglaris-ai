import { useState } from 'react';
import { Badge } from '../ui/button';
import { Button } from '../ui/form/button';
import { PageSkeleton } from '../States';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import type { ChannelConfigMetadata } from '../../api/channel-configs';
import { findIntegrationByProvider, type IntegrationDisplay } from '../../api/integrations';
import {
  FACEBOOK_AUTHORIZE_409_COPY,
  FACEBOOK_CAPABILITY_COPY,
  findFacebookConfig,
  mapFacebookAuthorizeError,
  startFacebookConnect,
} from '../../api/facebook-two-step';
import type { QueryState } from '../../hooks/use-post-query';

export interface FacebookConnectCardViewProps {
  configStatus: QueryState;
  configError: string | null;
  onConfigRetry: () => void;
  redirectUri: string | null;
  integrationsStatus: QueryState;
  integrationsError: string | null;
  onIntegrationsRetry: () => void;
  /** Status murni dari integrations 4c (tanpa optimistic update). */
  connectedChannel: IntegrationDisplay | null;
  busy: boolean;
  error: string | null;
  onConnect: () => void;
}

/** Kartu connect Facebook dua-langkah; memakai konfigurasi BYO existing, tanpa form rahasia baru. */
export function FacebookConnectCardView({
  configStatus, configError, onConfigRetry, redirectUri,
  integrationsStatus, integrationsError, onIntegrationsRetry,
  connectedChannel, busy, error, onConnect,
}: FacebookConnectCardViewProps) {
  return (
    <section
      aria-labelledby="hubungkan-facebook"
      className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 id="hubungkan-facebook" className="text-base font-bold text-ink">
            Facebook
          </h3>
          <p className="text-xs leading-5 text-ink-muted">{FACEBOOK_CAPABILITY_COPY}</p>
        </div>
        {connectedChannel && (
          <Badge tone={connectedChannel.statusText === 'Aktif' ? 'positive' : 'brand'}>
            {connectedChannel.statusText}
          </Badge>
        )}
      </div>

      {configStatus === 'loading' && <PageSkeleton />}
      {configStatus === 'error' && (
        <SettingsErrorBox
          message={configError || 'Daftar konfigurasi belum dapat dimuat.'}
          onRetry={onConfigRetry}
        />
      )}

      {integrationsStatus === 'loading' && !connectedChannel && <PageSkeleton />}
      {integrationsStatus === 'error' && (
        <SettingsErrorBox
          message={integrationsError || 'Daftar channel belum dapat dimuat.'}
          onRetry={onIntegrationsRetry}
        />
      )}

      {connectedChannel && (
        <p className="text-sm text-ink-muted">
          {connectedChannel.label} · {connectedChannel.tokenText}
        </p>
      )}

      {redirectUri && (
        <p className="text-xs leading-5 text-ink-muted">
          Alamat pengalihan pada konfigurasi: {redirectUri}
        </p>
      )}

      {error && <SettingsErrorBox message={error} />}

      {!connectedChannel && configStatus !== 'loading' && configStatus !== 'error' && (
        <Button loading={busy} disabled={busy} onClick={onConnect}>
          {busy ? 'Membuka Facebook…' : 'Hubungkan'}
        </Button>
      )}
    </section>
  );
}

export function FacebookConnectCard({
  configStatus, configError, onConfigRetry, metadata,
  integrationsStatus, integrationsError, onIntegrationsRetry, channels,
  onFocusConfigForm,
}: {
  configStatus: QueryState;
  configError: string | null;
  onConfigRetry: () => void;
  metadata: readonly ChannelConfigMetadata[];
  integrationsStatus: QueryState;
  integrationsError: string | null;
  onIntegrationsRetry: () => void;
  channels: readonly IntegrationDisplay[];
  onFocusConfigForm: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const config = findFacebookConfig(metadata);
  const connectedChannel = findIntegrationByProvider(channels, 'facebook');

  const handleConnect = () => {
    setError(null);
    if (!config) {
      setError(FACEBOOK_AUTHORIZE_409_COPY);
      onFocusConfigForm();
      return;
    }
    setBusy(true);
    void (async () => {
      try {
        await startFacebookConnect(config.id, (url) => window.location.assign(url));
      } catch (err) {
        setError(mapFacebookAuthorizeError(err));
        setBusy(false);
      }
    })();
  };

  return (
    <FacebookConnectCardView
      configStatus={configStatus}
      configError={configError}
      onConfigRetry={onConfigRetry}
      redirectUri={config?.redirectUri ?? null}
      integrationsStatus={integrationsStatus}
      integrationsError={integrationsError}
      onIntegrationsRetry={onIntegrationsRetry}
      connectedChannel={connectedChannel}
      busy={busy}
      error={error}
      onConnect={handleConnect}
    />
  );
}
