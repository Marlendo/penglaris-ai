import { Hono } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { billingGuard } from '../middleware/billing';
import { requirePermission } from '../middleware/rbac';
import { AutopostService } from '../services/autopost-service';

const integrationRef = z.object({ id: z.string().min(1).max(128) }).strict();
const rssUrl = z.string().min(1).max(2048);

const createSchema = z
  .object({
    title: z.string().min(1).max(200),
    content: z.string().max(20_000).optional(),
    lastUrl: z.string().max(2048).optional(),
    onSlot: z.boolean(),
    syncLast: z.boolean(),
    url: rssUrl,
    active: z.boolean(),
    addPicture: z.boolean(),
    generateContent: z.boolean(),
    integrations: z.array(integrationRef).max(45),
  })
  .strict();

const patchSchema = createSchema.partial();

const activeSchema = z.object({ active: z.boolean() }).strict();

export function createAutopostRoute(deps: { db: LocalDbClient; jwtSecret?: string }) {
  const route = new Hono<AppEnv>();
  const service = new AutopostService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const pay = billingGuard(deps.db);
  const createPerm = requirePermission(deps.db, 'autopost', 'create');
  const updatePerm = requirePermission(deps.db, 'autopost', 'update');
  const deletePerm = requirePermission(deps.db, 'autopost', 'delete');

  // Path final: /autopost (mengikuti @Controller('/autopost') legacy).
  route.get('/autopost', requireAuth, bindContextOrg, (c) =>
    success(c, { autoPosts: service.list(c.get('orgId')!) }),
  );

  route.get('/autopost/:id', requireAuth, bindContextOrg, (c) =>
    success(c, { autoPost: service.get(c.get('orgId')!, c.req.param('id') ?? '') }),
  );

  route.post('/autopost', requireAuth, bindContextOrg, createPerm, pay, async (c) => {
    const body = await parseJson(c, createSchema);
    return success(c, { autoPost: service.create(c.get('orgId')!, body) }, { status: 201 });
  });

  route.put('/autopost/:id', requireAuth, bindContextOrg, updatePerm, pay, async (c) => {
    const body = await parseJson(c, createSchema);
    return success(c, { autoPost: service.patch(c.get('orgId')!, c.req.param('id') ?? '', body) });
  });

  route.patch('/autopost/:id', requireAuth, bindContextOrg, updatePerm, pay, async (c) => {
    const body = await parseJson(c, patchSchema);
    return success(c, { autoPost: service.patch(c.get('orgId')!, c.req.param('id') ?? '', body) });
  });

  route.delete('/autopost/:id', requireAuth, bindContextOrg, deletePerm, (c) =>
    success(c, service.softDelete(c.get('orgId')!, c.req.param('id') ?? '')),
  );

  // Hanya toggle DB — tidak mengirim event Inngest autopost/process|cancel (eksekusi ditunda).
  route.post('/autopost/:id/active', requireAuth, bindContextOrg, updatePerm, async (c) => {
    const body = await parseJson(c, activeSchema);
    return success(c, { autoPost: service.setActive(c.get('orgId')!, c.req.param('id') ?? '', body.active) });
  });

  return route;
}
