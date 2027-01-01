import { and, desc, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import { appRoles, orgPortabilityJobs, userOrganizations, type LocalDbClient } from '@penglaris/db';

type JobRow = typeof orgPortabilityJobs.$inferSelect;

/**
 * Whitelist `_publicJob` (org-portability.service.ts:82-93) diperketat:
 * `progress` sengaja TIDAK dikembalikan karena memuat `keyWrap` (kunci arsip
 * terbungkus passphrase); `spoolPath`, `archiveKeyCiphertext`, `ownerId`,
 * `organizationId` juga tidak pernah dikirim. `archiveSha256` adalah checksum
 * integritas publik yang dipakai FE.
 */
function publicJob(row: JobRow) {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    archiveSha256: row.archiveSha256,
    expiresAt: row.expiresAt.toISOString(),
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Read-only export jobs untuk halaman `/settings/data` (phase 4ac, parsial).
 * Port `org-portability.controller.ts:35-48`,
 * `org-portability.service.ts:82-93,120-131`,
 * `org-portability.repository.ts:16-26,50-62`.
 *
 * Pemilik = org + owner role (`isOwner`); gate RBAC tambahan
 * `@RequirePermission('organization','manage')` pada controller. Tidak ada
 * pembuatan arsip, token download, atau penghapusan data/akun di phase ini.
 */
export class OrgPortabilityReadService {
  constructor(private readonly db: LocalDbClient) {}

  /** `isOwner` (org-portability.repository.ts:16-26). */
  assertOwner(orgId: string, userId: string): void {
    const row = this.db
      .select({ id: userOrganizations.id })
      .from(userOrganizations)
      .innerJoin(appRoles, eq(userOrganizations.roleId, appRoles.id))
      .where(
        and(
          eq(userOrganizations.organizationId, orgId),
          eq(userOrganizations.userId, userId),
          eq(userOrganizations.disabled, false),
          eq(appRoles.key, 'owner'),
          eq(appRoles.isSystem, true),
        ),
      )
      .get();
    if (!row) throw new AppError(403, 'FORBIDDEN', 'Hanya pemilik organisasi yang dapat melihat ekspor organisasi.');
  }

  /** `GET /org-portability/jobs` — `(organizationId, ownerId)`, `createdAt desc`, `take 50`. */
  listJobs(orgId: string, userId: string) {
    this.assertOwner(orgId, userId);
    return this.db
      .select()
      .from(orgPortabilityJobs)
      .where(
        and(
          eq(orgPortabilityJobs.organizationId, orgId),
          eq(orgPortabilityJobs.ownerId, userId),
        ),
      )
      .orderBy(desc(orgPortabilityJobs.createdAt))
      .limit(50)
      .all()
      .map(publicJob);
  }

  /** `GET /org-portability/jobs/:id` — 404 bila bukan milik (org, owner). */
  getJob(orgId: string, userId: string, id: string) {
    this.assertOwner(orgId, userId);
    const row = this.db
      .select()
      .from(orgPortabilityJobs)
      .where(
        and(
          eq(orgPortabilityJobs.id, id),
          eq(orgPortabilityJobs.organizationId, orgId),
          eq(orgPortabilityJobs.ownerId, userId),
        ),
      )
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Ekspor organisasi tidak ditemukan.');
    return publicJob(row);
  }
}
