import { and, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { organizations, userOrganizations, seedRbacCatalog } from '@penglaris/db';
import { randomToken } from '../lib/crypto';

export class OrganizationService {
  constructor(private readonly db: LocalDbClient) {}

  /** Menjamin katalog RBAC (90 permission + 5 peran sistem) tersedia. */
  private ensureCatalog() {
    return seedRbacCatalog(this.db);
  }

  create(userId: string, name: string) {
    const { systemRoleIds } = this.ensureCatalog();
    const ownerRoleId = systemRoleIds.get('owner');
    if (!ownerRoleId) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Terjadi kesalahan pada server. Silakan coba lagi nanti.');
    }

    const id = randomToken(16);
    this.db.insert(organizations).values({ id, name }).run();
    this.db
      .insert(userOrganizations)
      .values({ id: randomToken(16), userId, organizationId: id, roleId: ownerRoleId })
      .run();

    return { id, name, role: 'owner' };
  }

  list(userId: string) {
    return this.db
      .select({ id: organizations.id, name: organizations.name, shortlink: organizations.shortlink })
      .from(userOrganizations)
      .innerJoin(organizations, eq(userOrganizations.organizationId, organizations.id))
      .where(and(eq(userOrganizations.userId, userId), eq(userOrganizations.disabled, false)))
      .all();
  }

  /** Anti-IDOR: selalu filter melalui keanggotaan user terautentikasi. */
  getForMember(userId: string, organizationId: string) {
    const row = this.db
      .select({ id: organizations.id, name: organizations.name })
      .from(userOrganizations)
      .innerJoin(organizations, eq(userOrganizations.organizationId, organizations.id))
      .where(
        and(
          eq(userOrganizations.userId, userId),
          eq(userOrganizations.organizationId, organizationId),
          eq(userOrganizations.disabled, false),
        ),
      )
      .get();
    if (!row) {
      throw new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki akses ke organisasi ini.');
    }
    return row;
  }
}
