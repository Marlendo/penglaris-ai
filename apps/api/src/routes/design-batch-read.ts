import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { billingGuard } from '../middleware/billing';
import { requirePermission } from '../middleware/rbac';
import { DesignBatchReadService } from '../services/design-batch-read-service';

const pageSchema = z.string().regex(/^[1-9]\d{0,4}$/).optional().default('1')
  .transform(Number).pipe(z.number().int().min(1).max(10000));
const limitSchema = z.string().regex(/^[1-9]\d{0,2}$/).optional().default('20')
  .transform(Number).pipe(z.number().int().min(1).max(100));
const querySchema = z.object({ page: pageSchema, limit: limitSchema }).strict();
const idSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, any>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter tidak valid.');
  return result.data;
}

/**
 * Port READ `DesignController` batches (`design.controller.ts:154-175`):
 * `@CheckPolicies([Read, MEDIA])` → `billingGuard` 402 dan
 * `@RequirePermission('media','read')` → 403 (urutan 4m: pay/read).
 * Daftarkan SEBELUM `createDesignRoute` agar `/media/designs/batches` tidak
 * tertangkap `/media/designs/:id`. Tidak ada create/enqueue/render/export/retry.
 */
export function createDesignBatchReadRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: DesignBatchReadService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new DesignBatchReadService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const pay = billingGuard(deps.db);
  const read = requirePermission(deps.db, 'media', 'read');

  route.get('/media/designs/batches', requireAuth, bindContextOrg, pay, read, (c) => {
    const q = parse(querySchema, c.req.query());
    return success(c, service.listBatches(c.get('orgId')!, q.page, q.limit));
  });

  route.get('/media/designs/batches/:id', requireAuth, bindContextOrg, pay, read, (c) => {
    const id = parse(idSchema, c.req.param('id'));
    return success(c, service.getBatch(c.get('orgId')!, id));
  });

  return route;
}
