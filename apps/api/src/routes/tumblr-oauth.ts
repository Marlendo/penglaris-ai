import type { LocalDbClient } from '@penglaris/db';
import { createOAuth2ConnectRoute } from './oauth2-connect';
import type { TumblrOAuthService } from '../services/tumblr-oauth-service';

/** Route Tumblr identik (path/gate/envelope) di atas route generik 4al. */
export function createTumblrOAuthRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service: TumblrOAuthService;
}) {
  return createOAuth2ConnectRoute(deps);
}
