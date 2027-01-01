import { and, eq } from 'drizzle-orm';
import type { LocalDbClient } from '../client';
import { integrations, organizations, userOrganizations, userProfiles, users } from '../schema';
import { seedRbacCatalog, type RbacSeedResult } from './rbac';

/**
 * Seed dev lokal (SQLite tmp, TANPA Postgres / kredensial produksi).
 * Idempoten: mengisi katalog RBAC + satu user/owner, satu org, satu channel
 * contoh yang `disabled=true` (tidak pernah mengirim egress).
 *
 * Kata sandi dev memakai format PBKDF2 yang sama dengan
 * `apps/api/src/lib/crypto.ts:hashPassword` agar `POST /auth/login` langsung
 * bisa dipakai pada dev lokal. Ini BUKAN kredensial produksi.
 */
export const DEV_SEED_EMAIL = 'dev@penglaris.local';
export const DEV_SEED_PASSWORD = 'DevSandi123!';
export const DEV_SEED_ORG_NAME = 'Org Demo Penglaris';
export const DEV_SEED_CHANNEL_INTERNAL_ID = 'dev-channel-1';

const PBKDF2_ITERATIONS = 210_000;
const KEY_BYTES = 32;
const DEV_SALT_HEX = 'a1'.repeat(16); // 16 byte = 32 hex char, deterministik untuk dev

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function devPasswordHash(password: string): Promise<string> {
  const salt = Uint8Array.from(DEV_SALT_HEX.match(/../g)!.map((hex) => parseInt(hex, 16)));
  const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    baseKey,
    KEY_BYTES * 8,
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${DEV_SALT_HEX}$${toHex(new Uint8Array(bits))}`;
}

export interface DevSeedResult {
  rbac: RbacSeedResult;
  userId: string;
  organizationId: string;
  integrationId: string;
}

/** Idempoten: pemanggilan ulang mengembalikan id yang sama tanpa duplikasi baris. */
export async function seedDevData(db: LocalDbClient): Promise<DevSeedResult> {
  const rbac = seedRbacCatalog(db);
  const password = await devPasswordHash(DEV_SEED_PASSWORD);

  let user = db
    .select()
    .from(users)
    .where(and(eq(users.email, DEV_SEED_EMAIL), eq(users.providerName, 'LOCAL')))
    .get();
  if (!user) {
    user = db
      .insert(users)
      .values({ email: DEV_SEED_EMAIL, password, providerName: 'LOCAL' })
      .returning()
      .get();
  }
  const userId = user.id;

  const existingProfile = db.select().from(userProfiles).where(eq(userProfiles.userId, userId)).get();
  if (!existingProfile) {
    db.insert(userProfiles).values({ userId, name: 'Pengguna Dev' }).run();
  }

  let org = db.select().from(organizations).where(eq(organizations.name, DEV_SEED_ORG_NAME)).get();
  if (!org) {
    org = db
      .insert(organizations)
      .values({ name: DEV_SEED_ORG_NAME, aiBudgetDailyCap: 10, aiBudgetMonthlyCap: 50 })
      .returning()
      .get();
  }
  const organizationId = org.id;

  const membership = db
    .select()
    .from(userOrganizations)
    .where(and(
      eq(userOrganizations.userId, userId),
      eq(userOrganizations.organizationId, organizationId),
    ))
    .get();
  if (!membership) {
    db.insert(userOrganizations).values({
      userId,
      organizationId,
      roleId: rbac.systemRoleIds.get('owner'),
      disabled: false,
    }).run();
  }

  let channel = db
    .select()
    .from(integrations)
    .where(and(
      eq(integrations.organizationId, organizationId),
      eq(integrations.internalId, DEV_SEED_CHANNEL_INTERNAL_ID),
    ))
    .get();
  if (!channel) {
    channel = db
      .insert(integrations)
      .values({
        internalId: DEV_SEED_CHANNEL_INTERNAL_ID,
        organizationId,
        name: '#dev-contoh',
        providerIdentifier: 'slack',
        type: 'social',
        token: 'dev-placeholder-tidak-untuk-egress',
        disabled: true,
      })
      .returning()
      .get();
  }

  return { rbac, userId, organizationId, integrationId: channel.id };
}
