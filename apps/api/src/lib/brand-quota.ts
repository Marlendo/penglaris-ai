import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { subscriptions } from '@penglaris/db';
import { isBillingEnabled } from './config';

/** Port `pricing.ts:166-240` brand_kits per tier + `SELF_HOST_PLAN = 'AGENCY'` (:25). */
const BASE_BRAND_KITS: Record<string, number> = {
  STARTER: 0,
  PRO: 2,
  TEAM: 10,
  AGENCY: 1_000_000,
};

/**
 * Effective brand_kits: base plan + extraBrandKits, dengan limitOverrides menang
 * terakhir (effective.limits.ts:39-69). Billing matis → AGENCY (self-host).
 */
export function effectiveBrandKits(db: LocalDbClient, orgId: string): number {
  if (!isBillingEnabled()) return BASE_BRAND_KITS.AGENCY;
  const sub = db
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.organizationId, orgId), isNull(subscriptions.deletedAt)))
    .get();
  const graceLapsed =
    !!sub?.gracePeriodEnd && sub.gracePeriodEnd.getTime() < Date.now();
  const effective = graceLapsed ? null : sub;
  let quota = BASE_BRAND_KITS[effective?.subscriptionTier ?? 'STARTER'] ?? 0;
  if (effective) quota += Number(effective.extraBrandKits ?? 0);
  const overrides = effective?.limitOverrides;
  if (overrides && typeof overrides === 'object' && !Array.isArray(overrides)) {
    const value = (overrides as Record<string, unknown>).brand_kits;
    if (typeof value === 'number' && Number.isFinite(value)) quota = value;
  }
  return Math.max(0, quota);
}
