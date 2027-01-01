import {
  OAuth2ConnectCard,
  OAuth2ConnectCardView,
  type OAuth2ConnectCardViewProps,
} from './OAuth2ConnectCard';
import type { ChannelConfigMetadata } from '../../api/channel-configs';
import type { IntegrationDisplay } from '../../api/integrations';
import type { QueryState } from '../../hooks/use-post-query';

export type TumblrConnectCardViewProps = Omit<OAuth2ConnectCardViewProps, 'providerId'>;

/** Kompatibilitas penuh Tumblr 098b136f di atas kartu generik 4al. */
export function TumblrConnectCardView(props: TumblrConnectCardViewProps) {
  return <OAuth2ConnectCardView {...props} providerId="tumblr" />;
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
  return (
    <OAuth2ConnectCard
      providerId="tumblr"
      configStatus={configStatus}
      configError={configError}
      onConfigRetry={onConfigRetry}
      metadata={metadata}
      channels={channels}
      onFocusConfigForm={onFocusConfigForm}
    />
  );
}
