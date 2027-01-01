import { Hono } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { billingGuard } from '../middleware/billing';
import { SettingsService } from '../services/settings-service';

const inviteSchema = z
  .object({ email: z.string().email().max(255), roleId: z.string().min(1).max(128).optional() })
  .strict();
const roleSchema = z.object({ roleId: z.string().min(1).max(128) }).strict();
const disabledSchema = z.object({ disabled: z.boolean() }).strict();
const profileSchema = z
  .object({
    name: z.string().min(1).max(128).optional(),
    lastName: z.string().max(128).nullable().optional(),
    bio: z.string().max(2000).nullable().optional(),
    avatarUrl: z.string().max(2048).nullable().optional(),
    pictureId: z.string().min(1).max(128).nullable().optional(),
    timezone: z.string().min(1).max(128).nullable().optional(),
    preferredLanguage: z.string().min(1).max(32).nullable().optional(),
  })
  .strict();

export function createSettingsRoute(deps: { db: LocalDbClient; jwtSecret?: string }) {
  const route = new Hono<AppEnv>();
  const service = new SettingsService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const pay = billingGuard(deps.db);
  const perm = (resource: 'settings' | 'members', action: 'read' | 'manage') =>
    requirePermission(deps.db, resource, action);

  /** Mengikat org dari path hanya setelah verifikasi keanggotaan (IDOR → 404). */
  const bindOrg = createMiddleware<AppEnv>(async (c, next) => {
    const orgId = c.req.param('id') ?? '';
    service.requireMembership(c.get('user')!.id, orgId);
    c.set('orgId', orgId);
    await next();
  });
  /** Untuk route tanpa :id (roles), org diambil dari konteks auth terverifikasi. */
  const scopedOrg = async (c: Parameters<typeof success>[0]): Promise<string> =>
    c.get('orgId') ?? resolveOrgContext(c, deps.db);

  // ── Profile (self, tanpa org scope) ──────────────────────────
  route.get('/auth/me/profile', requireAuth, (c) =>
    success(c, { profile: service.getProfile(c.get('user')!.id) }),
  );
  route.patch('/auth/me/profile', requireAuth, async (c) => {
    const body = await parseJson(c, profileSchema);
    return success(c, { profile: service.updateProfile(c.get('user')!.id, body) });
  });

  // ── Subscription status (auth-only, cermin billingGuard) ─────
  route.get('/organizations/:id/subscription', requireAuth, bindOrg, (c) =>
    success(c, { subscription: service.subscriptionStatus(c.get('orgId')!) }),
  );

  // ── Members ──────────────────────────────────────────────────
  route.get('/organizations/:id/members', requireAuth, bindOrg, perm('settings', 'read'), pay, (c) =>
    success(c, { members: service.listMembers(c.get('orgId')!) }),
  );

  route.post('/organizations/:id/members', requireAuth, bindOrg, perm('members', 'manage'), pay, async (c) => {
    const body = await parseJson(c, inviteSchema);
    return success(
      c,
      { member: service.addMember(c.get('orgId')!, c.get('user')!, body.email, body.roleId) },
      { status: 201 },
    );
  });

  route.patch(
    '/organizations/:id/members/:userId/role',
    requireAuth,
    bindOrg,
    perm('members', 'manage'),
    pay,
    async (c) => {
      const body = await parseJson(c, roleSchema);
      return success(c, {
        member: service.changeRole(c.get('orgId')!, c.get('user')!, c.req.param('userId') ?? '', body.roleId),
      });
    },
  );

  route.patch(
    '/organizations/:id/members/:userId/status',
    requireAuth,
    bindOrg,
    perm('members', 'manage'),
    pay,
    async (c) => {
      const body = await parseJson(c, disabledSchema);
      return success(c, {
        member: service.setDisabled(c.get('orgId')!, c.req.param('userId') ?? '', body.disabled),
      });
    },
  );

  // ── Roles & permissions read-only ────────────────────────────
  // `/roles/me` open untuk semua anggota terautentikasi (roles.controller.ts:65-79).
  route.get('/roles/me', requireAuth, async (c) => {
    const orgId = await scopedOrg(c);
    const effective = service.effectivePermissions(orgId, c.get('user')!.id);
    return success(c, {
      role: effective?.role ?? null,
      permissions: effective?.permissions ?? [],
      isSuperAdmin: c.get('user')!.isSuperAdmin,
    });
  });

  route.get('/roles/permissions', requireAuth, perm('members', 'read'), pay, (c) =>
    success(c, { permissions: service.permissionsCatalog() }),
  );

  route.get('/roles', requireAuth, perm('members', 'read'), pay, async (c) =>
    success(c, { roles: service.listRoles(await scopedOrg(c)) }),
  );

  route.get('/roles/:id/permissions', requireAuth, perm('members', 'read'), pay, async (c) =>
    success(c, { role: service.rolePermissions(await scopedOrg(c), c.req.param('id') ?? '') }),
  );

  return route;
}
