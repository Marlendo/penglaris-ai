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
import { requirePermission } from '../middleware/rbac';
import { MediaProviderConfigService } from '../services/media-provider-config-service';

const idField = z.string().min(1).max(128);
const versionField = z.string().regex(/^v\d+$/i).max(30);
const credentialsSchema = z
  .record(z.string().max(128), z.string().max(4096))
  .refine((v) => Object.keys(v).length <= 40, { message: 'Terlalu banyak field kredensial.' });

const upsertSchema = z
  .object({
    credentials: credentialsSchema.optional(),
    enabled: z.boolean().optional(),
    version: versionField.optional(),
  })
  .strict();
const setStorageSchema = z
  .object({
    storageProviderId: idField,
    storageRootFolderId: idField.optional(),
    version: versionField.optional(),
  })
  .strict();
const setActiveSchema = z.object({ version: versionField.optional() }).strict();
const deleteQuerySchema = z.object({ version: versionField.optional() }).strict();

const identifierOf = (c: Context<AppEnv>) => {
  const raw = c.req.param('identifier') ?? '';
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(raw) || raw.length > 128) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Identifier provider media tidak valid.');
  }
  return raw;
};

/**
 * Path & gate persis `MediaProviderController` (`media-provider.controller.ts:24-107`):
 * `/settings/media` + `@RequirePermission('media-config', 'manage')` di setiap aksi,
 * tanpa `@CheckPolicies` (= tanpa billing gate). CSRF mutasi otomatis.
 * `POST /config/:identifier/test` sengaja tidak dipasang (TANPA outbound).
 */
export function createMediaProviderConfigRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  encryptionKey?: string;
  service?: MediaProviderConfigService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new MediaProviderConfigService(deps.db, deps.encryptionKey);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const managePerm = requirePermission(deps.db, 'media-config', 'manage');

  route.get('/settings/media/providers', requireAuth, bindContextOrg, managePerm, (c) =>
    success(c, { providers: service.catalog(c.get('orgId')!) }),
  );

  route.get('/settings/media/config', requireAuth, bindContextOrg, managePerm, async (c) =>
    success(c, await service.config(c.get('orgId')!)),
  );

  route.put('/settings/media/config/:identifier', requireAuth, bindContextOrg, managePerm, async (c) => {
    const body = await parseJson(c, upsertSchema);
    return success(c, await service.upsert(c.get('orgId')!, identifierOf(c), body));
  });

  route.put('/settings/media/config/:identifier/storage', requireAuth, bindContextOrg, managePerm, async (c) => {
    const body = await parseJson(c, setStorageSchema);
    return success(c, service.setStorage(c.get('orgId')!, identifierOf(c), body));
  });

  route.post('/settings/media/config/:identifier/set-active', requireAuth, bindContextOrg, managePerm, async (c) => {
    const body = await parseJson(c, setActiveSchema);
    return success(c, await service.setActive(c.get('orgId')!, identifierOf(c), body.version));
  });

  route.delete('/settings/media/config/:identifier', requireAuth, bindContextOrg, managePerm, (c) => {
    const parsed = deleteQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter versi tidak valid.');
    if (!service.delete(c.get('orgId')!, identifierOf(c), parsed.data.version)) {
      throw new AppError(404, 'NOT_FOUND', 'Konfigurasi provider media tidak ditemukan.');
    }
    return success(c, { success: true });
  });

  return route;
}
