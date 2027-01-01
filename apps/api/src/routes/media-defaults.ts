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
import { requirePermission } from '../middleware/rbac';
import { AI_MEDIA_CATEGORIES, MediaDefaultsService } from '../services/media-defaults-service';

const categorySchema = z.enum(AI_MEDIA_CATEGORIES);
const setDefaultSchema = z
  .object({
    providerId: z.string().min(1).max(128),
    version: z.string().min(1).max(30).optional(),
    model: z.string().min(1).max(255).optional(),
    settings: z
      .record(z.string().max(100), z.unknown())
      .refine(
        (v) => Object.keys(v).length <= 30 && Buffer.byteLength(JSON.stringify(v), 'utf8') <= 8192,
        { message: 'Pengaturan default media terlalu besar.' },
      )
      .optional(),
  })
  .strict();
const catalogQuerySchema = z.object({ category: categorySchema }).strict();

const categoryOf = (c: { req: { param: (k: string) => string | undefined } }) => {
  const parsed = categorySchema.safeParse(c.req.param('category') ?? '');
  if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Kategori default media tidak dikenali.');
  return parsed.data;
};

/**
 * Path & gate persis `MediaDefaultsController` (`media-defaults.controller.ts:14-46`):
 * `/settings/content/media-defaults` dengan class-level `@RequirePermission('media-config', 'manage')`
 * pada seluruh aksi, tanpa `@CheckPolicies` (= tanpa billing gate). CSRF mutasi otomatis.
 */
export function createMediaDefaultsRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: MediaDefaultsService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new MediaDefaultsService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const managePerm = requirePermission(deps.db, 'media-config', 'manage');

  route.get('/settings/content/media-defaults', requireAuth, bindContextOrg, managePerm, (c) =>
    success(c, service.list(c.get('orgId')!)),
  );

  route.get('/settings/content/media-defaults/catalog', requireAuth, bindContextOrg, managePerm, (c) => {
    const parsed = catalogQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Kategori katalog tidak valid.');
    return success(c, service.catalog(c.get('orgId')!, parsed.data.category));
  });

  route.put('/settings/content/media-defaults/:category', requireAuth, bindContextOrg, managePerm, async (c) => {
    const body = await parseJson(c, setDefaultSchema);
    return success(c, service.set(c.get('orgId')!, categoryOf(c), body));
  });

  route.delete('/settings/content/media-defaults/:category', requireAuth, bindContextOrg, managePerm, (c) =>
    success(c, service.clear(c.get('orgId')!, categoryOf(c))),
  );

  return route;
}
