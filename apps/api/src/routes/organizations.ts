import { Hono } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { billingGuard } from '../middleware/billing';
import type { OrganizationService } from '../services/organization-service';

const createOrgSchema = z.object({ name: z.string().min(2).max(120) }).strict();

/** Mengikat org dari param path ke konteks hanya setelah verifikasi keanggotaan. */
function bindOrgFromMembership(db: LocalDbClient, service: OrganizationService) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get('user')!;
    const id = c.req.param('id') ?? '';
    service.getForMember(user.id, id);
    c.set('orgId', id);
    await next();
  });
}

export function createOrganizationRoute(
  service: OrganizationService,
  deps: { db: LocalDbClient; jwtSecret?: string },
) {
  const route = new Hono<AppEnv>();
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindOrg = bindOrgFromMembership(deps.db, service);

  route.post('/organizations', requireAuth, async (c) => {
    const body = await parseJson(c, createOrgSchema);
    const org = service.create(c.get('user')!.id, body.name);
    return success(c, { organization: org }, { status: 201, message: 'Organisasi berhasil dibuat.' });
  });

  route.get('/organizations', requireAuth, (c) =>
    success(c, { organizations: service.list(c.get('user')!.id) }),
  );

  route.get('/organizations/:id', requireAuth, bindOrg, requirePermission(deps.db, 'organization', 'read'), (c) => {
    const org = service.getForMember(c.get('user')!.id, c.req.param('id'));
    return success(c, { organization: org });
  });

  // Contoh jalur berdual-gate: RBAC 403 + billing 402 untuk status langganan org.
  route.get(
    '/organizations/:id/billing',
    requireAuth,
    bindOrg,
    requirePermission(deps.db, 'billing', 'read'),
    billingGuard(deps.db),
    (c) => success(c, { organizationId: c.get('orgId'), status: 'active' }),
  );

  return route;
}
