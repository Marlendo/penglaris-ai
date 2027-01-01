import { describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import { createLocalDb } from '../client';
import { applyMigrations } from '../testing/migrate';
import { DEV_SEED_CHANNEL_INTERNAL_ID, DEV_SEED_EMAIL, DEV_SEED_ORG_NAME, seedDevData } from './dev';
import { integrations, organizations, permissions, userOrganizations, userProfiles, users } from '../schema';

describe('seed dev lokal (SQLite tmp, tanpa Postgres)', () => {
  test('idempoten: RBAC + user+org+channel contoh lengkap', async () => {
    const local = createLocalDb();
    const { db, sqlite } = local;
    try {
      applyMigrations(sqlite);
      const first = await seedDevData(db);
      const second = await seedDevData(db);
      expect(second.userId).toBe(first.userId);
      expect(second.organizationId).toBe(first.organizationId);
      expect(second.integrationId).toBe(first.integrationId);
      expect(db.select().from(permissions).all()).toHaveLength(90);

      const user = db.select().from(users).where(eq(users.email, DEV_SEED_EMAIL)).get()!;
      expect(user.password).toMatch(/^pbkdf2\$210000\$/);
      expect(db.select().from(userProfiles).where(eq(userProfiles.userId, user.id)).all()).toHaveLength(1);
      const org = db.select().from(organizations).where(eq(organizations.name, DEV_SEED_ORG_NAME)).get()!;
      const membership = db.select().from(userOrganizations).where(and(
        eq(userOrganizations.userId, user.id),
        eq(userOrganizations.organizationId, org.id),
      )).get()!;
      expect(membership.roleId).toBe(first.rbac.systemRoleIds.get('owner')!);
      expect(membership.disabled).toBe(false);
      const channel = db.select().from(integrations).where(and(
        eq(integrations.organizationId, org.id),
        eq(integrations.internalId, DEV_SEED_CHANNEL_INTERNAL_ID),
      )).get()!;
      expect(channel.disabled).toBe(true);
      expect(db.select().from(users).all()).toHaveLength(1);
      expect(db.select().from(organizations).all()).toHaveLength(1);
      expect(db.select().from(integrations).all()).toHaveLength(1);
    } finally {
      local.close();
    }
  });
});
