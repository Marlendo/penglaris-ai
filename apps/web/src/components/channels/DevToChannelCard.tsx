import { Badge } from '../ui/button';
import { Button } from '../ui/form/button';
import { PageSkeleton } from '../States';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import {
  findIntegrationByProvider,
  type IntegrationDisplay,
} from '../../api/integrations';
import type { QueryState } from '../../hooks/use-post-query';

/** Identifier persis dari `devto-publisher.ts` (G3 direct API-key). */
export const DEVTO_PROVIDER_IDENTIFIER = 'devto';

export const DEVTO_CAPABILITY_COPY =
  'Dev.to menerbitkan artikel teks; postingan memerlukan judul; media/tag belum tersedia.';
export const DEVTO_API_KEY_COPY =
  'API key disimpan terenkripsi dan hanya dipakai server.';
export const DEVTO_NOT_CONNECTED_COPY =
  'Belum ada integrasi Dev.to. Tambahkan channel dengan API key Dev.to pada formulir Tambah channel yang sudah tersedia.';

export interface DevToChannelCardViewProps {
  status: QueryState;
  error: string | null;
  onRetry: () => void;
  /** Status terhubung murni dari metadata integrations 4c. */
  connectedChannel: IntegrationDisplay | null;
  onFocusAddChannel: () => void;
}

/** Kartu Dev.to API-key statis: tanpa OAuth, tanpa form kredensial baru. */
export function DevToChannelCardView({
  status, error, onRetry, connectedChannel, onFocusAddChannel,
}: DevToChannelCardViewProps) {
  return (
    <section
      aria-labelledby="hubungkan-devto"
      className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 id="hubungkan-devto" className="text-base font-bold text-ink">Dev.to</h3>
          <p className="text-xs leading-5 text-ink-muted">{DEVTO_CAPABILITY_COPY}</p>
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
          <p className="text-xs leading-5 text-ink-muted">{DEVTO_NOT_CONNECTED_COPY}</p>
          <Button secondary onClick={onFocusAddChannel}>Tambah channel</Button>
        </div>
      )}

      <p className="text-xs leading-5 text-ink-muted">{DEVTO_API_KEY_COPY}</p>
    </section>
  );
}

export function DevToChannelCard({
  status, error, onRetry, channels, onFocusAddChannel,
}: {
  status: QueryState;
  error: string | null;
  onRetry: () => void;
  channels: readonly IntegrationDisplay[];
  onFocusAddChannel: () => void;
}) {
  const connectedChannel = findIntegrationByProvider(channels, DEVTO_PROVIDER_IDENTIFIER);
  return (
    <DevToChannelCardView
      status={status}
      error={error}
      onRetry={onRetry}
      connectedChannel={connectedChannel}
      onFocusAddChannel={onFocusAddChannel}
    />
  );
}
