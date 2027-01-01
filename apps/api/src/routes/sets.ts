import { Hono } from 'hono';
import { z } from 'zod';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { SetService } from '../services/set-service';

const createSetSchema = z.object({ name: z.string().min(1).max(120), content: z.string().min(1).max(10000) }).strict();
const updateSetSchema = createSetSchema.extend({ id: z.string().min(1).max(128) }).strict();

export function createSetRoute(deps: { db: LocalDbClient; jwtSecret?: string }) {
  const route = new Hono<AppEnv>();
  const service = new SetService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const perm = (action: 'read' | 'create' | 'update' | 'delete') =>
    requirePermission(deps.db, 'posts', action);
  const org = (c: Parameters<typeof success>[0]) => c.get('orgId')!;

  // Sets = template postingan, sehingga memakai resource RBAC `posts` (sets.controller.ts:20-48).
  route.get('/sets', requireAuth, perm('read'), (c) => success(c, { sets: service.list(org(c)) }));

  route.post('/sets', requireAuth, perm('create'), async (c) => {
    const body = await parseJson(c, createSetSchema);
    return success(c, { set: service.create(org(c), body) }, { status: 201 });
  });

  route.put('/sets', requireAuth, perm('create'), async (c) => {
    const body = await parseJson(c, updateSetSchema);
    return success(c, { set: service.update(org(c), body) });
  });

  route.delete('/sets/:id', requireAuth, perm('delete'), (c) =>
    success(c, service.remove(org(c), c.req.param('id') ?? '')),
  );

  return route;
}
