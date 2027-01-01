import { and, eq, isNull } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { subscriptions } from '@penglaris/db';
import { isBillingEnabled } from './config';

/** `pricing.ts:215,235` — byo_storage: true hanya pada TEAM & AGENCY. */
const BYO_STORAGE_TIERS = new Set(['TEAM', 'AGENCY']);

/**
 * Padanan `PermissionsService.check(..., [Create, Sections.BYO_STORAGE])`
 * (permissions.service.ts:274-277, storage.controller.ts:41-52,68-72,86-93):
 * billing matis → diizinkan; grace lapsed → turun ke baseline → ditolak.
 */
export function isByoStorageEntitled(db: LocalDbClient, orgId: string): boolean {
  if (!isBillingEnabled()) return true;
  const sub = db
    .select({ subscriptionTier: subscriptions.subscriptionTier, gracePeriodEnd: subscriptions.gracePeriodEnd })
    .from(subscriptions)
    .where(and(eq(subscriptions.organizationId, orgId), isNull(subscriptions.deletedAt)))
    .get();
  const graceLapsed =
    !!sub?.gracePeriodEnd && sub.gracePeriodEnd.getTime() < Date.now();
  return !graceLapsed && BYO_STORAGE_TIERS.has(sub?.subscriptionTier ?? 'STARTER');
}
