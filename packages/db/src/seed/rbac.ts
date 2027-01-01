import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '../client';
import { appRolePermissions, appRoles, permissions } from '../schema/identity';

/**
 * Sumber katalog: libraries/nestjs-libraries/src/database/seeds/rbac-seeder.ts:4-11
 * (18 resource × 5 action = 90) dan definisi peran :13-59.
 */
export const PERMISSION_RESOURCES = [
  'posts', 'media', 'channels', 'analytics', 'comments', 'webhooks',
  'autopost', 'settings', 'organization', 'members', 'brands',
  'ai-config', 'media-config', 'storage-config', 'shortlink-config', 'billing',
  'notifications', 'oauth_apps',
] as const;

export const PERMISSION_ACTIONS = ['create', 'read', 'update', 'delete', 'manage'] as const;

export type PermissionResource = (typeof PERMISSION_RESOURCES)[number];
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const PERMISSION_CATALOG: ReadonlyArray<{
  resource: PermissionResource;
  action: PermissionAction;
  description: string;
}> = PERMISSION_RESOURCES.flatMap((resource) =>
  PERMISSION_ACTIONS.map((action) => ({
    resource,
    action,
    description: `Can ${action} ${resource}`,
  })),
);

/** Sumber: rbac-seeder.ts:13-59 — sistem template (organizationId = null). */
export const SYSTEM_ROLES = [
  {
    key: 'owner',
    name: 'Owner',
    description: 'Full access to all resources and settings',
  },
  {
    key: 'admin',
    name: 'Admin',
    description: 'Full access except billing management and organization deletion',
  },
  {
    key: 'editor',
    name: 'Editor',
    description: 'Create and manage posts, media, channels, and comments; read analytics',
  },
  {
    key: 'member',
    name: 'Member',
    description: 'Create and edit posts and media; read analytics and comments',
  },
  {
    key: 'viewer',
    name: 'Viewer',
    description: 'Read-only access to all resources',
  },
] as const;

export type SystemRoleKey = (typeof SYSTEM_ROLES)[number]['key'];

function rolePermissions(key: SystemRoleKey): Array<{ resource: string; action: string }> {
  switch (key) {
    case 'owner':
      return PERMISSION_RESOURCES.map((resource) => ({ resource, action: 'manage' }));
    case 'admin':
      return PERMISSION_RESOURCES.flatMap((resource) =>
        PERMISSION_ACTIONS
          .filter((action) => !(resource === 'billing' && action === 'manage'))
          .filter((action) => !(resource === 'organization' && (action === 'delete' || action === 'manage')))
          .map((action) => ({ resource, action })),
      );
    case 'editor':
      return [
        ...(['posts', 'media', 'channels', 'comments', 'brands'] as const).flatMap((resource) =>
          PERMISSION_ACTIONS.map((action) => ({ resource, action })),
        ),
        { resource: 'analytics', action: 'read' },
      ];
    case 'member':
      return [
        { resource: 'posts', action: 'create' },
        { resource: 'posts', action: 'read' },
        { resource: 'posts', action: 'update' },
        { resource: 'media', action: 'read' },
        { resource: 'media', action: 'create' },
        { resource: 'media', action: 'update' },
        { resource: 'media', action: 'delete' },
        { resource: 'analytics', action: 'read' },
        { resource: 'comments', action: 'read' },
        { resource: 'brands', action: 'read' },
      ];
    case 'viewer':
      return PERMISSION_RESOURCES.map((resource) => ({ resource, action: 'read' }));
  }
}

export interface RbacSeedResult {
  permissionIds: Map<string, string>;
  systemRoleIds: Map<SystemRoleKey, string>;
}

/** Idempoten: menanam 90 permission + 5 peran sistem beserta relasinya. */
export function seedRbacCatalog(db: LocalDbClient): RbacSeedResult {
  const permissionIds = new Map<string, string>();

  for (const item of PERMISSION_CATALOG) {
    const existing = db
      .select()
      .from(permissions)
      .where(and(eq(permissions.resource, item.resource), eq(permissions.action, item.action)))
      .get();
    const id =
      existing?.id ??
      db.insert(permissions).values(item).returning({ id: permissions.id }).get().id;
    permissionIds.set(`${item.resource}:${item.action}`, id);
  }

  const systemRoleIds = new Map<SystemRoleKey, string>();

  for (const role of SYSTEM_ROLES) {
    const existing = db
      .select()
      .from(appRoles)
      .where(and(isNull(appRoles.organizationId), eq(appRoles.key, role.key), eq(appRoles.isSystem, true)))
      .get();
    const roleId =
      existing?.id ??
      db
        .insert(appRoles)
        .values({ key: role.key, name: role.name, description: role.description, isSystem: true })
        .returning({ id: appRoles.id })
        .get().id;
    systemRoleIds.set(role.key, roleId);

    const desired = rolePermissions(role.key).map((p) => ({
      roleId,
      permissionId: permissionIds.get(`${p.resource}:${p.action}`)!,
    }));

    const current = db
      .select({ permissionId: appRolePermissions.permissionId })
      .from(appRolePermissions)
      .where(eq(appRolePermissions.roleId, roleId))
      .all()
      .map((row) => row.permissionId);

    const desiredSet = new Set(desired.map((p) => p.permissionId));
    for (const stale of current.filter((id) => !desiredSet.has(id))) {
      db.delete(appRolePermissions)
        .where(and(eq(appRolePermissions.roleId, roleId), eq(appRolePermissions.permissionId, stale)))
        .run();
    }
    for (const grant of desired.filter((p) => !current.includes(p.permissionId))) {
      db.insert(appRolePermissions).values(grant).onConflictDoNothing().run();
    }
  }

  return { permissionIds, systemRoleIds };
}
