import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import {
  federationGrants,
  files,
  oauthApps,
  oauthAuthorizations,
  organizations,
  type LocalDbClient,
} from '@penglaris/db';

/** `FEDERATION_AUDIENCE` (federation.service.ts:12). */
export const FEDERATION_AUDIENCE = 'penglaris-template-store';
const FEDERATION_CLIENT_NAME = 'Penglaris Template Store';

/**
 * Daftar aplikasi & grant federasi yang disetujui USER (phase 4ab). Port
 * `approved-apps.controller.ts:13-46`, `oauth.service.ts:314-321`,
 * `oauth.repository.ts:291-321`, `federation.service.ts:478-501`,
 * `federation.repository.ts:125-162`.
 *
 * Pemilik = `userId` dari konteks auth (BUKAN org; controller lama tidak
 * memakai `@GetOrgFromRequest`, `@RequirePermission`, maupun `@CheckPolicies`).
 * Revoke = set `revokedAt` (baris & kolom token tidak dihapus, mengikuti
 * semantics lama). Whitelist menjamin tidak ada `accessToken`, `refreshToken`,
 * `authorizationCode`, `codeChallenge`, `clientId`, atau `clientSecret`.
 */
export class ApprovedAppsService {
  constructor(private readonly db: LocalDbClient) {}

  /** `GET /user/approved-apps` — `revokedAt IS NULL` & `accessToken IS NOT NULL`. */
  listApps(userId: string) {
    const rows = this.db
      .select({
        id: oauthAuthorizations.id,
        scope: oauthAuthorizations.scope,
        createdAt: oauthAuthorizations.createdAt,
        appId: oauthApps.id,
        appName: oauthApps.name,
        appDescription: oauthApps.description,
        pictureId: oauthApps.pictureId,
        picturePath: files.path,
      })
      .from(oauthAuthorizations)
      .innerJoin(oauthApps, eq(oauthAuthorizations.oauthAppId, oauthApps.id))
      .leftJoin(files, eq(oauthApps.pictureId, files.id))
      .where(
        and(
          eq(oauthAuthorizations.userId, userId),
          isNull(oauthAuthorizations.revokedAt),
          isNotNull(oauthAuthorizations.accessToken),
        ),
      )
      .orderBy(desc(oauthAuthorizations.createdAt))
      .all();
    return rows.map((row) => ({
      id: row.id,
      oauthApp: {
        id: row.appId,
        name: row.appName,
        description: row.appDescription,
        picture: row.pictureId ? { id: row.pictureId, path: row.picturePath ?? null } : null,
      },
      scope: row.scope,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /** `DELETE /user/approved-apps/:id` — set `revokedAt` scoped user. */
  revokeApp(userId: string, id: string) {
    const result = this.db
      .update(oauthAuthorizations)
      .set({ revokedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(oauthAuthorizations.id, id),
          eq(oauthAuthorizations.userId, userId),
          isNull(oauthAuthorizations.revokedAt),
        ),
      )
      .returning({ id: oauthAuthorizations.id })
      .all();
    if (result.length === 0) throw new AppError(404, 'NOT_FOUND', 'Aplikasi tersetujui tidak ditemukan.');
    return { success: true };
  }

  /** `GET /user/approved-apps/federation` — grant Penglaris ID per user. */
  listFederation(userId: string) {
    const rows = this.db
      .select({
        id: federationGrants.id,
        scope: federationGrants.scope,
        createdAt: federationGrants.createdAt,
        orgId: organizations.id,
        orgName: organizations.name,
      })
      .from(federationGrants)
      .innerJoin(organizations, eq(federationGrants.organizationId, organizations.id))
      .where(
        and(
          eq(federationGrants.userId, userId),
          isNull(federationGrants.revokedAt),
          isNotNull(federationGrants.accessToken),
        ),
      )
      .orderBy(desc(federationGrants.createdAt))
      .all();
    return rows.map((row) => ({
      id: row.id,
      client: { name: FEDERATION_CLIENT_NAME, audience: FEDERATION_AUDIENCE },
      organization: { id: row.orgId, name: row.orgName },
      scope: row.scope,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /** `DELETE /user/approved-apps/federation/:id` — set `revokedAt` scoped user. */
  revokeFederation(userId: string, id: string) {
    const result = this.db
      .update(federationGrants)
      .set({ revokedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(federationGrants.id, id),
          eq(federationGrants.userId, userId),
          isNull(federationGrants.revokedAt),
        ),
      )
      .returning({ id: federationGrants.id })
      .all();
    if (result.length === 0) throw new AppError(404, 'NOT_FOUND', 'Grant federasi tidak ditemukan.');
    return { success: true };
  }
}
