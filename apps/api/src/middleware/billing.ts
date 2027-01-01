import { createMiddleware } from 'hono/factory';
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { credits, organizations, subscriptions } from '@penglaris/db';
import { isBillingEnabled } from '../lib/config';
import { effectiveBrandKits } from '../lib/brand-quota';
import type { AppEnv } from '../lib/context';
import { resolveOrgContext } from '../lib/org-context';

const PAYMENT_MESSAGE = 'Langganan aktif diperlukan untuk memakai fitur ini.';

/**
 * Billing gate → 402 (PoliciesGuard/permissions.service.ts:141-167).
 * Ortogonal terhadap RBAC: `isSuperAdmin` TIDAK melewati gate ini.
 */
export function billingGuard(db: LocalDbClient, options: { creditType?: string } = {}) {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (!isBillingEnabled()) return next();

    const orgId = c.get('orgId') ?? (await resolveOrgContext(c, db));

    const org = db.select().from(organizations).where(eq(organizations.id, orgId)).get();
    const now = new Date();

    const activeSubscription = db
      .select({ id: subscriptions.id })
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
    if (!activeSubscription && !activeTrial) {
      throw new AppError(402, 'PAYMENT_REQUIRED', PAYMENT_MESSAGE);
    }

    if (options.creditType) {
      const balance = db
        .select({ total: sql<number>`coalesce(sum(${credits.credits}), 0)` })
        .from(credits)
        .where(and(eq(credits.organizationId, orgId), eq(credits.type, options.creditType)))
        .get();
      if (!balance || Number(balance.total) <= 0) {
        throw new AppError(402, 'PAYMENT_REQUIRED', PAYMENT_MESSAGE);
      }
    }

    await next();
  });
}

/**
 * `@CheckPolicies([action, Sections.BRANDS])` (permissions.service.ts:247-256):
 * read/update/delete butuh kuota brand_kits > 0; create butuh jumlah brand
 * saat ini < brand_kits. Ortogonal terhadap RBAC; isSuperAdmin tidak bypass.
 */
export function brandKitGuard(
  db: LocalDbClient,
  action: 'read' | 'create' | 'update' | 'delete',
  countBrands: (orgId: string) => number,
) {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (!isBillingEnabled()) return next();
    const orgId = c.get('orgId') ?? (await resolveOrgContext(c, db));
    const quota = effectiveBrandKits(db, orgId);
    const allowed = action === 'create' ? countBrands(orgId) < quota : quota > 0;
    if (!allowed) {
      throw new AppError(402, 'PAYMENT_REQUIRED', PAYMENT_MESSAGE);
    }
    await next();
  });
}
