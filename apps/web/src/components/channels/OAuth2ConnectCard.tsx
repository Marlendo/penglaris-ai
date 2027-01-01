import { useState } from 'react';
import { Badge } from '../ui/button';
import { Button } from '../ui/form/button';
import { PageSkeleton } from '../States';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import type { ChannelConfigMetadata } from '../../api/channel-configs';
import type { IntegrationDisplay } from '../../api/integrations';
import {
  OAUTH2_CONNECT_SPECS,
  findOAuth2Config,
  findOAuth2ConnectedChannel,
  mapOAuth2AuthorizeError,
  startOAuth2Connect,
  type OAuth2ProviderId,
} from '../../api/oauth2-connect';
import type { QueryState } from '../../hooks/use-post-query';

export interface OAuth2ConnectCardViewProps {
  providerId: OAuth2ProviderId;
  configStatus: QueryState;
  configError: string | null;
  onConfigRetry: () => void;
  redirectUri: string | null;
  /** Status terhubung murni dari metadata integrations 4c. */
  connectedChannel: IntegrationDisplay | null;
  busy: boolean;
  error: string | null;
  onConnect: () => void;
}

/** Kartu connect generik atas kredensial BYO; tanpa form clientId/secret baru. */
export function OAuth2ConnectCardView({
  providerId, configStatus, configError, onConfigRetry, redirectUri,
  connectedChannel, busy, error, onConnect,
}: OAuth2ConnectCardViewProps) {
  const spec = OAUTH2_CONNECT_SPECS[providerId];
  return (
    <section
      aria-labelledby={`hubungkan-${providerId}`}
      className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 id={`hubungkan-${providerId}`} className="text-base font-bold text-ink">
            {spec.displayName}
          </h3>
          <p className="text-xs leading-5 text-ink-muted">
            Penghubungan memakai konfigurasi channel {spec.displayName} milik organisasi.
          </p>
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

      {spec.capabilityNote && (
        <p className="text-xs leading-5 text-ink-muted">{spec.capabilityNote}</p>
      )}

      {error && <SettingsErrorBox message={error} />}

      {!connectedChannel && configStatus !== 'loading' && configStatus !== 'error' && (
        <Button
          loading={busy}
          disabled={busy}
          onClick={onConnect}
        >
          {busy ? `Membuka ${spec.displayName}…` : 'Hubungkan'}
        </Button>
      )}
    </section>
  );
}

export function OAuth2ConnectCard({
  providerId,
  configStatus, configError, onConfigRetry, metadata, channels, onFocusConfigForm,
}: {
  providerId: OAuth2ProviderId;
  configStatus: QueryState;
  configError: string | null;
  onConfigRetry: () => void;
  metadata: readonly ChannelConfigMetadata[];
  channels: readonly IntegrationDisplay[];
  onFocusConfigForm: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const config = findOAuth2Config(metadata, providerId);
  const connectedChannel = findOAuth2ConnectedChannel(channels, providerId);

  const handleConnect = () => {
    setError(null);
    if (!config) {
      setError(OAUTH2_CONNECT_SPECS[providerId].configMissingCopy);
      onFocusConfigForm();
      return;
    }
    setBusy(true);
    void (async () => {
      try {
        await startOAuth2Connect(providerId, config.id, (url) => window.location.assign(url));
      } catch (err) {
        setError(mapOAuth2AuthorizeError(providerId, err));
        setBusy(false);
      }
    })();
  };

  return (
    <OAuth2ConnectCardView
      providerId={providerId}
      configStatus={configStatus}
      configError={configError}
      onConfigRetry={onConfigRetry}
      redirectUri={config?.redirectUri ?? null}
      connectedChannel={connectedChannel}
      busy={busy}
      error={error}
      onConnect={handleConnect}
    />
  );
}
