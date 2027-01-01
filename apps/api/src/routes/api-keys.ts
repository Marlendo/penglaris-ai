import { Hono } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { ApiKeyService } from '../services/api-key-service';

const isoDate = z
  .string()
  .max(40)
  .regex(/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/, 'Tanggal ISO 8601 tidak valid.');

const createSchema = z
  .object({
    name: z.string().min(1).max(100),
    expiresAt: isoDate.optional(),
  })
  .strict();

const rotateSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    expiresAt: isoDate.optional(),
  })
  .strict();

export function createApiKeyRoute(deps: { db: LocalDbClient; jwtSecret?: string }) {
  const route = new Hono<AppEnv>();
  const service = new ApiKeyService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    await resolveOrgContext(c, deps.db);
    await next();
  });

  // Legacy ApiKeysController: auth-only + org context, tanpa @RequirePermission/@CheckPolicies.
  route.get('/user/api-keys', requireAuth, bindContextOrg, (c) =>
    success(c, { apiKeys: service.listKeys(c.get('user')!.id, c.get('orgId')!) }),
  );

  route.post('/user/api-keys', requireAuth, bindContextOrg, async (c) => {
    const body = await parseJson(c, createSchema);
    return success(
      c,
      { apiKey: await service.createKey(c.get('user')!.id, c.get('orgId')!, body.name, body.expiresAt) },
      { status: 201 },
    );
  });

  route.post('/user/api-keys/:id/rotate', requireAuth, bindContextOrg, async (c) => {
    const body = await parseJson(c, rotateSchema);
    return success(c, {
      apiKey: await service.rotateKey(
        c.req.param('id') ?? '',
        c.get('user')!.id,
        c.get('orgId')!,
        body.name,
        body.expiresAt,
      ),
    });
  });

  route.delete('/user/api-keys/:id', requireAuth, bindContextOrg, (c) =>
    success(c, {
      apiKey: service.revokeKey(c.req.param('id') ?? '', c.get('user')!.id, c.get('orgId')!),
    }),
  );

  return route;
}
