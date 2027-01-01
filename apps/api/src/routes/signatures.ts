import { Hono } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import type { LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { SignaturesService } from '../services/signatures-service';

const idField = z.string().min(1).max(128);
const signatureSchema = z
  .object({
    name: z.string().max(200).nullable().optional(),
    content: z.string().min(1).max(200_000),
    autoAdd: z.boolean(),
    channels: z.array(idField).max(100).optional(),
    pictureId: idField.nullable().optional(),
  })
  .strict();

/**
 * Path & gate persis `SignatureController` (`signature.controller.ts:21-75`):
 * `/signatures`, autentikasi + org context saja — TANPA `@RequirePermission`
 * maupun `@CheckPolicies` (= tanpa RBAC / tanpa billing gate). Pemilik = org
 * (`organizationId` notNull pada `signatures`; tidak ada kolom `userId`).
 * Mutasi cookie-auth dilindungi CSRF global.
 */
export function createSignaturesRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: SignaturesService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new SignaturesService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });

  // '/default' & '/auto' dideklarasikan lebih dulu agar tidak tertangkap '/:id'.
  route.get('/signatures', requireAuth, bindContextOrg, (c) =>
    success(c, service.list(c.get('orgId')!)),
  );

  route.get('/signatures/default', requireAuth, bindContextOrg, (c) =>
    success(c, service.getDefault(c.get('orgId')!)),
  );

  route.get('/signatures/auto', requireAuth, bindContextOrg, (c) =>
    success(c, service.listAuto(c.get('orgId')!)),
  );

  route.post('/signatures', requireAuth, bindContextOrg, async (c) => {
    const body = await parseJson(c, signatureSchema);
    return success(c, service.save(c.get('orgId')!, body), { status: 201 });
  });

  route.put('/signatures/:id', requireAuth, bindContextOrg, async (c) => {
    const body = await parseJson(c, signatureSchema);
    return success(c, service.save(c.get('orgId')!, body, c.req.param('id') ?? ''));
  });

  route.post('/signatures/:id/track-usage', requireAuth, bindContextOrg, (c) => {
    if (!service.trackUsage(c.get('orgId')!, c.req.param('id') ?? '')) {
      throw new AppError(404, 'NOT_FOUND', 'Signature tidak ditemukan.');
    }
    return success(c, { success: true });
  });

  route.delete('/signatures/:id', requireAuth, bindContextOrg, (c) =>
    success(c, service.delete(c.get('orgId')!, c.req.param('id') ?? '')),
  );

  return route;
}
