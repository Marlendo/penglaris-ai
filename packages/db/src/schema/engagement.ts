import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import {
  booleanColumn,
  createId,
  createdAtColumn,
  jsonColumn,
  timestampMs,
  updatedAtColumn,
} from './_shared';
import { organizations, users } from './identity';
import { integrations } from './channels';
import { posts } from './scheduling';
import { files } from './media';

export const comments = sqliteTable(
  'comments',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    content: text('content').notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    postId: text('post_id')
      .notNull()
      .references(() => posts.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    deletedAt: timestampMs('deleted_at'),
  },
  (table) => [
    index('comments_created_at_idx').on(table.createdAt),
    index('comments_organization_id_idx').on(table.organizationId),
    index('comments_user_id_idx').on(table.userId),
    index('comments_post_id_idx').on(table.postId),
    index('comments_deleted_at_idx').on(table.deletedAt),
  ],
);

export const socialComments = sqliteTable(
  'social_comments',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    integrationId: text('integration_id')
      .notNull()
      .references(() => integrations.id, { onDelete: 'cascade' }),
    platformCommentId: text('platform_comment_id').notNull(),
    parentPlatformCommentId: text('parent_platform_comment_id'),
    authorId: text('author_id').notNull(),
    authorName: text('author_name').notNull(),
    authorUsername: text('author_username'),
    authorPicture: text('author_picture'),
    content: text('content').notNull(),
    likeCount: integer('like_count').notNull().default(0),
    replyCount: integer('reply_count').notNull().default(0),
    likedByMe: booleanColumn('liked_by_me'),
    isOwn: booleanColumn('is_own'),
    platformCreatedAt: timestampMs('platform_created_at').notNull(),
    raw: text('raw'),
    status: text('status').default('needs_reply'),
    sentiment: text('sentiment'),
    priority: text('priority'),
    sentimentConfidence: real('sentiment_confidence'),
    assigneeId: text('assignee_id').references(() => users.id),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    deletedAt: timestampMs('deleted_at'),
  },
  (table) => [
    uniqueIndex('social_comments_integration_platform_comment_key').on(
      table.integrationId,
      table.platformCommentId,
    ),
    index('social_comments_post_id_idx').on(table.postId),
    index('social_comments_org_post_idx').on(table.organizationId, table.postId),
    index('social_comments_parent_platform_comment_id_idx').on(table.parentPlatformCommentId),
    index('social_comments_platform_created_at_idx').on(table.platformCreatedAt),
    index('social_comments_deleted_at_idx').on(table.deletedAt),
    index('social_comments_post_deleted_own_created_idx').on(
      table.postId,
      table.deletedAt,
      table.isOwn,
      table.platformCreatedAt,
    ),
    index('social_comments_status_idx').on(table.status),
    index('social_comments_assignee_id_idx').on(table.assigneeId),
    index('social_comments_org_platform_created_at_idx').on(
      table.organizationId,
      table.platformCreatedAt,
    ),
    index('social_comments_author_id_idx').on(table.authorId),
    index('social_comments_org_sentiment_idx').on(table.organizationId, table.sentiment),
    index('social_comments_org_priority_idx').on(table.organizationId, table.priority),
  ],
);

export const postCommentReads = sqliteTable(
  'post_comment_reads',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    lastReadAt: timestampMs('last_read_at').notNull(),
    lastReadCount: integer('last_read_count').notNull().default(0),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('post_comment_reads_user_id_post_id_key').on(table.userId, table.postId),
    index('post_comment_reads_post_id_idx').on(table.postId),
    index('post_comment_reads_user_id_idx').on(table.userId),
  ],
);

export const signatures = sqliteTable(
  'signatures',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name'),
    content: text('content').notNull(),
    autoAdd: booleanColumn('auto_add'),
    channels: jsonColumn<string[]>('channels').notNull().default([]),
    usageCount: integer('usage_count').notNull().default(0),
    pictureId: text('picture_id').references(() => files.id),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    deletedAt: timestampMs('deleted_at'),
  },
  (table) => [
    index('signatures_created_at_idx').on(table.createdAt),
    index('signatures_organization_id_idx').on(table.organizationId),
    index('signatures_deleted_at_idx').on(table.deletedAt),
  ],
);
