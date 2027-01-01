import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { SUBSCRIPTION_TIERS, type SubscriptionTier } from './enums';
import {
  booleanColumn,
  createId,
  createdAtColumn,
  enumCheck,
  jsonColumn,
  timestampMs,
  updatedAtColumn,
} from './_shared';
import { organizations } from './identity';

export const credits = sqliteTable(
  'credits',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    credits: integer('credits').notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    type: text('type').notNull().default('ai_images'),
  },
  (table) => [
    index('credits_organization_id_idx').on(table.organizationId),
    index('credits_created_at_idx').on(table.createdAt),
  ],
);

export const subscriptions = sqliteTable(
  'subscriptions',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .unique()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    subscriptionTier: text('subscription_tier', { enum: SUBSCRIPTION_TIERS }).notNull(),
    identifier: text('identifier'),
    cancelAt: timestampMs('cancel_at'),
    period: text('period').notNull().default('MONTHLY'),
    totalChannels: integer('total_channels').notNull(),
    isLifetime: booleanColumn('is_lifetime'),
    gracePeriodEnd: timestampMs('grace_period_end'),
    extraStorageGb: integer('extra_storage_gb').notNull().default(0),
    extraVideoExports: integer('extra_video_exports').notNull().default(0),
    extraChannels: integer('extra_channels').notNull().default(0),
    extraTeamMembers: integer('extra_team_members').notNull().default(0),
    extraPosts: integer('extra_posts').notNull().default(0),
    extraBrandKits: integer('extra_brand_kits').notNull().default(0),
    extraWebhooks: integer('extra_webhooks').notNull().default(0),
    extraCompetitors: integer('extra_competitors').notNull().default(0),
    limitOverrides: jsonColumn<Record<string, unknown>>('limit_overrides'),
    pendingTier: text('pending_tier', { enum: SUBSCRIPTION_TIERS }),
    provider: text('provider').notNull().default('stripe'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    deletedAt: timestampMs('deleted_at'),
  },
  (table) => [
    enumCheck('subscriptions_subscription_tier_check', table.subscriptionTier, SUBSCRIPTION_TIERS),
    enumCheck('subscriptions_pending_tier_check', table.pendingTier, SUBSCRIPTION_TIERS, true),
    index('subscriptions_organization_id_idx').on(table.organizationId),
    index('subscriptions_deleted_at_idx').on(table.deletedAt),
  ],
);

/** `@@map("StripeEvent")` dipertahankan: id adalah vendor event id mentah. */
export const paymentEvents = sqliteTable('StripeEvent', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  provider: text('provider').notNull().default('stripe'),
  processedAt: createdAtColumn(),
});

export type SubscriptionRow = typeof subscriptions.$inferSelect;
export type SubscriptionTierValue = SubscriptionTier;
