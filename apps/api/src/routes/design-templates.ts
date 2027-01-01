import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import type { LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { billingGuard } from '../middleware/billing';
import { requirePermission } from '../middleware/rbac';
import { DesignTemplateService } from '../services/design-template-service';

const docSchema = z
  .record(z.string(), z.unknown())
  .refine((doc) => Buffer.byteLength(JSON.stringify(doc), 'utf8') <= 1024 * 1024, {
    message: 'Dokumen template terlalu besar (maks 1 MiB).',
  });
const idField = z.string().min(1).max(128);

const createTemplateSchema = z
  .object({
    name: z.string().min(1).max(200),
    category: z.string().min(1).max(100),
    doc: docSchema,
    thumbnailFileId: idField.optional(),
    folderId: idField.optional(),
    brandProfileId: idField.optional(),
  })
  .strict();
const updateTemplateSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    category: z.string().min(1).max(100).optional(),
    doc: docSchema.optional(),
    thumbnailFileId: idField.nullable().optional(),
    brandProfileId: idField.nullable().optional(),
  })
  .strict();
const moveSchema = z.object({ folderId: idField.nullable().optional() }).strict();
const createFolderSchema = z.object({ name: z.string().min(1).max(100), parentId: idField.optional() }).strict();
const updateFolderSchema = z.object({ name: z.string().min(1).max(100) }).strict();
const listQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    scope: z.enum(['org']).optional(),
    query: z.string().max(200).optional(),
    sort: z.enum(['name', 'newest', 'recent']).optional(),
    folderId: z.union([idField, z.literal('none')]).optional(),
    category: z.string().max(100).optional(),
    brandId: idField.optional(),
  })
  .strict();

/**
 * Path & gate persis `DesignTemplateController` (`design.controller.ts:674-864`):
 * `/media/design-templates*` + RBAC `media:read/create/update/delete` +
 * `@CheckPolicies([..., Sections.MEDIA])` → `billingGuard` 402 (konsisten 4m).
 * Catatan: `apps/backend/src/services/auth/permissions/permissions.service.ts:239-244`
 * mengecualikan MEDIA dari paywall,
 * namun 4m memetakan policy yang sama ke `billingGuard`; 4w mengikuti 4m.
 * Export/animated preview & render ditunda (butuh job pipeline / renderer).
 */
export function createDesignTemplateRoute(deps: { db: LocalDbClient; jwtSecret?: string }) {
  const route = new Hono<AppEnv>();
  const service = new DesignTemplateService(deps.db);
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

  // Folder dideklarasikan lebih dulu agar '/folders' tidak tertangkap '/:id'.
  route.get('/media/design-templates/folders', requireAuth, bindContextOrg, pay, read, (c) =>
    success(c, { folders: service.folderTree(c.get('orgId')!) }),
  );

  route.post('/media/design-templates/folders', requireAuth, bindContextOrg, pay, create, async (c) => {
    const body = await parseJson(c, createFolderSchema);
    return success(c, { folder: service.createFolder(c.get('orgId')!, body) }, { status: 201 });
  });

  route.put('/media/design-templates/folders/:id', requireAuth, bindContextOrg, pay, update, async (c) => {
    const body = await parseJson(c, updateFolderSchema);
    const folder = service.updateFolder(c.get('orgId')!, c.req.param('id') ?? '', body);
    if (!folder) throw new AppError(404, 'NOT_FOUND', 'Folder template tidak ditemukan.');
    return success(c, { folder });
  });

  route.delete('/media/design-templates/folders/:id', requireAuth, bindContextOrg, pay, remove, (c) => {
    const force = new URL(c.req.url).searchParams.get('force') === 'true';
    const outcome = service.deleteFolder(c.get('orgId')!, c.req.param('id') ?? '', force);
    if (outcome === 'not_found') throw new AppError(404, 'NOT_FOUND', 'Folder template tidak ditemukan.');
    if (outcome === 'not_empty') {
      // Pesan persis legacy (FE `isFolderNotEmptyError` di template-folders.ts:50
      // meregex /folder is not empty/i untuk menawarkan opsi force).
      throw new AppError(400, 'VALIDATION_ERROR', 'Folder is not empty');
    }
    return success(c, { success: true });
  });

  route.put('/media/design-templates/:id/move', requireAuth, bindContextOrg, pay, update, async (c) => {
    const body = await parseJson(c, moveSchema);
    const template = service.move(c.get('orgId')!, c.req.param('id') ?? '', body.folderId ?? null);
    if (!template) throw new AppError(404, 'NOT_FOUND', 'Template tidak ditemukan.');
    return success(c, { template });
  });

  route.get('/media/design-templates', requireAuth, bindContextOrg, pay, read, (c) => {
    const parsed = listQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter permintaan tidak valid.');
    const q = parsed.data;
    return success(c, service.list(c.get('orgId')!, {
      ...q,
      folderId: q.folderId === 'none' ? null : q.folderId,
    }));
  });

  route.get('/media/design-templates/:id', requireAuth, bindContextOrg, pay, read, (c) => {
    const template = service.get(c.get('orgId')!, c.req.param('id') ?? '');
    if (!template) throw new AppError(404, 'NOT_FOUND', 'Template tidak ditemukan.');
    return success(c, { template });
  });

  route.post('/media/design-templates', requireAuth, bindContextOrg, pay, create, async (c) => {
    const body = await parseJson(c, createTemplateSchema);
    return success(c, { template: service.create(c.get('orgId')!, body) }, { status: 201 });
  });

  const updateHandler = async (c: Context<AppEnv>) => {
    const body = await parseJson(c, updateTemplateSchema);
    const template = service.update(c.get('orgId')!, c.req.param('id') ?? '', body);
    if (!template) throw new AppError(404, 'NOT_FOUND', 'Template tidak ditemukan.');
    return success(c, { template });
  };
  route.put('/media/design-templates/:id', requireAuth, bindContextOrg, pay, update, updateHandler);
  route.patch('/media/design-templates/:id', requireAuth, bindContextOrg, pay, update, updateHandler);

  route.delete('/media/design-templates/:id', requireAuth, bindContextOrg, pay, remove, (c) => {
    if (!service.delete(c.get('orgId')!, c.req.param('id') ?? '')) {
      throw new AppError(404, 'NOT_FOUND', 'Template tidak ditemukan.');
    }
    return success(c, { success: true });
  });

  // POST /media/design-templates/:id/export sengaja tidak dipasang (butuh export job/renderer).

  return route;
}
