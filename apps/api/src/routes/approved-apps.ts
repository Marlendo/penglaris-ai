import { Hono } from 'hono';
import { z } from 'zod';
import type { LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { authGuard } from '../middleware/auth-guard';
import { ApprovedAppsService } from '../services/approved-apps-service';

const idSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const idOf = (c: { req: { param: (k: string) => string | undefined } }) => {
  const parsed = idSchema.safeParse(c.req.param('id') ?? '');
  if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Identifier tidak valid.');
  return parsed.data;
};

/**
 * Path & gate persis `ApprovedAppsController` (`approved-apps.controller.ts:13-46`):
 * `/user/approved-apps`, user-scoped dari `@GetUserFromRequest()` — TANPA org
 * context, `@RequirePermission`, maupun `@CheckPolicies`. Mutasi cookie-auth
 * dilindungi CSRF global. Tidak ada OAuth client creation / token exchange.
 */
export function createApprovedAppsRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: ApprovedAppsService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new ApprovedAppsService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });

  // '/federation' dideklarasikan lebih dulu agar tidak tertangkap '/:id'.
  route.get('/user/approved-apps', requireAuth, (c) =>
    success(c, service.listApps(c.get('user')!.id)),
  );

  route.get('/user/approved-apps/federation', requireAuth, (c) =>
    success(c, service.listFederation(c.get('user')!.id)),
  );

  route.delete('/user/approved-apps/federation/:id', requireAuth, (c) =>
    success(c, service.revokeFederation(c.get('user')!.id, idOf(c))),
  );

  route.delete('/user/approved-apps/:id', requireAuth, (c) =>
    success(c, service.revokeApp(c.get('user')!.id, idOf(c))),
  );

  return route;
}
