import type { CacheStore } from '@penglaris/domain';
import type { ProviderEgressDeps } from '../lib/oauth2-egress';
import { REDDIT_OAUTH_SPEC } from '../lib/oauth2-providers';
import { ChannelCredentialsService } from './channel-credentials-service';
import { HostPinnedOAuth2Service } from './oauth2-connect-service';
import { IntegrationService } from './integration-service';

export interface RedditOAuthServiceDeps extends ProviderEgressDeps {
  credentials: ChannelCredentialsService;
  integrations: IntegrationService;
  cache: CacheStore;
}

/** Connect Reddit (self-post G1a, 4an) di atas framework OAuth2 host-tetap. */
export class RedditOAuthService extends HostPinnedOAuth2Service {
  constructor(deps: RedditOAuthServiceDeps) {
    super({ spec: REDDIT_OAUTH_SPEC, ...deps });
  }
}
