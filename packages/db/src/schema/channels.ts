import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { createId, createdAtColumn, jsonColumn, timestampMs, updatedAtColumn, booleanColumn } from './_shared';
import { organizations, users } from './identity';
import { files } from './media';

export const orgProviderConfigurations = sqliteTable(
  'org_provider_configurations',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    identifier: text('identifier').notNull(),
    name: text('name').notNull(),
    enabled: booleanColumn('enabled'),
    clientId: text('client_id'),
    clientSecret: text('client_secret'),
    additionalConfig: text('additional_config'),
    redirectUri: text('redirect_uri'),
    scopes: text('scopes'),
    setupNotes: text('setup_notes'),
    vpnSelection: jsonColumn<Record<string, unknown>>('vpn_selection'),
    version: text('version').notNull().default('v1'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('org_provider_configurations_org_identifier_name_version_key').on(
      table.organizationId,
      table.identifier,
      table.name,
      table.version,
    ),
    index('org_provider_configurations_organization_id_idx').on(table.organizationId),
    index('org_provider_configurations_org_identifier_idx').on(
      table.organizationId,
      table.identifier,
    ),
  ],
);

export const integrations = sqliteTable(
  'integrations',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    internalId: text('internal_id').notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    picture: text('picture'),
    providerIdentifier: text('provider_identifier').notNull(),
    type: text('type').notNull(),
    token: text('token').notNull(),
    disabled: booleanColumn('disabled'),
    tokenExpiration: timestampMs('token_expiration'),
    refreshToken: text('refresh_token'),
    profile: text('profile'),
    deletedAt: timestampMs('deleted_at'),
    createdAt: createdAtColumn(),
    updatedAt: timestampMs('updated_at').$onUpdateFn(() => new Date()),
    inBetweenSteps: booleanColumn('in_between_steps'),
    refreshNeeded: booleanColumn('refresh_needed'),
    postingTimes: text('posting_times')
      .notNull()
      .default('[{"time":120}, {"time":400}, {"time":700}]'),
    customInstanceDetails: text('custom_instance_details'),
    rootInternalId: text('root_internal_id'),
    additionalSettings: text('additional_settings').default('[]'),
    providerConfigId: text('provider_config_id').references(() => orgProviderConfigurations.id, {
      onDelete: 'set null',
    }),
    providerVersion: text('provider_version').notNull().default('v1'),
  },
  (table) => [
    uniqueIndex('integrations_organization_id_internal_id_key').on(
      table.organizationId,
      table.internalId,
    ),
    index('integrations_root_internal_id_idx').on(table.rootInternalId),
    index('integrations_organization_id_idx').on(table.organizationId),
    index('integrations_provider_identifier_idx').on(table.providerIdentifier),
    index('integrations_updated_at_idx').on(table.updatedAt),
    index('integrations_created_at_idx').on(table.createdAt),
    index('integrations_deleted_at_idx').on(table.deletedAt),
    index('integrations_in_between_steps_idx').on(table.inBetweenSteps),
    index('integrations_refresh_needed_idx').on(table.refreshNeeded),
    index('integrations_disabled_idx').on(table.disabled),
    index('integrations_provider_config_id_idx').on(table.providerConfigId),
    index('integrations_org_provider_disabled_idx').on(
      table.organizationId,
      table.providerIdentifier,
      table.disabled,
    ),
  ],
);

export const oauthApps = sqliteTable(
  'oauth_apps',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    pictureId: text('picture_id').references(() => files.id),
    redirectUrl: text('redirect_url').notNull(),
    clientId: text('client_id').notNull().unique(),
    clientSecret: text('client_secret').notNull(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
    deletedAt: timestampMs('deleted_at'),
  },
  (table) => [
    uniqueIndex('oauth_apps_organization_id_deleted_at_key').on(
      table.organizationId,
      table.deletedAt,
    ),
    index('oauth_apps_client_id_idx').on(table.clientId),
    index('oauth_apps_organization_id_idx').on(table.organizationId),
    index('oauth_apps_deleted_at_idx').on(table.deletedAt),
  ],
);

export const oauthAuthorizations = sqliteTable(
  'oauth_authorizations',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    oauthAppId: text('oauth_app_id')
      .notNull()
      .references(() => oauthApps.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    authorizationCode: text('authorization_code'),
    codeExpiresAt: timestampMs('code_expires_at'),
    redirectUri: text('redirect_uri'),
    codeChallenge: text('code_challenge'),
    codeChallengeMethod: text('code_challenge_method'),
    scope: text('scope'),
    tokenExpiresAt: timestampMs('token_expires_at'),
    refreshToken: text('refresh_token'),
    refreshTokenExpiresAt: timestampMs('refresh_token_expires_at'),
    revokedAt: timestampMs('revoked_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('oauth_authorizations_app_user_org_key').on(
      table.oauthAppId,
      table.userId,
      table.organizationId,
    ),
    index('oauth_authorizations_access_token_idx').on(table.accessToken),
    index('oauth_authorizations_authorization_code_idx').on(table.authorizationCode),
    index('oauth_authorizations_oauth_app_id_idx').on(table.oauthAppId),
    index('oauth_authorizations_user_id_idx').on(table.userId),
    index('oauth_authorizations_organization_id_idx').on(table.organizationId),
    index('oauth_authorizations_revoked_at_idx').on(table.revokedAt),
  ],
);

/** Identitas RS256 first-party federation (satu baris, diputar dengan menghapus baris). */
export const instanceIdentity = sqliteTable('instance_identity', {
  id: text('id').primaryKey().$defaultFn(createId),
  kid: text('kid').notNull().unique(),
  publicJwk: jsonColumn<Record<string, unknown>>('public_jwk').notNull(),
  privateKeyEnc: text('private_key_enc').notNull(),
  createdAt: createdAtColumn(),
  rotatedAt: timestampMs('rotated_at'),
});

export const federationGrants = sqliteTable(
  'federation_grants',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    authorizationCode: text('authorization_code'),
    codeChallenge: text('code_challenge'),
    codeChallengeMethod: text('code_challenge_method'),
    nonce: text('nonce'),
    scope: text('scope'),
    redirectUri: text('redirect_uri').notNull(),
    accessToken: text('access_token'),
    codeExpiresAt: timestampMs('code_expires_at'),
    tokenExpiresAt: timestampMs('token_expires_at'),
    revokedAt: timestampMs('revoked_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('federation_grants_user_id_organization_id_key').on(
      table.userId,
      table.organizationId,
    ),
    index('federation_grants_authorization_code_idx').on(table.authorizationCode),
    index('federation_grants_access_token_idx').on(table.accessToken),
    index('federation_grants_user_id_idx').on(table.userId),
    index('federation_grants_organization_id_idx').on(table.organizationId),
    index('federation_grants_revoked_at_idx').on(table.revokedAt),
  ],
);

export const featuredProviders = sqliteTable(
  'featured_providers',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    domain: text('domain').notNull(),
    providerId: text('provider_id').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('featured_providers_domain_provider_id_key').on(table.domain, table.providerId),
    index('featured_providers_domain_sort_order_idx').on(table.domain, table.sortOrder),
  ],
);

export const orgDefaultModels = sqliteTable(
  'org_default_models',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    domain: text('domain').notNull(),
    category: text('category').notNull(),
    providerId: text('provider_id').notNull(),
    version: text('version').notNull().default('v1'),
    model: text('model'),
    settings: jsonColumn<Record<string, unknown>>('settings'),
    updatedAt: updatedAtColumn(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('org_default_models_org_domain_category_key').on(
      table.organizationId,
      table.domain,
      table.category,
    ),
    index('org_default_models_org_domain_idx').on(table.organizationId, table.domain),
  ],
);

export const orgShortLinkConfigs = sqliteTable(
  'org_short_link_configs',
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
    customDomain: text('custom_domain'),
    name: text('name'),
    accountFingerprint: text('account_fingerprint'),
    extraConfig: text('extra_config'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('org_short_link_configs_org_id_ver_fp_key').on(
      table.organizationId,
      table.identifier,
      table.version,
      table.accountFingerprint,
    ),
    index('org_short_link_configs_organization_id_idx').on(table.organizationId),
    index('org_short_link_configs_org_is_active_idx').on(table.organizationId, table.isActive),
  ],
);

export const shortLinks = sqliteTable(
  'short_links',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerVersion: text('provider_version').notNull().default('v1'),
    shortUrl: text('short_url').notNull(),
    originalUrl: text('original_url').notNull(),
    providerLinkId: text('provider_link_id'),
    postId: text('post_id'),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('short_links_organization_id_short_url_key').on(table.organizationId, table.shortUrl),
    index('short_links_organization_id_provider_idx').on(table.organizationId, table.provider),
    index('short_links_organization_id_created_at_idx').on(table.organizationId, table.createdAt),
    index('short_links_post_id_idx').on(table.postId),
  ],
);

export const shortLinkSnapshots = sqliteTable(
  'short_link_snapshots',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    shortLinkId: text('short_link_id')
      .notNull()
      .references(() => shortLinks.id, { onDelete: 'cascade' }),
    clicks: real('clicks').notNull(),
    date: integer('date', { mode: 'timestamp_ms' }).notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('short_link_snapshots_short_link_id_date_key').on(table.shortLinkId, table.date),
    index('short_link_snapshots_organization_id_date_idx').on(table.organizationId, table.date),
  ],
);

export const orgVpnConfigs = sqliteTable(
  'org_vpn_configs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    identifier: text('identifier').notNull(),
    version: text('version').notNull().default('v1'),
    name: text('name'),
    credentials: text('credentials'),
    regions: text('regions'),
    enabled: booleanColumn('enabled'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('org_vpn_configs_org_identifier_version_key').on(
      table.organizationId,
      table.identifier,
      table.version,
    ),
    index('org_vpn_configs_organization_id_idx').on(table.organizationId),
  ],
);

export const commsProviderConfigs = sqliteTable(
  'comms_provider_configs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    identifier: text('identifier').notNull(),
    version: text('version').notNull().default('v1'),
    credentials: text('credentials'),
    extraConfig: jsonColumn<Record<string, unknown>>('extra_config'),
    webhookToken: text('webhook_token').notNull().unique(),
    syncCursor: text('sync_cursor'),
    enabled: booleanColumn('enabled', true),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('comms_provider_configs_org_identifier_version_key').on(
      table.organizationId,
      table.identifier,
      table.version,
    ),
    index('comms_provider_configs_organization_id_idx').on(table.organizationId),
  ],
);

export const commsUserLinks = sqliteTable(
  'comms_user_links',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    configId: text('config_id')
      .notNull()
      .references(() => commsProviderConfigs.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'),
    connectCode: text('connect_code').unique(),
    connectCodeExpiresAt: timestampMs('connect_code_expires_at'),
    externalUserId: text('external_user_id'),
    externalDisplayName: text('external_display_name'),
    externalChannelId: text('external_channel_id'),
    agentChatEnabled: booleanColumn('agent_chat_enabled', true),
    categories: jsonColumn<Record<string, boolean>>('categories').notNull(),
    linkedAt: timestampMs('linked_at'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('comms_user_links_config_id_user_id_key').on(table.configId, table.userId),
    index('comms_user_links_config_external_user_idx').on(table.configId, table.externalUserId),
    index('comms_user_links_organization_id_user_id_idx').on(table.organizationId, table.userId),
  ],
);

export const contentPackConfigs = sqliteTable(
  'content_pack_configs',
  {
    id: text('id').primaryKey().$defaultFn(createId),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    identifier: text('identifier').notNull(),
    version: text('version').notNull().default('v1'),
    credentials: text('credentials'),
    extraConfig: jsonColumn<Record<string, unknown>>('extra_config'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('content_pack_configs_org_identifier_version_key').on(
      table.organizationId,
      table.identifier,
      table.version,
    ),
    index('content_pack_configs_organization_id_idx').on(table.organizationId),
  ],
);
