import { and, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { userOrganizations } from '@penglaris/db';
import { parseCookies, SHOW_ORG_COOKIE } from './cookies';
import type { AppContext } from './context';

/**
 * Org selalu diturunkan dari keanggotaan yang terverifikasi, bukan dari input
 * client mentah (anti-IDOR). Kandidat header/cookie hanya memilih di antara
 * org yang memang dimiliki user yang terautentikasi.
 */
export async function resolveOrgContext(c: AppContext, db: LocalDbClient): Promise<string> {
  const userId = c.get('user')?.id;
  if (!userId) {
    throw new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki izin untuk melakukan tindakan ini.');
  }

  const requested =
    c.req.header('X-Org-Id') ??
    c.req.header('showorg') ??
    parseCookies(c.req.header('Cookie'))[SHOW_ORG_COOKIE];

  if (requested) {
    const membership = db
      .select({ organizationId: userOrganizations.organizationId })
      .from(userOrganizations)
      .where(
        and(
          eq(userOrganizations.userId, userId),
          eq(userOrganizations.organizationId, requested),
          eq(userOrganizations.disabled, false),
        ),
      )
      .get();
    if (!membership) {
      throw new AppError(403, 'FORBIDDEN', 'Anda tidak memiliki akses ke organisasi ini.');
    }
    c.set('orgId', membership.organizationId);
    return membership.organizationId;
  }

  const first = db
    .select({ organizationId: userOrganizations.organizationId })
    .from(userOrganizations)
    .where(and(eq(userOrganizations.userId, userId), eq(userOrganizations.disabled, false)))
    .get();

  if (!first) {
    throw new AppError(403, 'FORBIDDEN', 'Anda belum menjadi anggota organisasi aktif.');
  }
  c.set('orgId', first.organizationId);
  return first.organizationId;
}
