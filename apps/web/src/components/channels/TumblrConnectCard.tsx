import { useState } from 'react';
import { Badge } from '../ui/button';
import { Button } from '../ui/form/button';
import { PageSkeleton } from '../States';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import {
  findTumblrOAuthConfig,
  type ChannelConfigMetadata,
} from '../../api/channel-configs';
import type { IntegrationDisplay } from '../../api/integrations';
import {
  TUMBLR_CONFIG_MISSING_COPY,
  mapTumblrAuthorizeError,
  startTumblrConnect,
} from '../../api/tumblr-oauth';
import type { QueryState } from '../../hooks/use-post-query';

export interface TumblrConnectCardViewProps {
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

/** Kartu Tumblr read-only atas kredensial BYO; tanpa form clientId/secret baru. */
export function TumblrConnectCardView({
  configStatus, configError, onConfigRetry, redirectUri,
  connectedChannel, busy, error, onConnect,
}: TumblrConnectCardViewProps) {
  return (
    <section
      aria-labelledby="hubungkan-tumblr"
      className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 id="hubungkan-tumblr" className="text-base font-bold text-ink">Tumblr</h3>
          <p className="text-xs leading-5 text-ink-muted">
            Penghubungan memakai konfigurasi channel Tumblr milik organisasi.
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

      {error && <SettingsErrorBox message={error} />}

      {!connectedChannel && configStatus !== 'loading' && configStatus !== 'error' && (
        <Button
          loading={busy}
          disabled={busy}
          onClick={onConnect}
        >
          {busy ? 'Membuka Tumblr…' : 'Hubungkan'}
        </Button>
      )}
    </section>
  );
}

export function TumblrConnectCard({
  configStatus, configError, onConfigRetry, metadata, channels, onFocusConfigForm,
}: {
  configStatus: QueryState;
  configError: string | null;
  onConfigRetry: () => void;
  metadata: readonly ChannelConfigMetadata[];
  channels: readonly IntegrationDisplay[];
  onFocusConfigForm: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const config = findTumblrOAuthConfig(metadata);
  const connectedChannel = channels.find((c) => c.providerIdentifier === 'tumblr') ?? null;

  const handleConnect = () => {
    setError(null);
    if (!config) {
      setError(TUMBLR_CONFIG_MISSING_COPY);
      onFocusConfigForm();
      return;
    }
    setBusy(true);
    void (async () => {
      try {
        await startTumblrConnect(config.id, (url) => window.location.assign(url));
      } catch (err) {
        setError(mapTumblrAuthorizeError(err));
        setBusy(false);
      }
    })();
  };

  return (
    <TumblrConnectCardView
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
