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
import { isG2MastodonIdentifier } from '../lib/g2-mastodon';
import { G2MastodonConnectService } from '../services/g2-mastodon-connect-service';

const authorizeSchema = z.object({
  instance: z.string().min(1).max(270),
}).strict();
const callbackSchema = z.object({
  code: z.string().min(1).max(4096),
  state: z.string().min(1).max(128),
}).strict();

/**
 * G2a Mastodon-API connect (G2-A4/A6): POST authorize memicu registrasi app
 * keluar, sehingga wajib gate penuh sesi → RBAC `channels:create` → billing
 * → CSRF global (app.ts:86). Body strict; identifier dari path.
 */
export function createG2MastodonConnectRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service: G2MastodonConnectService;
}) {
  const route = new Hono<AppEnv>();
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const create = requirePermission(deps.db, 'channels', 'create');
  const pay = billingGuard(deps.db);

  route.post('/integrations/social/:identifier/authorize', requireAuth, bindContextOrg, create, pay, async (c) => {
    const identifier = c.req.param('identifier');
    if (!isG2MastodonIdentifier(identifier)) throw new AppError(400, 'VALIDATION_ERROR', 'Payload authorize tidak valid.');
    const parsed = authorizeSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Payload authorize tidak valid.');
    return success(c, await deps.service.authorize(
      c.get('orgId')!, c.get('user')!.id, identifier, parsed.data.instance,
    ));
  });

  route.post('/integrations/social/:identifier/callback', requireAuth, bindContextOrg, create, pay, async (c) => {
    const identifier = c.req.param('identifier');
    if (!isG2MastodonIdentifier(identifier)) throw new AppError(400, 'VALIDATION_ERROR', 'Payload callback tidak valid.');
    const parsed = callbackSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Payload callback tidak valid.');
    const result = await deps.service.callback(
      c.get('orgId')!, c.get('user')!.id, identifier, parsed.data.code, parsed.data.state,
    );
    return success(c, { integration: result.integration }, { status: result.created ? 201 : 200 });
  });

  return route;
}
