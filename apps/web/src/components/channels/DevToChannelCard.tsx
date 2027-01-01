import {
  DirectApiKeyChannelCard,
  DirectApiKeyChannelCardView,
  type DirectApiKeyCardSpec,
  type DirectApiKeyChannelCardViewProps,
} from './DirectApiKeyChannelCard';
import type { IntegrationDisplay } from '../../api/integrations';
import type { QueryState } from '../../hooks/use-post-query';

/** Identifier persis dari `devto-publisher.ts` (G3 direct API-key). */
export const DEVTO_PROVIDER_IDENTIFIER = 'devto';

export const DEVTO_CAPABILITY_COPY =
  'Dev.to menerbitkan artikel teks; postingan memerlukan judul; media/tag belum tersedia.';
export const DEVTO_API_KEY_COPY =
  'API key disimpan terenkripsi dan hanya dipakai server.';
export const DEVTO_NOT_CONNECTED_COPY =
  'Belum ada integrasi Dev.to. Tambahkan channel dengan API key Dev.to pada formulir Tambah channel yang sudah tersedia.';

export const DEVTO_DIRECT_SPEC: DirectApiKeyCardSpec = {
  identifier: DEVTO_PROVIDER_IDENTIFIER,
  displayName: 'Dev.to',
  headingId: 'hubungkan-devto',
  capabilityCopy: DEVTO_CAPABILITY_COPY,
  credentialCopy: DEVTO_API_KEY_COPY,
  notConnectedCopy: DEVTO_NOT_CONNECTED_COPY,
};

export type DevToChannelCardViewProps = Omit<DirectApiKeyChannelCardViewProps, 'spec'>;

/** Kompatibilitas penuh kartu Dev.to 833ae5c4 di atas kartu direct generik. */
export function DevToChannelCardView(props: DevToChannelCardViewProps) {
  return <DirectApiKeyChannelCardView spec={DEVTO_DIRECT_SPEC} {...props} />;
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
  return (
    <DirectApiKeyChannelCard
      spec={DEVTO_DIRECT_SPEC}
      status={status}
      error={error}
      onRetry={onRetry}
      channels={channels}
      onFocusAddChannel={onFocusAddChannel}
    />
  );
}
