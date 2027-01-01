import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createLocalDb } from '../client';
import { appRolePermissions, permissions } from '../schema/identity';
import { applyMigrations } from '../testing/migrate';
import { PERMISSION_CATALOG, PERMISSION_RESOURCES, PERMISSION_ACTIONS, seedRbacCatalog } from './rbac';

describe('katalog RBAC', () => {
  test('tepat 18 resource x 5 action = 90 permission', () => {
    expect(PERMISSION_RESOURCES).toHaveLength(18);
    expect(PERMISSION_ACTIONS).toHaveLength(5);
    expect(PERMISSION_CATALOG).toHaveLength(90);
    const keys = new Set(PERMISSION_CATALOG.map((p) => `${p.resource}:${p.action}`));
    expect(keys.size).toBe(90);
  });

  test('seed idempoten mengisi 90 baris dan grant owner', () => {
    const { db, sqlite, close } = createLocalDb();
    try {
      applyMigrations(sqlite);
      const first = seedRbacCatalog(db);
      const second = seedRbacCatalog(db);
      expect(second.permissionIds.size).toBe(90);
      expect(db.select().from(permissions).all()).toHaveLength(90);
      const ownerRoleId = first.systemRoleIds.get('owner')!;
      expect(second.systemRoleIds.get('owner')).toBe(ownerRoleId);
      expect(db.select().from(appRolePermissions).where(eq(appRolePermissions.roleId, ownerRoleId)).all()).toHaveLength(18);
    } finally {
      close();
    }
  });
});
