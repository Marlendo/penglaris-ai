import { Hono } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import type { LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { OrgPortabilityReadService } from '../services/org-portability-read-service';

const jobIdSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);

/**
 * Read-only `/org-portability/jobs` (phase 4ac). Gate persis
 * `OrgPortabilityController` (`org-portability.controller.ts:19-48`):
 * `@RequirePermission('organization','manage')` + `_assertOwner` → 403,
 * tanpa `@CheckPolicies` (= tanpa billing gate), CSRF tidak relevan (GET only).
 *
 * Mutasi `POST /exports`, `POST /jobs/:id/download`,
 * `GET /download/:token`, serta `DELETE /users/me` sengaja TIDAK dipasang.
 */
export function createOrgPortabilityReadRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: OrgPortabilityReadService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new OrgPortabilityReadService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const managePerm = requirePermission(deps.db, 'organization', 'manage');

  route.get('/org-portability/jobs', requireAuth, bindContextOrg, managePerm, (c) =>
    success(c, service.listJobs(c.get('orgId')!, c.get('user')!.id)),
  );

  route.get('/org-portability/jobs/:id', requireAuth, bindContextOrg, managePerm, (c) => {
    const parsed = jobIdSchema.safeParse(c.req.param('id') ?? '');
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Identifier ekspor tidak valid.');
    return success(c, service.getJob(c.get('orgId')!, c.get('user')!.id, parsed.data));
  });

  return route;
}
