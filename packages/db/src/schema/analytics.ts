import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import {
  booleanColumn,
  createId,
  createdAtColumn,
  jsonColumn,
  timestampMs,
  updatedAtColumn,
} from './_shared';
import { organizations } from './identity';
import { integrations } from './channels';
import { posts } from './scheduling';

export const analyticsSnapshots = sqliteTable(
  'analytics_snapshots',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id').notNull(),
    integrationId: text('integration_id')
      .notNull()
      .references(() => integrations.id, { onDelete: 'cascade' }),
    metric: text('metric').notNull(),
    value: real('value').notNull(),
    date: integer('date', { mode: 'timestamp_ms' }).notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('analytics_snapshots_integration_metric_date_key').on(
      table.integrationId,
      table.metric,
      table.date,
    ),
    index('analytics_snapshots_org_integration_date_idx').on(
      table.organizationId,
      table.integrationId,
      table.date,
    ),
    index('analytics_snapshots_org_metric_date_idx').on(table.organizationId, table.metric, table.date),
  ],
);

export const postAnalyticsSnapshots = sqliteTable(
  'post_analytics_snapshots',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id').notNull(),
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    integrationId: text('integration_id')
      .notNull()
      .references(() => integrations.id, { onDelete: 'cascade' }),
    metric: text('metric').notNull(),
    value: real('value').notNull(),
    date: integer('date', { mode: 'timestamp_ms' }).notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('post_analytics_snapshots_post_metric_date_key').on(
      table.postId,
      table.metric,
      table.date,
    ),
    index('post_analytics_snapshots_org_post_date_idx').on(
      table.organizationId,
      table.postId,
      table.date,
    ),
    index('post_analytics_snapshots_integration_date_idx').on(table.integrationId, table.date),
    index('post_analytics_snapshots_org_integration_date_idx').on(
      table.organizationId,
      table.integrationId,
      table.date,
    ),
  ],
);

export const analyticsAnomalies = sqliteTable(
  'analytics_anomalies',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id').notNull(),
    integrationId: text('integration_id')
      .notNull()
      .references(() => integrations.id, { onDelete: 'cascade' }),
    metric: text('metric').notNull(),
    date: integer('date', { mode: 'timestamp_ms' }).notNull(),
    value: real('value').notNull(),
    baseline: real('baseline').notNull(),
    deviation: real('deviation').notNull(),
    direction: text('direction').notNull(),
    topPostId: text('top_post_id'),
    ruleId: text('rule_id'),
    notifiedAt: timestampMs('notified_at'),
    dismissedAt: timestampMs('dismissed_at'),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('analytics_anomalies_integration_metric_date_key').on(
      table.integrationId,
      table.metric,
      table.date,
    ),
    index('analytics_anomalies_org_created_at_idx').on(table.organizationId, table.createdAt),
    index('analytics_anomalies_rule_id_idx').on(table.ruleId),
  ],
);

export const analyticsAlertRules = sqliteTable(
  'analytics_alert_rules',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id').notNull(),
    integrationId: text('integration_id').references(() => integrations.id, {
      onDelete: 'cascade',
    }),
    metric: text('metric').notNull(),
    comparator: text('comparator').notNull(),
    threshold: real('threshold').notNull(),
    direction: text('direction').notNull().default('up'),
    enabled: booleanColumn('enabled', true),
    lastFiredAt: timestampMs('last_fired_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('analytics_alert_rules_org_enabled_idx').on(table.organizationId, table.enabled),
    index('analytics_alert_rules_integration_id_idx').on(table.integrationId),
  ],
);

export const analyticsShares = sqliteTable(
  'analytics_shares',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .unique()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    enabled: booleanColumn('enabled'),
    config: jsonColumn<{ integrations?: string[]; rangePreset?: string }>('config'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [index('analytics_shares_organization_id_idx').on(table.organizationId)],
);

export const popularPosts = sqliteTable('popular_posts', {
  id: text('id').primaryKey().$defaultFn(createId),
  category: text('category').notNull(),
  topic: text('topic').notNull(),
  content: text('content').notNull(),
  hook: text('hook').notNull(),
  createdAt: createdAtColumn(),
  updatedAt: updatedAtColumn(),
});
