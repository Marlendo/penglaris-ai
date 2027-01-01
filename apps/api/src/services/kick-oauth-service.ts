import type { CacheStore } from '@penglaris/domain';
import type { ProviderEgressDeps } from '../lib/oauth2-egress';
import { KICK_OAUTH_SPEC } from '../lib/oauth2-providers';
import { ChannelCredentialsService } from './channel-credentials-service';
import { HostPinnedOAuth2Service } from './oauth2-connect-service';
import { IntegrationService } from './integration-service';

export interface KickOAuthServiceDeps extends ProviderEgressDeps {
  credentials: ChannelCredentialsService;
  integrations: IntegrationService;
  cache: CacheStore;
}

/** Connect Kick (channel bukti G1a) di atas framework OAuth2 host-tetap 4al. */
export class KickOAuthService extends HostPinnedOAuth2Service {
  constructor(deps: KickOAuthServiceDeps) {
    super({ spec: KICK_OAUTH_SPEC, ...deps });
  }
}
