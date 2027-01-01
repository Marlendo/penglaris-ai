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
import { AiSettingsService } from '../services/ai-settings-service';

const secretMap = z.record(z.string().max(2048)).refine((v) => Object.keys(v).length <= 30, {
  message: 'Terlalu banyak field kredensial.',
});
const configSchema = z
  .object({
    credentials: secretMap.optional(),
    extraConfig: secretMap.optional(),
    defaultModel: z.string().min(1).max(255).optional(),
    reasoningModel: z.string().min(1).max(255).optional(),
    budgetMonthlyCap: z.number().finite().min(0).optional(),
    budgetDailyCap: z.number().finite().min(0).optional(),
    budgetAlertThresholdPct: z.number().finite().min(0).max(100).optional(),
    enabled: z.boolean().optional(),
    isActive: z.boolean().optional(),
    version: z.string().min(1).max(30).optional(),
  })
  .strict();
const setActiveSchema = z.object({ version: z.string().min(1).max(30).optional() }).strict();
const spendQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).optional() }).strict();

export function createAiSettingsRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  encryptionKey?: string;
  service?: AiSettingsService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new AiSettingsService(deps.db, deps.encryptionKey);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const readPerm = requirePermission(deps.db, 'settings', 'read');
  const writePerm = requirePermission(deps.db, 'settings', 'update');

  // Katalog read-only 31 provider AI (metadata + featured dari FeaturedProvider).
  route.get('/settings/ai/providers', requireAuth, bindContextOrg, readPerm, (c) =>
    success(c, { providers: service.catalog(c.get('orgId')!) }),
  );

  route.get('/settings/ai/config', requireAuth, bindContextOrg, readPerm, async (c) =>
    success(c, await service.configSummary(c.get('orgId')!)),
  );

  route.put('/settings/ai/config/:identifier', requireAuth, bindContextOrg, writePerm, async (c) => {
    const body = await parseJson(c, configSchema);
    return success(c, {
      config: await service.upsertConfig(c.get('orgId')!, c.req.param('identifier') ?? '', body),
    });
  });

  route.post('/settings/ai/config/:identifier/set-active', requireAuth, bindContextOrg, writePerm, async (c) => {
    const body = await parseJson(c, setActiveSchema);
    return success(c, service.setActive(c.get('orgId')!, c.req.param('identifier') ?? '', body.version));
  });

  route.delete('/settings/ai/config/:identifier', requireAuth, bindContextOrg, writePerm, (c) =>
    success(c, service.deleteConfig(c.get('orgId')!, c.req.param('identifier') ?? '')),
  );

  route.get('/settings/ai/spend', requireAuth, bindContextOrg, readPerm, (c) => {
    const parsed = spendQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Filter log penggunaan tidak valid.');
    }
    return success(c, { spendLogs: service.spendLogs(c.get('orgId')!, parsed.data.limit) });
  });

  // Status AI per-org (auth-only, tanpa environment fallback sama sekali).
  route.get('/ai/status', requireAuth, bindContextOrg, async (c) =>
    success(c, await service.status(c.get('orgId')!)),
  );

  return route;
}
