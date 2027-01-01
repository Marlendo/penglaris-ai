import { Hono } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { billingGuard } from '../middleware/billing';
import { requirePermission } from '../middleware/rbac';
import { SUPPORTED_WEBHOOK_EVENTS, WebhookService } from '../services/webhook-service';
import { WebhookDispatchService } from '../services/webhook-dispatch-service';

const integrationRef = z.object({ id: z.string().min(1).max(128) }).strict();
const eventSchema = z.enum(SUPPORTED_WEBHOOK_EVENTS);
const baseSchema = z
  .object({
    name: z.string().min(1).max(200),
    url: z.string().min(1).max(2048),
    events: z.array(eventSchema).min(1).max(SUPPORTED_WEBHOOK_EVENTS.length),
    integrations: z.array(integrationRef).max(45).optional(),
  })
  .strict();
const legacyPutSchema = baseSchema.extend({ id: z.string().min(1).max(128) }).strict();
const patchSchema = baseSchema.partial().strict();

export function createWebhookRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  webhookDispatcher?: WebhookDispatchService;
}) {
  const route = new Hono<AppEnv>();
  const service = new WebhookService(deps.db);
  const dispatcher = deps.webhookDispatcher ?? new WebhookDispatchService(deps.db, deps.jwtSecret);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const pay = billingGuard(deps.db);
  const createPerm = requirePermission(deps.db, 'webhooks', 'create');
  const updatePerm = requirePermission(deps.db, 'webhooks', 'update');
  const deletePerm = requirePermission(deps.db, 'webhooks', 'delete');

  // Path final: /webhooks (mengikuti @Controller('/webhooks') legacy).
  route.get('/webhooks', requireAuth, bindContextOrg, (c) =>
    success(c, { webhooks: service.list(c.get('orgId')!) }),
  );

  route.get('/webhooks/:id', requireAuth, bindContextOrg, (c) =>
    success(c, { webhook: service.get(c.get('orgId')!, c.req.param('id') ?? '') }),
  );

  route.post('/webhooks', requireAuth, bindContextOrg, createPerm, pay, async (c) => {
    const body = await parseJson(c, baseSchema);
    return success(c, { webhook: service.create(c.get('orgId')!, body) }, { status: 201 });
  });

  // PUT /webhooks dengan `id` di body mengikuti controller lama (tanpa billing gate).
  route.put('/webhooks', requireAuth, bindContextOrg, updatePerm, async (c) => {
    const body = await parseJson(c, legacyPutSchema);
    return success(c, { webhook: service.update(c.get('orgId')!, body.id, body) });
  });

  route.put('/webhooks/:id', requireAuth, bindContextOrg, updatePerm, async (c) => {
    const body = await parseJson(c, baseSchema);
    return success(c, { webhook: service.update(c.get('orgId')!, c.req.param('id') ?? '', body) });
  });

  route.patch('/webhooks/:id', requireAuth, bindContextOrg, updatePerm, async (c) => {
    const body = await parseJson(c, patchSchema);
    return success(c, { webhook: service.update(c.get('orgId')!, c.req.param('id') ?? '', body) });
  });

  route.delete('/webhooks/:id', requireAuth, bindContextOrg, deletePerm, (c) =>
    success(c, service.softDelete(c.get('orgId')!, c.req.param('id') ?? '')),
  );

  // Legacy controller :53-68 — @CheckPolicies(Create, WEBHOOKS)=402 + webhooks:create=403,
  // CSRF cookie otomatis dari app.use('*', csrfGuard).
  route.post('/webhooks/test-ping/:id', requireAuth, bindContextOrg, createPerm, pay, async (c) => {
    const result = await dispatcher.testPing(c.get('orgId')!, c.req.param('id') ?? '');
    if (!result) throw new AppError(404, 'NOT_FOUND', 'Webhook tidak ditemukan.');
    // Ringkas manusiawi: tanpa body respons tujuan, tanpa URL/secret.
    return success(c, result);
  });

  // POST /webhooks/send sengaja ditunda: legacy menerima URL arbitrer dari query
  // (open relay, tanpa scope webhook org) — butuh keputusan produk terpisah.

  return route;
}
