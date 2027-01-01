import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import {
  CAMPAIGN_ENTITY_TYPES,
  CREATION_METHODS,
  POST_STATES,
  type CreationMethod,
  type PostState,
} from './enums';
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
import { integrations } from './channels';
import { aiBrandProfiles } from './media';

export const posts = sqliteTable(
  'posts',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    state: text('state', { enum: POST_STATES }).notNull().default('QUEUE'),
    publishDate: timestampMs('publish_date').notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    integrationId: text('integration_id')
      .notNull()
      .references(() => integrations.id),
    content: text('content').notNull(),
    delay: integer('delay').notNull().default(0),
    group: text('group').notNull(),
    title: text('title'),
    description: text('description'),
    parentPostId: text('parent_post_id').references((): AnySQLiteColumn => posts.id),
    releaseId: text('release_id'),
    releaseURL: text('release_url'),
    settings: text('settings'),
    image: text('image'),
    creationMethod: text('creation_method', { enum: CREATION_METHODS })
      .notNull()
      .default('UNKNOWN'),
    intervalInDays: integer('interval_in_days'),
    error: text('error'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    deletedAt: timestampMs('deleted_at'),
    lastViews: real('last_views'),
    lastLikes: real('last_likes'),
    lastComments: real('last_comments'),
    commentCount: integer('comment_count').notNull().default(0),
    campaignId: text('campaign_id').references(() => campaigns.id),
    approvalStatus: text('approval_status'),
    approvedById: text('approved_by_id'),
    approvedAt: timestampMs('approved_at'),
    createdById: text('created_by_id'),
    brandId: text('brand_id').references(() => aiBrandProfiles.id),
  },
  (table) => [
    enumCheck('posts_state_check', table.state, POST_STATES),
    enumCheck('posts_creation_method_check', table.creationMethod, CREATION_METHODS),
    index('posts_group_idx').on(table.group),
    index('posts_deleted_at_idx').on(table.deletedAt),
    index('posts_publish_date_idx').on(table.publishDate),
    index('posts_state_idx').on(table.state),
    index('posts_organization_id_idx').on(table.organizationId),
    index('posts_parent_post_id_idx').on(table.parentPostId),
    index('posts_campaign_id_idx').on(table.campaignId),
    index('posts_interval_in_days_idx').on(table.intervalInDays),
    index('posts_creation_method_idx').on(table.creationMethod),
    index('posts_created_at_idx').on(table.createdAt),
    index('posts_updated_at_idx').on(table.updatedAt),
    index('posts_release_url_idx').on(table.releaseURL),
    index('posts_integration_id_idx').on(table.integrationId),
    index('posts_comment_count_idx').on(table.commentCount),
    index('posts_org_state_publish_date_idx').on(table.organizationId, table.state, table.publishDate),
    index('posts_release_id_idx').on(table.releaseId),
    index('posts_approved_by_id_idx').on(table.approvedById),
    index('posts_created_by_id_idx').on(table.createdById),
    index('posts_brand_id_idx').on(table.brandId),
  ],
);

export const tags = sqliteTable(
  'tags',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    name: text('name').notNull(),
    color: text('color').notNull(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    deletedAt: timestampMs('deleted_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('tags_org_id_idx').on(table.orgId),
    index('tags_deleted_at_idx').on(table.deletedAt),
  ],
);

export const tagsPosts = sqliteTable(
  'tags_posts',
  {
    postId: text('post_id')
      .notNull()
      .references(() => posts.id),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [primaryKey({ columns: [table.postId, table.tagId] })],
);

export const sets = sqliteTable(
  'sets',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    content: text('content').notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [index('sets_organization_id_idx').on(table.organizationId)],
);

export const autoPosts = sqliteTable(
  'auto_posts',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    content: text('content'),
    onSlot: booleanColumn('on_slot'),
    syncLast: booleanColumn('sync_last'),
    url: text('url').notNull(),
    lastUrl: text('last_url').notNull(),
    active: booleanColumn('active'),
    addPicture: booleanColumn('add_picture'),
    generateContent: booleanColumn('generate_content'),
    integrations: text('integrations').notNull(),
    deletedAt: timestampMs('deleted_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('auto_posts_deleted_at_idx').on(table.deletedAt),
    index('auto_posts_organization_id_idx').on(table.organizationId),
  ],
);

export const plugs = sqliteTable(
  'plugs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    plugFunction: text('plug_function').notNull(),
    data: text('data').notNull(),
    integrationId: text('integration_id')
      .notNull()
      .references(() => integrations.id),
    activated: booleanColumn('activated', true),
  },
  (table) => [
    uniqueIndex('plugs_plug_function_integration_id_key').on(table.plugFunction, table.integrationId),
    index('plugs_organization_id_idx').on(table.organizationId),
  ],
);

export const mentions = sqliteTable(
  'mentions',
  {
    name: text('name').notNull(),
    username: text('username').notNull(),
    platform: text('platform').notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    image: text('image').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.name, table.username, table.platform, table.image] }),
    index('mentions_created_at_idx').on(table.createdAt),
  ],
);

export const errors = sqliteTable(
  'errors',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    message: text('message').notNull(),
    platform: text('platform').notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    postId: text('post_id')
      .notNull()
      .references(() => posts.id),
    body: text('body').notNull().default('{}'),
  },
  (table) => [
    index('errors_organization_id_idx').on(table.organizationId),
    index('errors_created_at_idx').on(table.createdAt),
    index('errors_post_id_idx').on(table.postId),
  ],
);

export const watchedAccounts = sqliteTable(
  'watched_accounts',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    handle: text('handle').notNull(),
    displayName: text('display_name'),
    enabled: booleanColumn('enabled', true),
    lastError: text('last_error'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    deletedAt: timestampMs('deleted_at'),
  },
  (table) => [
    uniqueIndex('watched_accounts_org_provider_handle_key').on(
      table.organizationId,
      table.provider,
      table.handle,
    ),
    index('watched_accounts_organization_id_idx').on(table.organizationId),
    index('watched_accounts_deleted_at_idx').on(table.deletedAt),
  ],
);

export const watchedAccountMetrics = sqliteTable(
  'watched_account_metrics',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    watchedAccountId: text('watched_account_id')
      .notNull()
      .references(() => watchedAccounts.id, { onDelete: 'cascade' }),
    metric: text('metric').notNull(),
    value: real('value').notNull(),
    capturedAt: createdAtColumn(),
  },
  (table) => [
    index('watched_account_metrics_account_metric_captured_idx').on(
      table.watchedAccountId,
      table.metric,
      table.capturedAt,
    ),
  ],
);

export const campaigns = sqliteTable(
  'campaigns',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color'),
    description: text('description'),
    startDate: timestampMs('start_date'),
    endDate: timestampMs('end_date'),
    archived: booleanColumn('archived'),
    createdById: text('created_by_id'),
    client: text('client'),
    project: text('project'),
    tags: jsonColumn<string[]>('tags'),
    goals: jsonColumn<Array<{ metric: string; target: number }>>('goals'),
    shareToken: text('share_token').unique(),
    shareEnabled: booleanColumn('share_enabled'),
    utmEnabled: booleanColumn('utm_enabled'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    deletedAt: timestampMs('deleted_at'),
  },
  (table) => [
    index('campaigns_organization_id_idx').on(table.organizationId),
    index('campaigns_deleted_at_idx').on(table.deletedAt),
    index('campaigns_created_by_id_idx').on(table.createdById),
  ],
);

export const campaignNotes = sqliteTable(
  'campaign_notes',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').notNull(),
    createdById: text('created_by_id').notNull(),
    parentId: text('parent_id').references((): AnySQLiteColumn => campaignNotes.id, {
      onDelete: 'cascade',
    }),
    content: text('content').notNull(),
    mentions: jsonColumn<string[]>('mentions'),
    pinned: booleanColumn('pinned'),
    resolvedAt: timestampMs('resolved_at'),
    resolvedById: text('resolved_by_id'),
    editedAt: timestampMs('edited_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    deletedAt: timestampMs('deleted_at'),
  },
  (table) => [
    index('campaign_notes_campaign_deleted_at_idx').on(table.campaignId, table.deletedAt),
    index('campaign_notes_organization_id_idx').on(table.organizationId),
    index('campaign_notes_parent_id_idx').on(table.parentId),
    index('campaign_notes_created_by_id_idx').on(table.createdById),
    index('campaign_notes_resolved_by_id_idx').on(table.resolvedById),
  ],
);

export const campaignNoteReactions = sqliteTable(
  'campaign_note_reactions',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    noteId: text('note_id')
      .notNull()
      .references(() => campaignNotes.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    emoji: text('emoji').notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('campaign_note_reactions_note_user_emoji_key').on(
      table.noteId,
      table.userId,
      table.emoji,
    ),
    index('campaign_note_reactions_note_id_idx').on(table.noteId),
  ],
);

export const campaignItems = sqliteTable(
  'campaign_items',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id),
    organizationId: text('organization_id').notNull(),
    entityType: text('entity_type', { enum: CAMPAIGN_ENTITY_TYPES }).notNull(),
    entityId: text('entity_id').notNull(),
    createdById: text('created_by_id'),
    createdAt: createdAtColumn(),
  },
  (table) => [
    enumCheck('campaign_items_entity_type_check', table.entityType, CAMPAIGN_ENTITY_TYPES),
    uniqueIndex('campaign_items_campaign_entity_key').on(
      table.campaignId,
      table.entityType,
      table.entityId,
    ),
    index('campaign_items_org_entity_idx').on(table.organizationId, table.entityType, table.entityId),
    index('campaign_items_campaign_entity_type_idx').on(table.campaignId, table.entityType),
  ],
);

export type PostStateValue = PostState;
export type CreationMethodValue = CreationMethod;
