import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { ANNOUNCEMENT_COLORS, type AnnouncementColor } from './enums';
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
import { integrations } from './channels';
import { designs } from './media';

export const webhooks = sqliteTable(
  'webhooks',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    name: text('name').notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    events: jsonColumn<string[]>('events').notNull().default([]),
    deletedAt: timestampMs('deleted_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('webhooks_organization_id_idx').on(table.organizationId),
    index('webhooks_deleted_at_idx').on(table.deletedAt),
  ],
);

/** Padanan tabel join implisit Prisma untuk relasi many-to-many Integration ↔ Webhooks. */
export const integrationsToWebhooks = sqliteTable(
  'integrations_to_webhooks',
  {
    integrationId: text('integration_id')
      .notNull()
      .references(() => integrations.id, { onDelete: 'cascade' }),
    webhookId: text('webhook_id')
      .notNull()
      .references(() => webhooks.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.integrationId, table.webhookId] })],
);

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id'),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    entityName: text('entity_name'),
    details: text('details'),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('audit_logs_organization_id_idx').on(table.organizationId),
    index('audit_logs_org_created_at_idx').on(table.organizationId, table.createdAt),
    index('audit_logs_org_entity_idx').on(table.organizationId, table.entity),
  ],
);

export const announcements = sqliteTable(
  'announcements',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    title: text('title').notNull(),
    description: text('description').notNull(),
    color: text('color', { enum: ANNOUNCEMENT_COLORS }).notNull().default('INFO'),
    createdAt: createdAtColumn(),
  },
  (table) => [enumCheck('announcements_color_check', table.color, ANNOUNCEMENT_COLORS)],
);

export const templateStoreSubmissions = sqliteTable(
  'template_store_submissions',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    designId: text('design_id').references(() => designs.id, { onDelete: 'set null' }),
    submittedByUserId: text('submitted_by_user_id').notNull(),
    sourceName: text('source_name').notNull(),
    sourceDoc: jsonColumn<Record<string, unknown>>('source_doc').notNull(),
    metadataJson: text('metadata_json').notNull(),
    sellerAgreementVersion: text('seller_agreement_version').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    mode: text('mode').notNull(),
    status: text('status').notNull().default('queued'),
    storeTemplateId: text('store_template_id'),
    archivePath: text('archive_path'),
    archiveSha256: text('archive_sha256'),
    archiveBytes: integer('archive_bytes').notNull().default(0),
    listingJson: jsonColumn<Record<string, unknown>>('listing_json'),
    listingEnrichedAt: timestampMs('listing_enriched_at'),
    renders: jsonColumn<unknown[]>('renders').notNull().default([]),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestampMs('next_attempt_at'),
    expiresAt: timestampMs('expires_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('template_store_submissions_org_idempotency_key_key').on(
      table.organizationId,
      table.idempotencyKey,
    ),
    index('template_store_submissions_org_design_created_idx').on(
      table.organizationId,
      table.designId,
      table.createdAt,
    ),
    index('template_store_submissions_status_updated_at_idx').on(table.status, table.updatedAt),
  ],
);

export const templateStoreRegistrations = sqliteTable('template_store_registrations', {
  id: text('id').primaryKey().$defaultFn(createId),
  storeOrigin: text('store_origin').notNull().unique(),
  issuer: text('issuer').notNull(),
  apiBase: text('api_base').notNull(),
  authorizationEndpoint: text('authorization_endpoint').notNull(),
  tokenEndpoint: text('token_endpoint').notNull(),
  revocationEndpoint: text('revocation_endpoint').notNull(),
  registrationEndpoint: text('registration_endpoint').notNull(),
  clientId: text('client_id').notNull().unique(),
  clientSecretEnc: text('client_secret_enc').notNull(),
  registrationTokenEnc: text('registration_token_enc').notNull(),
  registrationClientUri: text('registration_client_uri').notNull(),
  redirectUri: text('redirect_uri').notNull(),
  scopes: text('scopes').notNull(),
  softwareVersion: text('software_version').notNull(),
  createdAt: createdAtColumn(),
  updatedAt: updatedAtColumn(),
});

export const templateStorePairings = sqliteTable(
  'template_store_pairings',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .unique()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    storeOrigin: text('store_origin').notNull(),
    storeAccountId: text('store_account_id').notNull(),
    storeAccountName: text('store_account_name').notNull(),
    scopes: text('scopes').notNull(),
    accessTokenEnc: text('access_token_enc').notNull(),
    refreshTokenEnc: text('refresh_token_enc').notNull(),
    accessTokenExpiresAt: timestampMs('access_token_expires_at').notNull(),
    rotationVersion: integer('rotation_version').notNull().default(0),
    needsRepair: booleanColumn('needs_repair'),
    repairReason: text('repair_reason'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [index('template_store_pairings_organization_id_idx').on(table.organizationId)],
);

export const migrationLedger = sqliteTable(
  'migration_ledger',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    key: text('key').notNull().unique(),
    appliedAt: createdAtColumn(),
    durationMs: integer('duration_ms'),
    note: text('note'),
  },
  (table) => [index('migration_ledger_applied_at_idx').on(table.appliedAt)],
);

/** Tabel status eksekusi cron lama; diterjemahkan untuk kompatibilitas data. */
export const inngestFunctionRuns = sqliteTable(
  'inngest_function_runs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    functionId: text('function_id').notNull().unique(),
    startedAt: createdAtColumn(),
    completedAt: timestampMs('completed_at'),
    durationMs: integer('duration_ms'),
    status: text('status').notNull().default('running'),
    error: text('error'),
    updatedAt: updatedAtColumn(),
  },
  (table) => [index('inngest_function_runs_updated_at_idx').on(table.updatedAt)],
);

export const orgPortabilityJobs = sqliteTable(
  'org_portability_jobs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    status: text('status').notNull().default('pending'),
    progress: jsonColumn<Record<string, unknown>>('progress'),
    spoolPath: text('spool_path'),
    archiveSha256: text('archive_sha256'),
    archiveKeyCiphertext: text('archive_key_ciphertext'),
    expiresAt: timestampMs('expires_at').notNull(),
    error: text('error'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('org_portability_jobs_org_archive_sha256_key').on(
      table.organizationId,
      table.archiveSha256,
    ),
    index('org_portability_jobs_org_created_at_idx').on(table.organizationId, table.createdAt),
    index('org_portability_jobs_owner_created_at_idx').on(table.ownerId, table.createdAt),
    index('org_portability_jobs_status_expires_at_idx').on(table.status, table.expiresAt),
  ],
);

// ── Tabel internal agent framework (mastra_*): diterjemahkan apa adanya ──

export const mastraMessages = sqliteTable(
  'mastra_messages',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id').notNull(),
    content: text('content').notNull(),
    role: text('role').notNull(),
    type: text('type').notNull(),
    createdAt: timestampMs('created_at').notNull(),
    resourceId: text('resource_id'),
    createdAtZ: timestampMs('created_at_z').$defaultFn(() => new Date()),
  },
  (table) => [
    index('public_mastra_messages_thread_id_createdat_idx').on(table.threadId, table.createdAt),
  ],
);

export const mastraResources = sqliteTable('mastra_resources', {
  id: text('id').primaryKey(),
  workingMemory: text('working_memory'),
  metadata: jsonColumn<Record<string, unknown>>('metadata'),
  createdAt: timestampMs('created_at').notNull(),
  updatedAt: timestampMs('updated_at').notNull(),
  createdAtZ: timestampMs('created_at_z').$defaultFn(() => new Date()),
  updatedAtZ: timestampMs('updated_at_z').$defaultFn(() => new Date()),
});

export const mastraScorers = sqliteTable(
  'mastra_scorers',
  {
    id: text('id').primaryKey(),
    scorerId: text('scorer_id').notNull(),
    traceId: text('trace_id'),
    runId: text('run_id').notNull(),
    scorer: jsonColumn<Record<string, unknown>>('scorer').notNull(),
    preprocessStepResult: jsonColumn<unknown>('preprocess_step_result'),
    extractStepResult: jsonColumn<unknown>('extract_step_result'),
    analyzeStepResult: jsonColumn<unknown>('analyze_step_result'),
    score: real('score').notNull(),
    reason: text('reason'),
    metadata: jsonColumn<Record<string, unknown>>('metadata'),
    preprocessPrompt: text('preprocess_prompt'),
    extractPrompt: text('extract_prompt'),
    generateScorePrompt: text('generate_score_prompt'),
    generateReasonPrompt: text('generate_reason_prompt'),
    analyzePrompt: text('analyze_prompt'),
    reasonPrompt: text('reason_prompt'),
    input: jsonColumn<unknown>('input').notNull(),
    output: jsonColumn<unknown>('output').notNull(),
    additionalContext: jsonColumn<unknown>('additional_context'),
    runtimeContext: jsonColumn<unknown>('runtime_context'),
    entityType: text('entity_type'),
    entity: jsonColumn<unknown>('entity'),
    entityId: text('entity_id'),
    source: text('source').notNull(),
    resourceId: text('resource_id'),
    threadId: text('thread_id'),
    createdAt: timestampMs('created_at').notNull(),
    updatedAt: timestampMs('updated_at').notNull(),
    createdAtZ: timestampMs('created_at_z').$defaultFn(() => new Date()),
    updatedAtZ: timestampMs('updated_at_z').$defaultFn(() => new Date()),
    spanId: text('span_id'),
  },
  (table) => [
    index('public_mastra_scores_trace_id_span_id_created_at_idx').on(
      table.traceId,
      table.spanId,
      table.createdAt,
    ),
  ],
);

export const mastraThreads = sqliteTable(
  'mastra_threads',
  {
    id: text('id').primaryKey(),
    resourceId: text('resource_id').notNull(),
    title: text('title').notNull(),
    metadata: text('metadata'),
    createdAt: timestampMs('created_at').notNull(),
    updatedAt: timestampMs('updated_at').notNull(),
    createdAtZ: timestampMs('created_at_z').$defaultFn(() => new Date()),
    updatedAtZ: timestampMs('updated_at_z').$defaultFn(() => new Date()),
  },
  (table) => [
    index('public_mastra_threads_resourceid_createdat_idx').on(table.resourceId, table.createdAt),
  ],
);

export const mastraTraces = sqliteTable(
  'mastra_traces',
  {
    id: text('id').primaryKey(),
    parentSpanId: text('parent_span_id'),
    name: text('name').notNull(),
    traceId: text('trace_id').notNull(),
    scope: text('scope').notNull(),
    kind: integer('kind').notNull(),
    attributes: jsonColumn<Record<string, unknown>>('attributes'),
    status: jsonColumn<unknown>('status'),
    events: jsonColumn<unknown[]>('events'),
    links: jsonColumn<unknown[]>('links'),
    other: text('other'),
    startTime: integer('start_time').notNull(),
    endTime: integer('end_time').notNull(),
    createdAt: timestampMs('created_at').notNull(),
    createdAtZ: timestampMs('created_at_z').$defaultFn(() => new Date()),
  },
  (table) => [index('public_mastra_traces_name_starttime_idx').on(table.name, table.startTime)],
);

export const mastraWorkflowSnapshot = sqliteTable(
  'mastra_workflow_snapshot',
  {
    workflowName: text('workflow_name').notNull(),
    runId: text('run_id').notNull(),
    resourceId: text('resource_id'),
    snapshot: text('snapshot').notNull(),
    createdAt: timestampMs('created_at').notNull(),
    updatedAt: timestampMs('updated_at').notNull(),
    createdAtZ: timestampMs('created_at_z').$defaultFn(() => new Date()),
    updatedAtZ: timestampMs('updated_at_z').$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex('public_mastra_workflow_snapshot_workflow_name_run_id_key').on(
      table.workflowName,
      table.runId,
    ),
  ],
);

export type AnnouncementColorValue = AnnouncementColor;
