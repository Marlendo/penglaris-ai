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
import { FileService } from '../services/file-service';
import { STOCK_SOURCES, StockImportService } from '../services/stock-import-service';

const bodySchema = z.object({
  url: z.string().url().max(4096),
  source: z.enum(STOCK_SOURCES),
  name: z.string().min(1).max(200).optional(),
  folderId: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/).optional(),
}).strict();

/**
 * Import satu aset stok ke media library org (phase 4ai).
 * Gate mengikuti `media.controller.ts:592-597` (`@CheckPolicies(Create, MEDIA)`
 * → 402; `@RequirePermission('media','create')` → 403), urutan `perm, pay`
 * mengikuti `files.ts:148`. `POST /media/stock/download` (attribution ping)
 * sengaja tidak dipasang.
 */
export function createStockImportRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: StockImportService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new StockImportService(new FileService(deps.db));
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const create = requirePermission(deps.db, 'media', 'create');
  const pay = billingGuard(deps.db);

  route.post('/media/stock/import', requireAuth, bindContextOrg, create, pay, async (c) => {
    const parsed = bodySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Payload impor tidak valid.');
    return success(c, await service.importOne(c.get('orgId')!, parsed.data), { status: 201 });
  });

  return route;
}
