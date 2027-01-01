import { createMiddleware } from 'hono/factory';
import { and, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient, PermissionAction, PermissionResource } from '@penglaris/db';
import {
  appRolePermissions,
  appRoles,
  permissions,
  userOrganizations,
} from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { resolveOrgContext } from '../lib/org-context';

/**
 * RBAC gate → 403. `isSuperAdmin` bypass RBAC (bukan billing),
 * `resource:manage` mengimplikasikan semua action pada resource tersebut
 * (org-rbac.guard.ts:82-108).
 */
export function requirePermission(
  db: LocalDbClient,
  resource: PermissionResource,
  action: PermissionAction,
) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get('user');
    if (!user) {
      throw new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki izin untuk melakukan tindakan ini.');
    }
    if (user.isSuperAdmin) return next();

    const orgId = c.get('orgId') ?? (await resolveOrgContext(c, db));

    const membership = db
      .select({ roleId: userOrganizations.roleId })
      .from(userOrganizations)
      .where(
        and(
          eq(userOrganizations.userId, user.id),
          eq(userOrganizations.organizationId, orgId),
          eq(userOrganizations.disabled, false),
        ),
      )
      .get();

    if (!membership?.roleId) {
      throw new AppError(403, 'FORBIDDEN', 'Anda bukan anggota aktif organisasi ini.');
    }

    const role = db.select().from(appRoles).where(eq(appRoles.id, membership.roleId)).get();
    // Tolak role yang bukan template sistem maupun role milik org ini.
    if (
      !role ||
      (role.organizationId !== null && role.organizationId !== orgId)
    ) {
      throw new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki izin untuk melakukan tindakan ini.');
    }

    const grants = db
      .select({
        resource: permissions.resource,
        action: permissions.action,
      })
      .from(appRolePermissions)
      .innerJoin(permissions, eq(appRolePermissions.permissionId, permissions.id))
      .where(eq(appRolePermissions.roleId, role.id))
      .all();

    const allowed = grants.some(
      (grant) =>
        grant.resource === resource &&
        (grant.action === 'manage' || grant.action === action),
    );

    if (!allowed) {
      throw new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki izin untuk melakukan tindakan ini.');
    }

    await next();
  });
}
