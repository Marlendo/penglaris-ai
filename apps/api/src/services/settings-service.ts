import { and, asc, eq, gt, isNull, or } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import {
  appRolePermissions,
  appRoles,
  files,
  organizations,
  permissions,
  subscriptions,
  userOrganizations,
  userProfiles,
  users,
} from '@penglaris/db';
import { isBillingEnabled } from '../lib/config';
import type { AuthUser } from '../lib/context';
import { randomToken } from '../lib/crypto';

const LAST_OWNER_MESSAGE = 'Organisasi harus memiliki setidaknya satu owner aktif.';

export interface ProfileInput {
  name?: string;
  lastName?: string | null;
  bio?: string | null;
  avatarUrl?: string | null;
  pictureId?: string | null;
  timezone?: string | null;
  preferredLanguage?: string | null;
}

export class SettingsService {
  constructor(private readonly db: LocalDbClient) {}

  /** IDOR pola 4b: anggota org lain → 404, bukan 403. */
  requireMembership(userId: string, orgId: string) {
    const row = this.db
      .select({ id: userOrganizations.id })
      .from(userOrganizations)
      .where(
        and(
          eq(userOrganizations.userId, userId),
          eq(userOrganizations.organizationId, orgId),
          eq(userOrganizations.disabled, false),
        ),
      )
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Organisasi tidak ditemukan.');
  }

  private ownerRoleId(): string | null {
    return (
      this.db
        .select({ id: appRoles.id })
        .from(appRoles)
        .where(and(isNull(appRoles.organizationId), eq(appRoles.key, 'owner'), eq(appRoles.isSystem, true)))
        .get()?.id ?? null
    );
  }

  private countOwners(orgId: string, ownerId: string | null): number {
    if (!ownerId) return 0;
    return this.db
      .select({ id: userOrganizations.id })
      .from(userOrganizations)
      .where(
        and(
          eq(userOrganizations.organizationId, orgId),
          eq(userOrganizations.roleId, ownerId),
          eq(userOrganizations.disabled, false),
        ),
      )
      .all().length;
  }

  private visibleRole(orgId: string, roleId: string) {
    const role = this.db.select().from(appRoles).where(eq(appRoles.id, roleId)).get();
    if (!role || (role.organizationId !== null && role.organizationId !== orgId)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Peran tidak ditemukan pada organisasi ini.');
    }
    return role;
  }

  private rolePermissionKeys(roleId: string): string[] {
    return this.db
      .select({ resource: permissions.resource, action: permissions.action })
      .from(appRolePermissions)
      .innerJoin(permissions, eq(appRolePermissions.permissionId, permissions.id))
      .where(eq(appRolePermissions.roleId, roleId))
      .all()
      .map((row) => `${row.resource}:${row.action}`);
  }

  /** `resource:manage` mengimplikasikan seluruh action (roles.service.ts:208-220). */
  private expandManage(keys: string[]): Set<string> {
    const set = new Set<string>();
    for (const key of keys) {
      set.add(key);
      if (key.endsWith(':manage')) {
        const resource = key.slice(0, -':manage'.length);
        for (const action of ['create', 'read', 'update', 'delete', 'manage']) {
          set.add(`${resource}:${action}`);
        }
      }
    }
    return set;
  }

  effectivePermissions(orgId: string, userId: string) {
    const membership = this.db
      .select({ roleId: userOrganizations.roleId })
      .from(userOrganizations)
      .where(
        and(
          eq(userOrganizations.userId, userId),
          eq(userOrganizations.organizationId, orgId),
          eq(userOrganizations.disabled, false),
        ),
      )
      .get();
    if (!membership?.roleId) return null;
    const role = this.db.select().from(appRoles).where(eq(appRoles.id, membership.roleId)).get();
    if (!role || (role.organizationId !== null && role.organizationId !== orgId)) return null;
    return { role: role.key, permissions: this.rolePermissionKeys(role.id) };
  }

  /** Plafon penugasan peran: tidak boleh memberi izin di atas izin sendiri (roles.service.ts:182-247). */
  assertCanAssignRole(orgId: string, actor: AuthUser, roleId: string): void {
    const target = this.visibleRole(orgId, roleId);
    if (actor.isSuperAdmin) return;
    const effective = this.effectivePermissions(orgId, actor.id);
    if (!effective) {
      throw new AppError(403, 'FORBIDDEN', 'Anda bukan anggota aktif organisasi ini.');
    }
    const actorPerms = this.expandManage(effective.permissions);
    const targetPerms = this.expandManage(this.rolePermissionKeys(target.id));
    for (const permission of targetPerms) {
      if (!actorPerms.has(permission)) {
        throw new AppError(403, 'FORBIDDEN', 'Anda tidak dapat memberi peran di atas izin Anda sendiri.');
      }
    }
    if (target.isSystem && target.key === 'owner' && effective.role !== 'owner') {
      throw new AppError(403, 'FORBIDDEN', 'Hanya owner yang dapat menetapkan peran owner.');
    }
  }

  // ── Members ──────────────────────────────────────────────────

  private membershipInOrg(orgId: string, userId: string) {
    return this.db
      .select()
      .from(userOrganizations)
      .where(and(eq(userOrganizations.organizationId, orgId), eq(userOrganizations.userId, userId)))
      .get();
  }

  private shapeMember(orgId: string, membership: typeof userOrganizations.$inferSelect) {
    const user = this.db.select().from(users).where(eq(users.id, membership.userId)).get();
    const profile = this.db.select().from(userProfiles).where(eq(userProfiles.userId, membership.userId)).get();
    const role = membership.roleId
      ? this.db.select().from(appRoles).where(eq(appRoles.id, membership.roleId)).get()
      : undefined;
    return {
      userId: membership.userId,
      email: user?.email ?? '',
      activated: user?.activated ?? false,
      name: profile?.name ?? null,
      lastName: profile?.lastName ?? null,
      pictureId: profile?.pictureId ?? null,
      roleId: membership.roleId,
      role: role?.name ?? role?.key ?? null,
      roleKey: role?.key ?? null,
      disabled: membership.disabled ?? false,
      createdAt: membership.createdAt.toISOString(),
    };
  }

  listMembers(orgId: string) {
    const rows = this.db
      .select()
      .from(userOrganizations)
      .where(eq(userOrganizations.organizationId, orgId))
      .orderBy(asc(userOrganizations.createdAt))
      .all();
    return rows.map((row) => this.shapeMember(orgId, row));
  }

  /**
   * Tambah anggota langsung (email pengguna sudah terdaftar) oleh owner/admin.
   * Legacy inviteTeamMember memakai JWT undangan + email; tanpa transport email,
   * tidak ada tabel undangan baru di sini (lihat laporan).
   */
  addMember(orgId: string, actor: AuthUser, email: string, roleId?: string) {
    const user = this.db.select().from(users).where(eq(users.email, email)).get();
    if (!user) {
      throw new AppError(
        404,
        'NOT_FOUND',
        'Pengguna dengan email ini belum terdaftar. Undangan email belum tersedia.',
      );
    }
    const existing = this.membershipInOrg(orgId, user.id);
    if (existing) return this.shapeMember(orgId, existing);

    const targetRoleId = roleId ? this.visibleRole(orgId, roleId).id : this.ownerRoleIdForMember(orgId);
    if (roleId) this.assertCanAssignRole(orgId, actor, roleId);

    const row = this.db
      .insert(userOrganizations)
      .values({
        id: randomToken(16),
        userId: user.id,
        organizationId: orgId,
        roleId: targetRoleId,
        disabled: false,
      })
      .returning()
      .get();
    return this.shapeMember(orgId, row);
  }

  private ownerRoleIdForMember(orgId: string): string | null {
    const member = this.db
      .select({ id: appRoles.id })
      .from(appRoles)
      .where(and(eq(appRoles.organizationId, orgId), eq(appRoles.key, 'member')))
      .get();
    if (member) return member.id;
    return (
      this.db
        .select({ id: appRoles.id })
        .from(appRoles)
        .where(and(isNull(appRoles.organizationId), eq(appRoles.key, 'member'), eq(appRoles.isSystem, true)))
        .get()?.id ?? null
    );
  }

  changeRole(orgId: string, actor: AuthUser, targetUserId: string, roleId: string) {
    const membership = this.membershipInOrg(orgId, targetUserId);
    if (!membership) throw new AppError(404, 'NOT_FOUND', 'Anggota tidak ditemukan.');
    const targetRole = this.visibleRole(orgId, roleId);
    this.assertCanAssignRole(orgId, actor, targetRole.id);

    const ownerId = this.ownerRoleId();
    if (membership.roleId === ownerId && targetRole.id !== ownerId && this.countOwners(orgId, ownerId) <= 1) {
      throw new AppError(409, 'CONFLICT', LAST_OWNER_MESSAGE);
    }

    this.db
      .update(userOrganizations)
      .set({ roleId: targetRole.id, updatedAt: new Date() })
      .where(and(eq(userOrganizations.id, membership.id), eq(userOrganizations.organizationId, orgId)))
      .run();
    return this.shapeMember(orgId, this.membershipInOrg(orgId, targetUserId)!);
  }

  setDisabled(orgId: string, targetUserId: string, disabled: boolean) {
    const membership = this.membershipInOrg(orgId, targetUserId);
    if (!membership) throw new AppError(404, 'NOT_FOUND', 'Anggota tidak ditemukan.');
    const ownerId = this.ownerRoleId();
    if (
      disabled &&
      membership.roleId === ownerId &&
      !(membership.disabled ?? false) &&
      this.countOwners(orgId, ownerId) <= 1
    ) {
      throw new AppError(409, 'CONFLICT', LAST_OWNER_MESSAGE);
    }
    this.db
      .update(userOrganizations)
      .set({ disabled, updatedAt: new Date() })
      .where(and(eq(userOrganizations.id, membership.id), eq(userOrganizations.organizationId, orgId)))
      .run();
    return this.shapeMember(orgId, this.membershipInOrg(orgId, targetUserId)!);
  }

  // ── Roles & permissions read ─────────────────────────────────

  listRoles(orgId: string) {
    const rows = this.db
      .select()
      .from(appRoles)
      .where(or(isNull(appRoles.organizationId), eq(appRoles.organizationId, orgId)))
      .orderBy(asc(appRoles.isSystem), asc(appRoles.createdAt))
      .all();
    return rows.map((role) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      description: role.description,
      isSystem: role.isSystem ?? false,
      permissions: this.rolePermissionKeys(role.id),
    }));
  }

  permissionsCatalog() {
    return this.db.select().from(permissions).orderBy(asc(permissions.resource), asc(permissions.action)).all();
  }

  rolePermissions(orgId: string, roleId: string) {
    const role = this.db.select().from(appRoles).where(eq(appRoles.id, roleId)).get();
    if (!role || (role.organizationId !== null && role.organizationId !== orgId)) {
      throw new AppError(404, 'NOT_FOUND', 'Peran tidak ditemukan.');
    }
    return {
      id: role.id,
      key: role.key,
      name: role.name,
      permissions: this.rolePermissionKeys(role.id),
    };
  }

  // ── Profile ──────────────────────────────────────────────────

  private shapeProfile(userId: string) {
    const row = this.db.select().from(userProfiles).where(eq(userProfiles.userId, userId)).get();
    return {
      userId,
      name: row?.name ?? null,
      lastName: row?.lastName ?? null,
      bio: row?.bio ?? null,
      avatarUrl: row?.avatarUrl ?? null,
      pictureId: row?.pictureId ?? null,
      timezone: row?.timezone ?? null,
      preferredLanguage: row?.preferredLanguage ?? null,
      createdAt: row?.createdAt.toISOString() ?? null,
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  }

  getProfile(userId: string) {
    return this.shapeProfile(userId);
  }

  updateProfile(userId: string, input: ProfileInput) {
    if (input.pictureId) {
      const orgIds = this.db
        .select({ organizationId: userOrganizations.organizationId })
        .from(userOrganizations)
        .where(eq(userOrganizations.userId, userId))
        .all()
        .map((r) => r.organizationId);
      if (orgIds.length === 0) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Foto profil tidak valid.');
      }
      const file = this.db
        .select({ id: files.id })
        .from(files)
        .where(and(eq(files.id, input.pictureId), isNull(files.deletedAt)))
        .get();
      if (!file || !orgIds.includes(
        this.db.select({ organizationId: files.organizationId }).from(files).where(eq(files.id, file.id)).get()!.organizationId,
      )) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Foto profil tidak valid.');
      }
    }
    const existing = this.db.select().from(userProfiles).where(eq(userProfiles.userId, userId)).get();
    if (existing) {
      this.db
        .update(userProfiles)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(userProfiles.userId, userId))
        .run();
    } else {
      this.db.insert(userProfiles).values({ userId, ...input }).run();
    }
    return this.shapeProfile(userId);
  }

  // ── Subscription status (cermin billingGuard) ────────────────

  subscriptionStatus(orgId: string) {
    const now = new Date();
    const org = this.db.select().from(organizations).where(eq(organizations.id, orgId)).get();
    const row = this.db
      .select()
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.organizationId, orgId),
          isNull(subscriptions.deletedAt),
          or(isNull(subscriptions.gracePeriodEnd), gt(subscriptions.gracePeriodEnd, now)),
        ),
      )
      .get();
    const activeTrial = Boolean(org?.allowTrial && org?.isTrailing);
    const billingEnabled = isBillingEnabled();
    const gateAllowsAccess = !billingEnabled || Boolean(row) || activeTrial;
    return {
      billingEnabled,
      gateAllowsAccess,
      active: Boolean(row),
      status: row ? 'active' : activeTrial ? 'trial' : 'none',
      subscription: row
        ? {
            id: row.id,
            tier: row.subscriptionTier,
            period: row.period,
            totalChannels: row.totalChannels,
            isLifetime: row.isLifetime ?? false,
            pendingTier: row.pendingTier,
            cancelAt: row.cancelAt?.toISOString() ?? null,
            gracePeriodEnd: row.gracePeriodEnd?.toISOString() ?? null,
            extraStorageGb: row.extraStorageGb,
            extraVideoExports: row.extraVideoExports,
            extraChannels: row.extraChannels,
            extraTeamMembers: row.extraTeamMembers,
            extraPosts: row.extraPosts,
            extraBrandKits: row.extraBrandKits,
            extraWebhooks: row.extraWebhooks,
            extraCompetitors: row.extraCompetitors,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
          }
        : null,
    };
  }
}
