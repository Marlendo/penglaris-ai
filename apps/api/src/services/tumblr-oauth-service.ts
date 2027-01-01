import type { CacheStore } from '@penglaris/domain';
import type { ProviderEgressDeps } from '../lib/oauth2-egress';
import { TUMBLR_OAUTH_SPEC } from '../lib/oauth2-providers';
import { ChannelCredentialsService } from './channel-credentials-service';
import { HostPinnedOAuth2Service } from './oauth2-connect-service';
import { IntegrationService } from './integration-service';

export interface TumblrOAuthServiceDeps extends ProviderEgressDeps {
  credentials: ChannelCredentialsService;
  integrations: IntegrationService;
  /** Satu instance bersama dari wiring aplikasi (P1-1c). */
  cache: CacheStore;
}

/** Pilot Tumblr di atas framework OAuth2 host-tetap 4al (perilaku identik). */
export class TumblrOAuthService extends HostPinnedOAuth2Service {
  constructor(deps: TumblrOAuthServiceDeps) {
    super({ spec: TUMBLR_OAUTH_SPEC, ...deps });
  }
}
