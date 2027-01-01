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
import { PromptService } from '../services/prompt-service';

const upsertTemplateSchema = z
  .object({ key: z.string().min(1).max(255), content: z.string().min(1).max(50_000) })
  .strict();
const createLibrarySchema = z
  .object({ title: z.string().min(1).max(255), content: z.string().min(1).max(50_000) })
  .strict();

/**
 * Path & gate persis `ai-user.controller.ts:299-358`:
 * GET /ai/prompt-templates & GET /ai/prompt-library → auth + org saja;
 * mutasi → RBAC `ai-config` (create/update/delete), tanpa billing gate.
 * Template sistem (organizationId=null, globalKey) read-only untuk org.
 */
export function createPromptRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: PromptService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new PromptService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const createPerm = requirePermission(deps.db, 'ai-config', 'create');
  const updatePerm = requirePermission(deps.db, 'ai-config', 'update');
  const deletePerm = requirePermission(deps.db, 'ai-config', 'delete');

  route.get('/ai/prompt-templates', requireAuth, bindContextOrg, (c) =>
    success(c, { templates: service.listTemplates(c.get('orgId')!) }),
  );

  route.put('/ai/prompt-templates', requireAuth, bindContextOrg, updatePerm, async (c) => {
    const body = await parseJson(c, upsertTemplateSchema);
    return success(c, { template: service.upsertTemplate(c.get('orgId')!, body.key, body.content) });
  });

  route.delete('/ai/prompt-templates/:key', requireAuth, bindContextOrg, deletePerm, (c) => {
    if (!service.deleteTemplate(c.get('orgId')!, c.req.param('key') ?? '')) {
      throw new AppError(404, 'NOT_FOUND', 'Template prompt tidak ditemukan.');
    }
    return success(c, { success: true });
  });

  route.get('/ai/prompt-library', requireAuth, bindContextOrg, (c) =>
    success(c, { items: service.listLibrary(c.get('orgId')!) }),
  );

  route.post('/ai/prompt-library', requireAuth, bindContextOrg, createPerm, async (c) => {
    const body = await parseJson(c, createLibrarySchema);
    return success(c, { item: service.createLibraryItem(c.get('orgId')!, body) }, { status: 201 });
  });

  route.delete('/ai/prompt-library/:id', requireAuth, bindContextOrg, deletePerm, (c) => {
    if (!service.deleteLibraryItem(c.get('orgId')!, c.req.param('id') ?? '')) {
      throw new AppError(404, 'NOT_FOUND', 'Item pustaka prompt tidak ditemukan.');
    }
    return success(c, { success: true });
  });

  return route;
}
