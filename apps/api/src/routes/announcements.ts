import { Hono } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient, AnnouncementColor } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { ANNOUNCEMENT_COLORS, PlatformReadService } from '../services/platform-read-service';

const createSchema = z
  .object({
    title: z.string().min(1).max(200),
    description: z.string().min(1).max(2000),
    color: z.enum(ANNOUNCEMENT_COLORS).optional(),
  })
  .strict();

const auditQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().min(0).optional(),
  })
  .strict();

export function createAnnouncementsRoute(deps: { db: LocalDbClient; jwtSecret?: string }) {
  const route = new Hono<AppEnv>();
  const service = new PlatformReadService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  // OrgRbacGuard: superadmin bypass, anggota aktif organisasi else 403.
  const orgRbac = createMiddleware<AppEnv>(async (c, next) => {
    if (!c.get('user')!.isSuperAdmin) await resolveOrgContext(c, deps.db);
    await next();
  });
  const superAdmin = createMiddleware<AppEnv>(async (c, next) => {
    if (!c.get('user')!.isSuperAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'Hanya administrator platform yang dapat mengelola pengumuman.');
    }
    await next();
  });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });

  route.get('/announcements', requireAuth, orgRbac, (c) =>
    success(c, { announcements: service.listAnnouncements() }),
  );

  route.post('/announcements', requireAuth, superAdmin, async (c) => {
    const body = await parseJson(c, createSchema);
    return success(
      c,
      { announcement: service.createAnnouncement(body as { title: string; description: string; color?: AnnouncementColor }) },
      { status: 201 },
    );
  });

  route.delete('/announcements/:id', requireAuth, superAdmin, (c) =>
    success(c, service.deleteAnnouncement(c.req.param('id') ?? '')),
  );

  // AuditLog: hanya read murah yang benar-benar dipakai UI settings/storage (storage.controller.ts:245-270).
  route.get('/settings/storage/audit-log', requireAuth, bindContextOrg, requirePermission(deps.db, 'storage-config', 'manage'), (c) => {
    const parsed = auditQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Filter log audit tidak valid.');
    }
    return success(c, service.listAuditLogs(c.get('orgId')!, parsed.data.limit, parsed.data.offset));
  });

  return route;
}
