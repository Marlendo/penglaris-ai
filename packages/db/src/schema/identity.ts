import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { AUTH_PROVIDERS, SHORT_LINK_PREFERENCES } from './enums';
import {
  booleanColumn,
  createId,
  createdAtColumn,
  enumCheck,
  timestampMs,
  updatedAtColumn,
} from './_shared';
import { files } from './media';

export const organizations = sqliteTable(
  'organizations',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    name: text('name').notNull(),
    description: text('description'),
    apiKey: text('api_key'),
    paymentId: text('payment_id'),
    paymentProvider: text('payment_provider'),
    streakSince: timestampMs('streak_since'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    setupCompletedAt: timestampMs('setup_completed_at'),
    allowTrial: booleanColumn('allow_trial'),
    isTrailing: booleanColumn('is_trailing'),
    shortlink: text('shortlink', { enum: SHORT_LINK_PREFERENCES })
      .notNull()
      .default('ASK'),
    localStorageQuotaBytes: integer('local_storage_quota_bytes').notNull().default(5368709120),
    activeContentPackIdentifier: text('active_content_pack_identifier'),
    aiBudgetMonthlyCap: real('ai_budget_monthly_cap'),
    aiBudgetDailyCap: real('ai_budget_daily_cap'),
    aiBudgetAlertThresholdPct: real('ai_budget_alert_threshold_pct'),
    ragEnabled: integer('rag_enabled', { mode: 'boolean' }),
  },
  (table) => [
    enumCheck('organizations_shortlink_check', table.shortlink, SHORT_LINK_PREFERENCES),
    index('organizations_api_key_idx').on(table.apiKey),
    index('organizations_streak_since_idx').on(table.streakSince),
    index('organizations_payment_id_idx').on(table.paymentId),
  ],
);

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    email: text('email').notNull(),
    password: text('password'),
    providerName: text('provider_name', { enum: AUTH_PROVIDERS }).notNull(),
    isSuperAdmin: booleanColumn('is_super_admin'),
    providerId: text('provider_id'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    lastReadNotifications: createdAtColumn(),
    inviteId: text('invite_id'),
    activated: booleanColumn('activated', true),
    lastOnline: createdAtColumn(),
    ip: text('ip'),
    agent: text('agent'),
    tosAcceptedAt: timestampMs('tos_accepted_at'),
    tosVersion: text('tos_version'),
  },
  (table) => [
    enumCheck('users_provider_name_check', table.providerName, AUTH_PROVIDERS),
    uniqueIndex('users_email_provider_name_key').on(table.email, table.providerName),
    index('users_last_read_notifications_idx').on(table.lastReadNotifications),
    index('users_invite_id_idx').on(table.inviteId),
    index('users_last_online_idx').on(table.lastOnline),
  ],
);

export const userProfiles = sqliteTable(
  'user_profiles',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    userId: text('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name'),
    lastName: text('last_name'),
    bio: text('bio'),
    avatarUrl: text('avatar_url'),
    pictureId: text('picture_id').references(() => files.id),
    timezone: text('timezone'),
    preferredLanguage: text('preferred_language'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [index('user_profiles_picture_id_idx').on(table.pictureId)],
);

export const appRoles = sqliteTable(
  'app_roles',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id').references(() => organizations.id),
    key: text('key').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isSystem: booleanColumn('is_system'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('app_roles_organization_id_key_key').on(table.organizationId, table.key),
    index('app_roles_organization_id_idx').on(table.organizationId),
  ],
);

export const permissions = sqliteTable(
  'permissions',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    resource: text('resource').notNull(),
    action: text('action').notNull(),
    description: text('description'),
  },
  (table) => [
    uniqueIndex('permissions_resource_action_key').on(table.resource, table.action),
    index('permissions_resource_idx').on(table.resource),
  ],
);

export const appRolePermissions = sqliteTable(
  'app_role_permissions',
  {
    roleId: text('role_id')
      .notNull()
      .references(() => appRoles.id, { onDelete: 'cascade' }),
    permissionId: text('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.roleId, table.permissionId] }),
    index('app_role_permissions_permission_id_idx').on(table.permissionId),
  ],
);

export const userOrganizations = sqliteTable(
  'user_organizations',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    disabled: booleanColumn('disabled'),
    roleId: text('role_id').references(() => appRoles.id),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('user_organizations_user_id_organization_id_key').on(
      table.userId,
      table.organizationId,
    ),
    index('user_organizations_disabled_idx').on(table.disabled),
    index('user_organizations_role_id_idx').on(table.roleId),
  ],
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    previousTokenHash: text('previous_token_hash'),
    userAgent: text('user_agent'),
    ip: text('ip'),
    createdAt: createdAtColumn(),
    lastUsedAt: createdAtColumn(),
    expiresAt: timestampMs('expires_at').notNull(),
    revokedAt: timestampMs('revoked_at'),
  },
  (table) => [
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_expires_at_idx').on(table.expiresAt),
    index('sessions_previous_token_hash_idx').on(table.previousTokenHash),
  ],
);

export const usedCodes = sqliteTable(
  'used_codes',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    code: text('code').notNull(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [index('used_codes_code_idx').on(table.code)],
);

export const apiKeys = sqliteTable(
  'api_keys',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    hashedKey: text('hashed_key').notNull().unique(),
    prefix: text('prefix').notNull(),
    lastUsedAt: timestampMs('last_used_at'),
    expiresAt: timestampMs('expires_at'),
    revokedAt: timestampMs('revoked_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('api_keys_organization_id_idx').on(table.organizationId),
    index('api_keys_user_id_idx').on(table.userId),
    index('api_keys_hashed_key_idx').on(table.hashedKey),
  ],
);

export const AUTH_TOKEN_KINDS = ['reset_password', 'activation'] as const;
export type AuthTokenKind = (typeof AUTH_TOKEN_KINDS)[number];

/** Token sekali pakai untuk reset password & aktivasi: hanya hash yang disimpan. */
export const authTokens = sqliteTable(
  'auth_tokens',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: AUTH_TOKEN_KINDS }).notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestampMs('expires_at').notNull(),
    usedAt: timestampMs('used_at'),
    createdAt: createdAtColumn(),
  },
  (table) => [
    enumCheck('auth_tokens_kind_check', table.kind, AUTH_TOKEN_KINDS),
    uniqueIndex('auth_tokens_token_hash_unique').on(table.tokenHash),
    index('auth_tokens_user_kind_idx').on(table.userId, table.kind),
    index('auth_tokens_expires_at_idx').on(table.expiresAt),
  ],
);

export const authProviderConfigs = sqliteTable(
  'auth_provider_configs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    provider: text('provider', { enum: AUTH_PROVIDERS }).notNull(),
    version: text('version').notNull().default('v1'),
    enabled: booleanColumn('enabled'),
    clientId: text('client_id'),
    clientSecret: text('client_secret'),
    authUrl: text('auth_url'),
    tokenUrl: text('token_url'),
    userInfoUrl: text('user_info_url'),
    scopes: text('scopes').default('openid profile email'),
    displayName: text('display_name'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    enumCheck('auth_provider_configs_provider_check', table.provider, AUTH_PROVIDERS),
    uniqueIndex('auth_provider_configs_provider_version_key').on(table.provider, table.version),
  ],
);
