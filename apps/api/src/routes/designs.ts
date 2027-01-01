import { Hono } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import type { AppContext, AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { billingGuard } from '../middleware/billing';
import { requirePermission } from '../middleware/rbac';
import { MAX_DOC_BYTES, DesignService } from '../services/design-service';

const docSchema = z
  .record(z.unknown())
  .refine((doc) => Buffer.byteLength(JSON.stringify(doc), 'utf8') <= MAX_DOC_BYTES, {
    message: 'Dokumen desain terlalu besar (maks 1 MiB).',
  });
const previewDataUrl = z.string().max(262_144);
const dimension = z.number().int().min(1).max(20_000);

const createSchema = z
  .object({
    name: z.string().min(1).max(200),
    doc: docSchema,
    width: dimension.optional(),
    height: dimension.optional(),
    previewDataUrl: previewDataUrl.optional(),
    previewFileId: z.string().min(1).max(128).optional(),
    campaignId: z.string().min(1).max(128).optional(),
    batchId: z.string().min(1).max(128).optional(),
  })
  .strict();

const patchSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    doc: docSchema.optional(),
    width: dimension.optional(),
    height: dimension.optional(),
    previewDataUrl: previewDataUrl.nullable().optional(),
    previewFileId: z.string().min(1).max(128).nullable().optional(),
    campaignId: z.string().min(1).max(128).nullable().optional(),
  })
  .strict();

const listQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    query: z.string().max(200).optional(),
    sort: z.enum(['updated', 'newest', 'recent', 'name']).optional(),
    group: z.enum(['root']).optional(),
    campaignId: z.string().min(1).max(128).optional(),
    batchId: z.string().min(1).max(128).optional(),
  })
  .strict();

const createVersionSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    previewDataUrl: previewDataUrl.optional(),
  })
  .strict();

export function createDesignRoute(deps: { db: LocalDbClient; jwtSecret?: string }) {
  const route = new Hono<AppEnv>();
  const service = new DesignService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const pay = billingGuard(deps.db);
  const read = requirePermission(deps.db, 'media', 'read');
  const create = requirePermission(deps.db, 'media', 'create');
  const update = requirePermission(deps.db, 'media', 'update');
  const remove = requirePermission(deps.db, 'media', 'delete');

  // Path final: /media/designs (mengikuti @Controller('/media/designs') legacy).
  route.get('/media/designs', requireAuth, bindContextOrg, read, pay, (c) => {
    const parsed = listQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Filter daftar desain tidak valid.');
    }
    return success(c, service.list(c.get('orgId')!, parsed.data));
  });

  route.post('/media/designs', requireAuth, bindContextOrg, create, pay, async (c) => {
    const body = await parseJson(c, createSchema);
    return success(c, { design: service.create(c.get('orgId')!, c.get('user')!.id, body) }, { status: 201 });
  });

  route.get('/media/designs/:id/versions', requireAuth, bindContextOrg, read, pay, (c) =>
    success(c, { versions: service.listVersions(c.get('orgId')!, c.req.param('id') ?? '') }),
  );

  route.post('/media/designs/:id/versions', requireAuth, bindContextOrg, update, pay, async (c) => {
    const body = await parseJson(c, createVersionSchema);
    return success(
      c,
      { version: service.createVersion(c.get('orgId')!, c.get('user')!.id, c.req.param('id') ?? '', body) },
      { status: 201 },
    );
  });

  route.get('/media/designs/:id/versions/:vid', requireAuth, bindContextOrg, read, pay, (c) =>
    success(c, {
      version: service.getVersion(c.get('orgId')!, c.req.param('id') ?? '', c.req.param('vid') ?? ''),
    }),
  );

  route.get('/media/designs/:id', requireAuth, bindContextOrg, read, pay, (c) =>
    success(c, { design: service.get(c.get('orgId')!, c.req.param('id') ?? '') }),
  );

  const patchHandler = async (c: AppContext) => {
    const body = await parseJson(c, patchSchema);
    return success(c, { design: service.patch(c.get('orgId')!, c.req.param('id') ?? '', body) });
  };
  // Legacy memakai PUT; PATCH disediakan sesuai permintaan editor FE.
  route.put('/media/designs/:id', requireAuth, bindContextOrg, update, pay, patchHandler);
  route.patch('/media/designs/:id', requireAuth, bindContextOrg, update, pay, patchHandler);

  route.delete('/media/designs/:id', requireAuth, bindContextOrg, remove, pay, (c) =>
    success(c, service.softDelete(c.get('orgId')!, c.req.param('id') ?? '')),
  );

  return route;
}
