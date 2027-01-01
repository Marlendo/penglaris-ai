import type { CacheStore } from '@penglaris/domain';
import type { ProviderEgressDeps } from '../lib/oauth2-egress';
import { SLACK_OAUTH_SPEC } from '../lib/oauth2-providers';
import { ChannelCredentialsService } from './channel-credentials-service';
import { HostPinnedOAuth2Service } from './oauth2-connect-service';
import { IntegrationService } from './integration-service';

export interface SlackOAuthServiceDeps extends ProviderEgressDeps {
  credentials: ChannelCredentialsService;
  integrations: IntegrationService;
  cache: CacheStore;
}

/** Connect Slack satu-langkah (`isBetweenSteps=false`, legacy :22) di atas framework 4al. */
export class SlackOAuthService extends HostPinnedOAuth2Service {
  constructor(deps: SlackOAuthServiceDeps) {
    super({ spec: SLACK_OAUTH_SPEC, ...deps });
  }
}
