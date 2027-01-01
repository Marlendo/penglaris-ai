import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { billingGuard } from '../middleware/billing';
import { HostPinnedOAuth2Service } from '../services/oauth2-connect-service';

const authorizeQuerySchema = z.object({
  configId: z.string().min(1).max(128).optional(),
}).strict();
const callbackSchema = z.object({
  code: z.string().min(1).max(4096),
  state: z.string().min(1).max(128),
}).strict();

/**
 * Route OAuth2 generik host-tetap (4al, pola pilot SA §3.2; P1-1/P1-2/P1-3/P1-6):
 * gate penuh di KEDUA endpoint — sesi → RBAC `channels:create` → billing,
 * plus CSRF global untuk mutasi cookie-auth. Callback FE-mediated (POST),
 * tanpa endpoint publish manual. Path diambil dari `service.spec.callbackPath`.
 */
export function createOAuth2ConnectRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service: HostPinnedOAuth2Service;
}) {
  const route = new Hono<AppEnv>();
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const create = requirePermission(deps.db, 'channels', 'create');
  const pay = billingGuard(deps.db);
  const base = deps.service.spec.callbackPath;

  route.get(`${base}/authorize`, requireAuth, bindContextOrg, create, pay, async (c) => {
    const parsed = authorizeQuerySchema.safeParse(c.req.query());
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter authorize tidak valid.');
    return success(c, await deps.service.authorize(c.get('orgId')!, c.get('user')!.id, parsed.data.configId));
  });

  route.post(`${base}/callback`, requireAuth, bindContextOrg, create, pay, async (c) => {
    const parsed = callbackSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Payload callback tidak valid.');
    const result = await deps.service.callback(
      c.get('orgId')!, c.get('user')!.id, parsed.data.code, parsed.data.state,
    );
    return success(c, { integration: result.integration }, { status: result.created ? 201 : 200 });
  });

  return route;
}
