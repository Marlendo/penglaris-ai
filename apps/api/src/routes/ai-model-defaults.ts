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
import { AI_MODEL_CATEGORIES, AiModelDefaultsService } from '../services/ai-model-defaults-service';

const categorySchema = z.enum(AI_MODEL_CATEGORIES);
const setDefaultSchema = z
  .object({
    providerId: z.string().min(1).max(128),
    version: z.string().min(1).max(30).optional(),
    model: z.string().min(1).max(255).optional(),
    settings: z
      .record(z.string().max(100), z.unknown())
      .refine(
        (v) => Object.keys(v).length <= 30 && Buffer.byteLength(JSON.stringify(v), 'utf8') <= 8192,
        { message: 'Pengaturan default terlalu besar.' },
      )
      .optional(),
  })
  .strict();
const catalogQuerySchema = z.object({ category: categorySchema }).strict();

/** `category` di path mengikuti `AI_MODEL_CATEGORIES`; field asing ditolak 400. */
const categoryOf = (c: { req: { param: (k: string) => string | undefined } }) => {
  const parsed = categorySchema.safeParse(c.req.param('category') ?? '');
  if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Kategori model AI tidak dikenali.');
  return parsed.data;
};

/**
 * Path & gate persis `OrgAiSettingsController` (`org-ai-settings.controller.ts:107-140`):
 * `/settings/ai/defaults` dengan RBAC `settings:read` / `settings:update`,
 * tanpa `@CheckPolicies` (= tanpa billing gate). CSRF mutasi otomatis.
 * Catalog & auto-pick via `listModels`/Redis ditunda (butuh outbound provider).
 */
export function createAiModelDefaultsRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: AiModelDefaultsService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new AiModelDefaultsService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const readPerm = requirePermission(deps.db, 'settings', 'read');
  const updatePerm = requirePermission(deps.db, 'settings', 'update');

  route.get('/settings/ai/defaults', requireAuth, bindContextOrg, readPerm, (c) =>
    success(c, service.list(c.get('orgId')!)),
  );

  route.get('/settings/ai/defaults/catalog', requireAuth, bindContextOrg, readPerm, (c) => {
    const parsed = catalogQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Kategori katalog tidak valid.');
    return success(c, service.catalog(c.get('orgId')!, parsed.data.category));
  });

  route.put('/settings/ai/defaults/:category', requireAuth, bindContextOrg, updatePerm, async (c) => {
    const body = await parseJson(c, setDefaultSchema);
    return success(c, service.set(c.get('orgId')!, categoryOf(c), body));
  });

  route.delete('/settings/ai/defaults/:category', requireAuth, bindContextOrg, updatePerm, (c) =>
    success(c, service.clear(c.get('orgId')!, categoryOf(c))),
  );

  return route;
}
