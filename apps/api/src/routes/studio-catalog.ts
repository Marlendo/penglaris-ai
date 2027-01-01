import { Hono } from 'hono';
import { z } from 'zod';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { authGuard } from '../middleware/auth-guard';
import { StudioCatalogService } from '../services/studio-catalog-service';

const querySchema = z.object({
  query: z.string().max(120).optional(),
  category: z.string().max(80).optional(),
  operation: z.enum(['video', 'image', 'audio']).optional(),
}).strict();
const idSchema = z.string().min(1).max(80).regex(/^[a-z0-9-]+$/);

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, any>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter katalog tidak valid.');
  return result.data;
}

/**
 * Katalog studio read-only. Gate auth-only mengikuti `GET /providers/catalog`
 * (`providers.controller.ts:38-41`: `@UseGuards(AuthGuard)` tanpa
 * `@RequirePermission` / `@CheckPolicies`). Descriptor lama tidak diekspos
 * lewat HTTP — FE mengimpor `descriptor.ts` langsung; registry generated
 * (`defaults-settings.validator.ts:292`) dipakai BE untuk validasi defaults.
 * Endpoint generate/eksekusi sengaja tidak dipasang (404).
 */
export function createStudioCatalogRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: StudioCatalogService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new StudioCatalogService();
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });

  route.get('/media/studios/catalog', requireAuth, (c) =>
    success(c, service.list(parse(querySchema, c.req.query()))),
  );

  route.get('/media/studios/catalog/:id', requireAuth, (c) =>
    success(c, service.get(parse(idSchema, c.req.param('id')))),
  );

  return route;
}
