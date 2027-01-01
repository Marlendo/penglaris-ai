import { Badge } from '../ui/button';
import { Button } from '../ui/form/button';
import { PageSkeleton } from '../States';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import {
  findIntegrationByProvider,
  type IntegrationDisplay,
} from '../../api/integrations';
import type { QueryState } from '../../hooks/use-post-query';

/** Spesifikasi kartu penyedia direct API-key (tanpa OAuth, tanpa form kredensial baru). */
export interface DirectApiKeyCardSpec {
  readonly identifier: string;
  readonly displayName: string;
  readonly headingId: string;
  readonly capabilityCopy: string;
  readonly credentialCopy: string;
  readonly notConnectedCopy: string;
}

export interface DirectApiKeyChannelCardViewProps {
  spec: DirectApiKeyCardSpec;
  status: QueryState;
  error: string | null;
  onRetry: () => void;
  /** Status terhubung murni dari metadata integrations 4c. */
  connectedChannel: IntegrationDisplay | null;
  onFocusAddChannel: () => void;
}

/** Kartu API-key statis: tanpa tombol Hubungkan/OAuth dan tanpa form token baru. */
export function DirectApiKeyChannelCardView({
  spec, status, error, onRetry, connectedChannel, onFocusAddChannel,
}: DirectApiKeyChannelCardViewProps) {
  return (
    <section
      aria-labelledby={spec.headingId}
      className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 id={spec.headingId} className="text-base font-bold text-ink">
            {spec.displayName}
          </h3>
          <p className="text-xs leading-5 text-ink-muted">{spec.capabilityCopy}</p>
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
        <p className="text-sm text-ink-muted">
          {connectedChannel.label} · {connectedChannel.tokenText}
        </p>
      )}

      {(status === 'empty' || (status === 'ready' && !connectedChannel)) && (
        <div className="space-y-3">
          <p className="text-xs leading-5 text-ink-muted">{spec.notConnectedCopy}</p>
          <Button secondary onClick={onFocusAddChannel}>Tambah channel</Button>
        </div>
      )}

      <p className="text-xs leading-5 text-ink-muted">{spec.credentialCopy}</p>
    </section>
  );
}

export function DirectApiKeyChannelCard({
  spec, status, error, onRetry, channels, onFocusAddChannel,
}: {
  spec: DirectApiKeyCardSpec;
  status: QueryState;
  error: string | null;
  onRetry: () => void;
  channels: readonly IntegrationDisplay[];
  onFocusAddChannel: () => void;
}) {
  const connectedChannel = findIntegrationByProvider(channels, spec.identifier);
  return (
    <DirectApiKeyChannelCardView
      spec={spec}
      status={status}
      error={error}
      onRetry={onRetry}
      connectedChannel={connectedChannel}
      onFocusAddChannel={onFocusAddChannel}
    />
  );
}
