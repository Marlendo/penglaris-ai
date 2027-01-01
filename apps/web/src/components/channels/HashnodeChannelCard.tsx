import {
  DirectApiKeyChannelCard,
  DirectApiKeyChannelCardView,
  type DirectApiKeyCardSpec,
  type DirectApiKeyChannelCardViewProps,
} from './DirectApiKeyChannelCard';
import type { IntegrationDisplay } from '../../api/integrations';
import type { QueryState } from '../../hooks/use-post-query';

/** Identifier persis dari `hashnode-publisher.ts` (G3 direct token). */
export const HASHNODE_PROVIDER_IDENTIFIER = 'hashnode';

export const HASHNODE_CAPABILITY_COPY =
  'Hashnode menerbitkan artikel teks; postingan memerlukan judul dan diterbitkan ke satu-satunya publikasi akun Anda; media belum tersedia.';
export const HASHNODE_TOKEN_COPY =
  'Token akses disimpan terenkripsi dan hanya dipakai server.';
export const HASHNODE_NOT_CONNECTED_COPY =
  'Belum ada integrasi Hashnode. Tambahkan channel dengan token akses Hashnode pada formulir Tambah channel yang sudah tersedia.';

export const HASHNODE_DIRECT_SPEC: DirectApiKeyCardSpec = {
  identifier: HASHNODE_PROVIDER_IDENTIFIER,
  displayName: 'Hashnode',
  headingId: 'hubungkan-hashnode',
  capabilityCopy: HASHNODE_CAPABILITY_COPY,
  credentialCopy: HASHNODE_TOKEN_COPY,
  notConnectedCopy: HASHNODE_NOT_CONNECTED_COPY,
};

export type HashnodeChannelCardViewProps = Omit<DirectApiKeyChannelCardViewProps, 'spec'>;

/** Kartu Hashnode direct token: tanpa OAuth, tanpa form token baru. */
export function HashnodeChannelCardView(props: HashnodeChannelCardViewProps) {
  return <DirectApiKeyChannelCardView spec={HASHNODE_DIRECT_SPEC} {...props} />;
}

export function HashnodeChannelCard({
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
      spec={HASHNODE_DIRECT_SPEC}
      status={status}
      error={error}
      onRetry={onRetry}
      channels={channels}
      onFocusAddChannel={onFocusAddChannel}
    />
  );
}
