import { index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import {
  booleanColumn,
  createId,
  createdAtColumn,
  jsonColumn,
  timestampMs,
  updatedAtColumn,
} from './_shared';
import { organizations, users } from './identity';

export const notifications = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    type: text('type').notNull().default('general'),
    title: text('title'),
    content: text('content').notNull(),
    link: text('link'),
    metadata: jsonColumn<Record<string, unknown>>('metadata'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    deletedAt: timestampMs('deleted_at'),
  },
  (table) => [
    index('notifications_org_created_at_idx').on(table.organizationId, table.createdAt),
    index('notifications_org_type_idx').on(table.organizationId, table.type),
    index('notifications_deleted_at_idx').on(table.deletedAt),
  ],
);

export const notificationReads = sqliteTable(
  'notification_reads',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    notificationId: text('notification_id')
      .notNull()
      .references(() => notifications.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('notification_reads_notification_id_user_id_key').on(
      table.notificationId,
      table.userId,
    ),
    index('notification_reads_user_read_at_idx').on(table.userId, table.readAt),
  ],
);

/** 10 kategori notifikasi dipertahankan dalam JSON `categories`. */
export const notificationPreferences = sqliteTable(
  'notification_preferences',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    userId: text('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    masters: jsonColumn<Record<string, boolean>>('masters')
      .notNull()
      .default({ email: true, push: true, inApp: true }),
    categories: jsonColumn<Record<string, Record<string, boolean>>>('categories')
      .notNull()
      .default({
        post_published: { email: true, push: false, inApp: true },
        post_failed: { email: true, push: true, inApp: true },
        channels: { email: true, push: true, inApp: true },
        comments: { email: true, push: false, inApp: true },
        budget: { email: true, push: false, inApp: true },
        media: { email: false, push: false, inApp: true },
        announcements: { email: true, push: false, inApp: true },
        streak: { email: true, push: false, inApp: true },
      }),
    digestFrequency: text('digest_frequency').notNull().default('instant'),
  },
  (table) => [index('notification_preferences_user_id_idx').on(table.userId)],
);

export const notificationDigestQueue = sqliteTable(
  'notification_digest_queue',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    html: text('html'),
    category: text('category').notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('notification_digest_queue_user_created_at_idx').on(table.userId, table.createdAt),
    index('notification_digest_queue_org_created_at_idx').on(table.organizationId, table.createdAt),
  ],
);

export const pushTokens = sqliteTable(
  'push_tokens',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    platform: text('platform').notNull(),
    deviceName: text('device_name'),
    active: booleanColumn('active', true),
    lastUsedAt: createdAtColumn(),
    createdAt: createdAtColumn(),
  },
  (table) => [index('push_tokens_user_active_idx').on(table.userId, table.active)],
);

export const emailLogs = sqliteTable(
  'email_logs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    provider: text('provider').notNull(),
    toAddress: text('to_address').notNull(),
    fromAddress: text('from_address').notNull(),
    subject: text('subject').notNull(),
    replyTo: text('reply_to'),
    providerMessageId: text('provider_message_id'),
    status: text('status').notNull().default('queued'),
    error: text('error'),
    organizationId: text('organization_id'),
    campaignId: text('campaign_id'),
    sentAt: createdAtColumn(),
    deliveredAt: timestampMs('delivered_at'),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('email_logs_campaign_to_address_key').on(table.campaignId, table.toAddress),
    index('email_logs_provider_message_id_idx').on(table.provider, table.providerMessageId),
    index('email_logs_sent_at_idx').on(table.sentAt),
    index('email_logs_status_idx').on(table.status),
    index('email_logs_campaign_status_idx').on(table.campaignId, table.status),
  ],
);
