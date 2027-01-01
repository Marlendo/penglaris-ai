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
import { TwoStepOAuth2Service } from '../services/two-step-connect-service';

const authorizeQuerySchema = z.object({
  configId: z.string().min(1).max(128).optional(),
}).strict();
const callbackSchema = z.object({
  code: z.string().min(1).max(4096),
  state: z.string().min(1).max(128),
}).strict();
const selectSchema = (assetIdPattern: RegExp) => z.object({
  state: z.string().regex(/^[a-f0-9]{32}$/),
  pageId: z.string().regex(assetIdPattern),
}).strict();

/**
 * Route OAuth2 dua-langkah cache-only (T1/T4): tiga endpoint dengan rantai
 * gate identik pilot 4al (sesi → org keanggotaan → channels:create 403 →
 * billing 402 → CSRF global untuk POST cookie-auth) + Zod strict.
 */
export function createTwoStepConnectRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service: TwoStepOAuth2Service;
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
  const selectBody = selectSchema(deps.service.spec.assetIdPattern);

  route.get(`${base}/authorize`, requireAuth, bindContextOrg, create, pay, async (c) => {
    const parsed = authorizeQuerySchema.safeParse(c.req.query());
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter authorize tidak valid.');
    return success(c, await deps.service.authorize(
      c.get('orgId')!, c.get('user')!.id, parsed.data.configId,
    ));
  });

  route.post(`${base}/callback`, requireAuth, bindContextOrg, create, pay, async (c) => {
    const parsed = callbackSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Payload callback tidak valid.');
    return success(c, await deps.service.callback(
      c.get('orgId')!, c.get('user')!.id, parsed.data.code, parsed.data.state,
    ));
  });

  route.post(`${base}/select`, requireAuth, bindContextOrg, create, pay, async (c) => {
    const parsed = selectBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Payload pilihan channel tidak valid.');
    const result = await deps.service.select(
      c.get('orgId')!, c.get('user')!.id, parsed.data.state, parsed.data.pageId,
    );
    return success(c, { integration: result.integration }, { status: result.created ? 201 : 200 });
  });

  return route;
}
