import {
  G2InstanceConnectCard,
  G2InstanceConnectCardView,
} from './G2InstanceConnectCard';
import type { IntegrationDisplay } from '../../api/integrations';
import {
  isG2MastodonIdentifier,
  type G2MastodonIdentifier,
} from '../../api/mastodon-connect';
import type { QueryState } from '../../hooks/use-post-query';

export type MastodonConnectCardViewProps = {
  identifier: G2MastodonIdentifier;
  instance: string;
  onIdentifierChange: (id: G2MastodonIdentifier) => void;
  onInstanceChange: (value: string) => void;
  connectedChannels: readonly IntegrationDisplay[];
  integrationsStatus: QueryState;
  integrationsError: string | null;
  onIntegrationsRetry: () => void;
  busy: boolean;
  error: string | null;
  onConnect: () => void;
};

/** Kompatibilitas penuh kartu Mastodon 14277528 di atas kartu G2 generik. */
export function MastodonConnectCardView(props: MastodonConnectCardViewProps) {
  return (
    <G2InstanceConnectCardView
      family="mastodon"
      {...props}
      onIdentifierChange={(id) => {
        if (isG2MastodonIdentifier(id)) props.onIdentifierChange(id);
      }}
    />
  );
}

export function MastodonConnectCard({
  integrationsStatus, integrationsError, onIntegrationsRetry, channels,
}: {
  integrationsStatus: QueryState;
  integrationsError: string | null;
  onIntegrationsRetry: () => void;
  channels: readonly IntegrationDisplay[];
}) {
  return (
    <G2InstanceConnectCard
      family="mastodon"
      integrationsStatus={integrationsStatus}
      integrationsError={integrationsError}
      onIntegrationsRetry={onIntegrationsRetry}
      channels={channels}
    />
  );
}
