import { index, integer, real, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { STORAGE_PROVIDER_TYPES, type StorageProviderType } from './enums';
import {
  booleanColumn,
  createId,
  createdAtColumn,
  enumCheck,
  jsonColumn,
  timestampMs,
  updatedAtColumn,
} from './_shared';
import { organizations, users } from './identity';
import { campaigns } from './scheduling';

export const fileFolders = sqliteTable(
  'file_folders',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => fileFolders.id),
    name: text('name').notNull(),
    description: text('description'),
    tags: jsonColumn<string[]>('tags'),
    color: text('color'),
    storageProviderId: text('storage_provider_id').references(() => storageProviderConfigs.id),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('file_folders_organization_id_idx').on(table.organizationId),
    index('file_folders_parent_id_idx').on(table.parentId),
    index('file_folders_storage_provider_id_idx').on(table.storageProviderId),
  ],
);

export const storageProviderConfigs = sqliteTable(
  'storage_provider_configs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    type: text('type', { enum: STORAGE_PROVIDER_TYPES }).notNull(),
    version: text('version').notNull().default('v1'),
    name: text('name').notNull(),
    credentials: text('credentials'),
    region: text('region'),
    bucket: text('bucket'),
    endpoint: text('endpoint'),
    publicUrl: text('public_url'),
    mounted: booleanColumn('mounted'),
    quotaBytes: integer('quota_bytes'),
    lastHealthCheck: timestampMs('last_health_check'),
    lastHealthError: text('last_health_error'),
    defaultFolderId: text('default_folder_id'),
    accountFingerprint: text('account_fingerprint'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    enumCheck('storage_provider_configs_type_check', table.type, STORAGE_PROVIDER_TYPES),
    uniqueIndex('storage_provider_configs_org_account_fingerprint_key').on(
      table.organizationId,
      table.accountFingerprint,
    ),
    index('storage_provider_configs_organization_id_idx').on(table.organizationId),
    index('storage_provider_configs_org_mounted_idx').on(table.organizationId, table.mounted),
    index('storage_provider_configs_org_type_version_idx').on(
      table.organizationId,
      table.type,
      table.version,
    ),
    index('storage_provider_configs_default_folder_id_idx').on(table.defaultFolderId),
  ],
);

export const files = sqliteTable(
  'files',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    name: text('name').notNull(),
    originalName: text('original_name'),
    path: text('path').notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    deletedAt: timestampMs('deleted_at'),
    fileSize: integer('file_size').notNull().default(0),
    type: text('type').notNull().default('image'),
    thumbnail: text('thumbnail'),
    alt: text('alt'),
    thumbnailTimestamp: integer('thumbnail_timestamp'),
    folderId: text('folder_id').references(() => fileFolders.id),
    tags: text('tags'),
    description: text('description'),
    metadata: jsonColumn<Record<string, unknown>>('metadata'),
  },
  (table) => [
    index('files_name_idx').on(table.name),
    index('files_organization_id_idx').on(table.organizationId),
    index('files_type_idx').on(table.type),
    index('files_folder_id_idx').on(table.folderId),
  ],
);

export const multipartUploads = sqliteTable(
  'multipart_uploads',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    uploadId: text('upload_id').notNull(),
    key: text('key').notNull(),
    fileName: text('file_name'),
    fileHash: text('file_hash'),
    expectedMime: text('expected_mime'),
    totalSize: integer('total_size'),
    partCount: integer('part_count').notNull().default(0),
    state: text('state').notNull().default('created'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('multipart_uploads_org_upload_id_key').on(table.organizationId, table.uploadId),
    index('multipart_uploads_org_state_idx').on(table.organizationId, table.state),
    index('multipart_uploads_upload_id_idx').on(table.uploadId),
    index('multipart_uploads_org_upload_state_idx').on(
      table.organizationId,
      table.uploadId,
      table.state,
    ),
  ],
);

export const mediaProviderConfigs = sqliteTable(
  'media_provider_configs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    identifier: text('identifier').notNull(),
    version: text('version').notNull().default('v1'),
    enabled: booleanColumn('enabled'),
    isActive: booleanColumn('is_active'),
    credentials: text('credentials'),
    storageProviderId: text('storage_provider_id').references(() => storageProviderConfigs.id),
    storageRootFolderId: text('storage_root_folder_id'),
    accountFingerprint: text('account_fingerprint'),
    extraConfig: text('extra_config'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('media_provider_configs_org_identifier_version_key').on(
      table.organizationId,
      table.identifier,
      table.version,
    ),
    index('media_provider_configs_organization_id_idx').on(table.organizationId),
    index('media_provider_configs_org_is_active_idx').on(table.organizationId, table.isActive),
    index('media_provider_configs_storage_provider_id_idx').on(table.storageProviderId),
    index('media_provider_configs_storage_root_folder_id_idx').on(table.storageRootFolderId),
  ],
);

export const aiSystemSettings = sqliteTable('ai_system_settings', {
  id: text('id').primaryKey(),
  fallbackProvider: text('fallback_provider'),
  fallbackImageProvider: text('fallback_image_provider'),
  guardrailSettings: text('guardrail_settings'),
  budgetSettings: text('budget_settings'),
  observability: text('observability'),
  mcpSettings: text('mcp_settings'),
  ragSettings: text('rag_settings'),
  cacheSettings: text('cache_settings'),
  routingSettings: text('routing_settings'),
  secretSettings: text('secret_settings'),
  updatedAt: updatedAtColumn(),
});

export const aiOrgProviderConfigs = sqliteTable(
  'ai_org_provider_configs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    identifier: text('identifier').notNull(),
    version: text('version').notNull().default('v1'),
    enabled: booleanColumn('enabled'),
    isActive: booleanColumn('is_active'),
    credentials: text('credentials'),
    defaultModel: text('default_model'),
    reasoningModel: text('reasoning_model'),
    extraConfig: text('extra_config'),
    budgetMonthlyCap: real('budget_monthly_cap'),
    budgetDailyCap: real('budget_daily_cap'),
    budgetAlertThresholdPct: real('budget_alert_threshold_pct'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('ai_org_provider_configs_org_identifier_version_key').on(
      table.organizationId,
      table.identifier,
      table.version,
    ),
    index('ai_org_provider_configs_organization_id_idx').on(table.organizationId),
    index('ai_org_provider_configs_enabled_idx').on(table.enabled),
    index('ai_org_provider_configs_org_is_active_idx').on(table.organizationId, table.isActive),
  ],
);

export const aiSpendLogs = sqliteTable(
  'ai_spend_logs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id').references(() => organizations.id),
    userId: text('user_id').references(() => users.id),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    scope: text('scope').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    costUsd: real('cost_usd').notNull().default(0),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('ai_spend_logs_org_scope_created_at_idx').on(
      table.organizationId,
      table.scope,
      table.createdAt,
    ),
    index('ai_spend_logs_organization_id_created_at_idx').on(table.organizationId, table.createdAt),
    index('ai_spend_logs_provider_created_at_idx').on(table.provider, table.createdAt),
    index('ai_spend_logs_scope_created_at_idx').on(table.scope, table.createdAt),
    index('ai_spend_logs_user_id_created_at_idx').on(table.userId, table.createdAt),
    index('ai_spend_logs_org_provider_created_at_idx').on(
      table.organizationId,
      table.provider,
      table.createdAt,
    ),
    index('ai_spend_logs_org_provider_scope_created_at_idx').on(
      table.organizationId,
      table.provider,
      table.scope,
      table.createdAt,
    ),
  ],
);

export const aiBrandProfiles = sqliteTable(
  'ai_brand_profiles',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    instructions: text('instructions'),
    language: text('language'),
    platformInstructions: jsonColumn<Record<string, unknown>>('platform_instructions').default({}),
    languageProfiles: jsonColumn<Record<string, unknown>>('language_profiles').default({}),
    enabled: booleanColumn('enabled', true),
    name: text('name'),
    isDefault: booleanColumn('is_default'),
    slug: text('slug'),
    logoFileIds: jsonColumn<string[]>('logo_file_ids').default([]),
    palette: jsonColumn<string[]>('palette').default([]),
    fontFamilies: jsonColumn<string[]>('font_families').default([]),
    customFonts: jsonColumn<unknown[]>('custom_fonts').default([]),
    preferredFormats: jsonColumn<string[]>('preferred_formats').default([]),
    introFileId: text('intro_file_id'),
    outroFileId: text('outro_file_id'),
    enforcement: jsonColumn<Record<string, unknown>>('enforcement').default({}),
    assets: jsonColumn<unknown[]>('assets').default([]),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [index('ai_brand_profiles_organization_id_idx').on(table.organizationId)],
);

export const aiPromptTemplates = sqliteTable(
  'ai_prompt_templates',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id').references(() => organizations.id),
    globalKey: text('global_key').unique(),
    key: text('key').notNull(),
    content: text('content').notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('ai_prompt_templates_organization_id_key_key').on(table.organizationId, table.key),
    index('ai_prompt_templates_org_key_idx').on(table.organizationId, table.key),
    index('ai_prompt_templates_key_idx').on(table.key),
  ],
);

export const aiSettingsAudits = sqliteTable(
  'ai_settings_audits',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    userId: text('user_id').references(() => users.id),
    action: text('action').notNull(),
    detail: text('detail'),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('ai_settings_audits_created_at_idx').on(table.createdAt),
    index('ai_settings_audits_user_created_at_idx').on(table.userId, table.createdAt),
    index('ai_settings_audits_action_created_at_idx').on(table.action, table.createdAt),
  ],
);

export const aiMediaJobs = sqliteTable(
  'ai_media_jobs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => users.id),
    provider: text('provider').notNull(),
    operation: text('operation').notNull(),
    status: text('status').notNull().default('pending'),
    artifactUrl: text('artifact_url'),
    provenance: text('provenance'),
    costUsd: real('cost_usd').notNull().default(0),
    creditType: text('credit_type'),
    error: text('error'),
    folderId: text('folder_id'),
    model: text('model'),
    version: text('version').notNull().default('v1'),
    inputJson: text('input_json'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('ai_media_jobs_organization_id_created_at_idx').on(table.organizationId, table.createdAt),
    index('ai_media_jobs_org_status_created_at_idx').on(table.organizationId, table.status, table.createdAt),
    index('ai_media_jobs_status_created_at_idx').on(table.status, table.createdAt),
    index('ai_media_jobs_user_id_created_at_idx').on(table.userId, table.createdAt),
    index('ai_media_jobs_provider_created_at_idx').on(table.provider, table.createdAt),
    index('ai_media_jobs_folder_id_idx').on(table.folderId),
  ],
);

export const aiPromptLibraryItems = sqliteTable(
  'ai_prompt_library_items',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    content: text('content').notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('ai_prompt_library_items_organization_id_idx').on(table.organizationId),
    index('ai_prompt_library_items_org_created_at_idx').on(table.organizationId, table.createdAt),
  ],
);

export const aiContentIndexes = sqliteTable(
  'ai_content_indexes',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sourceType: text('source_type').notNull(),
    sourceId: text('source_id').notNull(),
    chunkIndex: integer('chunk_index').notNull().default(0),
    contentHash: text('content_hash').notNull(),
    chunk: text('chunk'),
    brandProfileId: text('brand_profile_id').references(() => aiBrandProfiles.id, {
      onDelete: 'cascade',
    }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('ai_content_indexes_org_source_chunk_key').on(
      table.organizationId,
      table.sourceType,
      table.sourceId,
      table.chunkIndex,
    ),
    index('ai_content_indexes_organization_id_idx').on(table.organizationId),
    index('ai_content_indexes_org_updated_at_idx').on(table.organizationId, table.updatedAt),
    index('ai_content_indexes_org_source_idx').on(
      table.organizationId,
      table.sourceType,
      table.sourceId,
    ),
    index('ai_content_indexes_org_brand_profile_id_idx').on(
      table.organizationId,
      table.brandProfileId,
    ),
    index('ai_content_indexes_content_hash_idx').on(table.contentHash),
  ],
);

export const designBatches = sqliteTable(
  'design_batches',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdById: text('created_by_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    jobId: text('job_id').notNull().unique(),
    sourceDesignId: text('source_design_id'),
    sourceTemplateId: text('source_template_id'),
    sourceName: text('source_name'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [index('design_batches_org_updated_at_idx').on(table.organizationId, table.updatedAt)],
);

export const designTemplateFolders = sqliteTable(
  'design_template_folders',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => designTemplateFolders.id),
    name: text('name').notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('design_template_folders_organization_id_idx').on(table.organizationId),
    index('design_template_folders_parent_id_idx').on(table.parentId),
  ],
);

export const designs = sqliteTable(
  'designs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    doc: jsonColumn<Record<string, unknown>>('doc').notNull(),
    width: integer('width').notNull().default(1080),
    height: integer('height').notNull().default(1080),
    previewDataUrl: text('preview_data_url'),
    previewFileId: text('preview_file_id').references(() => files.id),
    createdById: text('created_by_id')
      .notNull()
      .references(() => users.id),
    campaignId: text('campaign_id').references(() => campaigns.id),
    batchId: text('batch_id').references(() => designBatches.id, { onDelete: 'set null' }),
    deletedAt: timestampMs('deleted_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('designs_organization_id_idx').on(table.organizationId),
    index('designs_created_by_id_idx').on(table.createdById),
    index('designs_campaign_id_idx').on(table.campaignId),
    index('designs_batch_id_idx').on(table.batchId),
    index('designs_deleted_at_idx').on(table.deletedAt),
  ],
);

export const designVersions = sqliteTable(
  'design_versions',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    designId: text('design_id')
      .notNull()
      .references(() => designs.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name'),
    doc: jsonColumn<Record<string, unknown>>('doc').notNull(),
    auto: booleanColumn('auto'),
    createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    width: integer('width').notNull().default(1080),
    height: integer('height').notNull().default(1080),
    previewDataUrl: text('preview_data_url'),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('design_versions_design_id_idx').on(table.designId),
    index('design_versions_organization_id_idx').on(table.organizationId),
  ],
);

export const designShares = sqliteTable(
  'design_shares',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    designId: text('design_id').notNull().unique().references(() => designs.id, {
      onDelete: 'cascade',
    }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    enabled: booleanColumn('enabled', true),
    commentsEnabled: booleanColumn('comments_enabled'),
    expiresAt: timestampMs('expires_at').notNull(),
    approvedAt: timestampMs('approved_at'),
    approvedBy: text('approved_by'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('design_shares_organization_id_idx').on(table.organizationId),
    index('design_shares_expires_at_idx').on(table.expiresAt),
  ],
);

export const designShareComments = sqliteTable(
  'design_share_comments',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    shareId: text('share_id')
      .notNull()
      .references(() => designShares.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    authorName: text('author_name').notNull(),
    content: text('content').notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('design_share_comments_share_created_at_idx').on(table.shareId, table.createdAt),
    index('design_share_comments_organization_id_idx').on(table.organizationId),
  ],
);

export const designTemplates = sqliteTable(
  'design_templates',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id').references(() => organizations.id),
    name: text('name').notNull(),
    category: text('category').notNull(),
    doc: jsonColumn<Record<string, unknown>>('doc').notNull(),
    thumbnailFileId: text('thumbnail_file_id').references(() => files.id),
    isSystem: booleanColumn('is_system'),
    folderId: text('folder_id').references(() => designTemplateFolders.id),
    brandProfileId: text('brand_profile_id').references(() => aiBrandProfiles.id, {
      onDelete: 'set null',
    }),
    deletedAt: timestampMs('deleted_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('design_templates_organization_id_idx').on(table.organizationId),
    index('design_templates_category_idx').on(table.category),
    index('design_templates_folder_id_idx').on(table.folderId),
    index('design_templates_brand_profile_id_idx').on(table.brandProfileId),
    index('design_templates_deleted_at_idx').on(table.deletedAt),
  ],
);

export const designerRecentOpens = sqliteTable(
  'designer_recent_opens',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    designId: text('design_id').references(() => designs.id, { onDelete: 'cascade' }),
    templateId: text('template_id').references(() => designTemplates.id, { onDelete: 'cascade' }),
    openedAt: createdAtColumn(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('designer_recent_opens_org_user_design_key').on(
      table.organizationId,
      table.userId,
      table.designId,
    ),
    uniqueIndex('designer_recent_opens_org_user_template_key').on(
      table.organizationId,
      table.userId,
      table.templateId,
    ),
    index('designer_recent_opens_org_user_opened_at_idx').on(
      table.organizationId,
      table.userId,
      table.openedAt,
    ),
    index('designer_recent_opens_design_id_idx').on(table.designId),
    index('designer_recent_opens_template_id_idx').on(table.templateId),
  ],
);

export const aiDesignerSessions = sqliteTable(
  'ai_designer_sessions',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    mode: text('mode').notNull(),
    format: text('format').notNull().default('image'),
    config: jsonColumn<Record<string, unknown>>('config').notNull(),
    brief: jsonColumn<Record<string, unknown>>('brief'),
    state: text('state').notNull().default('intake'),
    activeDesignIds: jsonColumn<string[]>('active_design_ids'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('ai_designer_sessions_org_user_idx').on(table.organizationId, table.userId),
    index('ai_designer_sessions_user_id_idx').on(table.userId),
    index('ai_designer_sessions_updated_at_idx').on(table.updatedAt),
  ],
);

export const aiDesignerMessages = sqliteTable(
  'ai_designer_messages',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    sessionId: text('session_id')
      .notNull()
      .references(() => aiDesignerSessions.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    role: text('role').notNull(),
    agent: text('agent'),
    kind: text('kind').notNull(),
    replyTo: text('reply_to'),
    content: jsonColumn<Record<string, unknown>>('content').notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [uniqueIndex('ai_designer_messages_session_id_seq_key').on(table.sessionId, table.seq)],
);

export type StorageProviderTypeValue = StorageProviderType;
