import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import { STORAGE_PROVIDER_TYPES, featuredProviders, type LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { isByoStorageEntitled } from '../lib/byo-storage';
import { storageAdapterCatalog } from '../lib/storage-adapter-catalog';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { StorageConfigService } from '../services/storage-config-service';

const BOUND_KEYS = (v: Record<string, string>) => Object.keys(v).length <= 50;
const credentialsSchema = z.record(z.string(), z.string().max(2048)).refine(BOUND_KEYS, {
  message: 'Terlalu banyak field kredensial.',
});
const commonFields = {
  credentials: credentialsSchema.optional(),
  region: z.string().max(1024).optional(),
  bucket: z.string().max(1024).optional(),
  endpoint: z.string().max(1024).optional(),
  publicUrl: z.string().max(2048).optional(),
  quotaBytes: z.number().int().min(0).optional(),
  version: z.string().regex(/^v\d+$/).max(30).optional(),
};
const createSchema = z
  .object({
    type: z.enum(STORAGE_PROVIDER_TYPES),
    name: z.string().min(1).max(255),
    ...commonFields,
  })
  .strict();
const updateSchema = z
  .object({ name: z.string().min(1).max(255).optional(), ...commonFields })
  .strict();
const defaultFolderSchema = z
  .object({ folderId: z.string().min(1).max(255).nullable().optional() })
  .strict();

const PAYMENT_MESSAGE = 'Langganan aktif diperlukan untuk memakai fitur ini.';

/**
 * Path & gate persis `storage.controller.ts:36-149`:
 * `/settings/storage` + RBAC `storage-config:manage`; BYO_STORAGE (402) hanya
 * untuk create non-LOCAL & update pada config mounted non-LOCAL.
 * Test-connection, mount/unmount, migrate & usage sengaja tidak dipasang.
 */
export function createStorageRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  encryptionKey?: string;
  service?: StorageConfigService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new StorageConfigService(deps.db, deps.encryptionKey);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const managePerm = requirePermission(deps.db, 'storage-config', 'manage');

  // Katalog adapter read-only (14 adapter terbaca dari doc/enum; metadata saja).
  route.get('/settings/storage/adapters', requireAuth, bindContextOrg, (c) => {
    const featured = new Map<string, number>();
    for (const row of deps.db.select().from(featuredProviders).all()) {
      if (row.domain === 'storage') featured.set(row.providerId, row.sortOrder);
    }
    return success(c, { adapters: storageAdapterCatalog(featured) });
  });

  route.get('/settings/storage', requireAuth, bindContextOrg, managePerm, (c) =>
    success(c, { configs: service.list(c.get('orgId')!) }),
  );

  route.get('/settings/storage/:id', requireAuth, bindContextOrg, managePerm, (c) => {
    const config = service.get(c.get('orgId')!, c.req.param('id') ?? '');
    if (!config) throw new AppError(404, 'NOT_FOUND', 'Konfigurasi penyimpanan tidak ditemukan.');
    return success(c, { config });
  });

  route.post('/settings/storage', requireAuth, bindContextOrg, managePerm, async (c) => {
    const body = await parseJson(c, createSchema);
    // storage.controller.ts:68-72 — LOCAL configs tetap gratis (decision B3a).
    if (body.type !== 'LOCAL' && !isByoStorageEntitled(deps.db, c.get('orgId')!)) {
      throw new AppError(402, 'PAYMENT_REQUIRED', PAYMENT_MESSAGE);
    }
    return success(
      c,
      { config: await service.create(c.get('orgId')!, body, c.get('user')!.id) },
      { status: 201 },
    );
  });

  const update = async (c: Context<AppEnv>) => {
    const orgId = c.get('orgId')!;
    const id = c.req.param('id') ?? '';
    const body = await parseJson(c, updateSchema);
    const stored = service.get(orgId, id);
    // storage.controller.ts:86-93 — update mounted non-LOCAL kena BYO_STORAGE.
    if (stored && stored.mounted && stored.type !== 'LOCAL' && !isByoStorageEntitled(deps.db, orgId)) {
      throw new AppError(402, 'PAYMENT_REQUIRED', PAYMENT_MESSAGE);
    }
    return success(c, { config: await service.update(orgId, id, body, c.get('user')!.id) });
  };
  route.put('/settings/storage/:id', requireAuth, bindContextOrg, managePerm, update);
  route.patch('/settings/storage/:id', requireAuth, bindContextOrg, managePerm, update);

  route.delete('/settings/storage/:id', requireAuth, bindContextOrg, managePerm, (c) => {
    service.delete(c.get('orgId')!, c.req.param('id') ?? '', c.get('user')!.id);
    return success(c, { success: true });
  });

  route.post('/settings/storage/:id/set-default-folder', requireAuth, bindContextOrg, managePerm, async (c) => {
    const body = await parseJson(c, defaultFolderSchema);
    return success(c, {
      config: service.setDefaultFolder(c.get('orgId')!, c.req.param('id') ?? '', body.folderId ?? null, c.get('user')!.id),
    });
  });

  return route;
}
