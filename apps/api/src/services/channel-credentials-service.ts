import { and, eq, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { integrations, orgProviderConfigurations } from '@penglaris/db';
import { getEnvClientInfo, type ChannelEnvClientInfo } from '../lib/channel-env-map';
import { decryptSecret, encryptSecret } from '../lib/encryption';
import { randomToken } from '../lib/crypto';

export interface CreateChannelConfigInput {
  identifier: string;
  name: string;
  clientId?: string;
  clientSecret?: string;
  additionalConfig?: Record<string, unknown>;
  enabled?: boolean;
  redirectUri?: string;
  scopes?: string;
  setupNotes?: string;
  version?: string;
}

export interface UpdateChannelConfigInput {
  name?: string;
  clientId?: string;
  clientSecret?: string;
  additionalConfig?: Record<string, unknown>;
  enabled?: boolean;
  redirectUri?: string;
  scopes?: string;
  setupNotes?: string;
}

export interface ResolvedChannelCredentials {
  source: 'org' | 'env';
  providerIdentifier: string;
  version: string;
  clientId?: string;
  clientSecret?: string;
  token?: string;
  configId?: string;
  additionalConfig?: Record<string, unknown>;
}

/** Metadata saja: tidak pernah mengembalikan secret mentah ke HTTP. */
type ChannelConfigRow = typeof orgProviderConfigurations.$inferSelect;
function toMetadata(row: ChannelConfigRow) {
  return {
    id: row.id,
    identifier: row.identifier,
    name: row.name,
    enabled: row.enabled,
    version: row.version,
    redirectUri: row.redirectUri,
    scopes: row.scopes,
    setupNotes: row.setupNotes,
    vpnSelection: row.vpnSelection,
    hasClientId: Boolean(row.clientId),
    hasClientSecret: Boolean(row.clientSecret),
    hasAdditionalConfig: Boolean(row.additionalConfig),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ChannelCredentialsService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly encryptionKey?: string,
  ) {}

  private scoped(orgId: string, id: string): ChannelConfigRow {
    const row = this.db
      .select()
      .from(orgProviderConfigurations)
      .where(
        and(
          eq(orgProviderConfigurations.id, id),
          eq(orgProviderConfigurations.organizationId, orgId),
        ),
      )
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Konfigurasi channel tidak ditemukan.');
    return row;
  }

  private async encryptFields(input: {
    clientId?: string;
    clientSecret?: string;
    additionalConfig?: Record<string, unknown>;
  }) {
    return {
      ...(input.clientId !== undefined
        ? { clientId: await encryptSecret(input.clientId, this.encryptionKey) }
        : {}),
      ...(input.clientSecret !== undefined
        ? { clientSecret: await encryptSecret(input.clientSecret, this.encryptionKey) }
        : {}),
      ...(input.additionalConfig !== undefined
        ? {
            additionalConfig: await encryptSecret(
              JSON.stringify(input.additionalConfig),
              this.encryptionKey,
            ),
          }
        : {}),
    };
  }

  list(orgId: string) {
    return this.db
      .select()
      .from(orgProviderConfigurations)
      .where(eq(orgProviderConfigurations.organizationId, orgId))
      .all()
      .map(toMetadata);
  }

  get(orgId: string, id: string) {
    return toMetadata(this.scoped(orgId, id));
  }

  async create(orgId: string, input: CreateChannelConfigInput) {
    const secrets = await this.encryptFields(input);
    const id = randomToken(16);
    try {
      this.db
        .insert(orgProviderConfigurations)
        .values({
          id,
          organizationId: orgId,
          identifier: input.identifier,
          name: input.name,
          enabled: input.enabled ?? false,
          redirectUri: input.redirectUri,
          scopes: input.scopes,
          setupNotes: input.setupNotes,
          version: input.version ?? 'v1',
          ...secrets,
        })
        .run();
    } catch {
      throw new AppError(409, 'CONFLICT', 'Konfigurasi dengan nama dan versi ini sudah ada.');
    }
    return toMetadata(this.scoped(orgId, id));
  }

  async patch(orgId: string, id: string, input: UpdateChannelConfigInput) {
    this.scoped(orgId, id);
    const secrets = await this.encryptFields(input);
    this.db
      .update(orgProviderConfigurations)
      .set({
        name: input.name,
        enabled: input.enabled,
        redirectUri: input.redirectUri,
        scopes: input.scopes,
        setupNotes: input.setupNotes,
        ...secrets,
      })
      .where(
        and(
          eq(orgProviderConfigurations.id, id),
          eq(orgProviderConfigurations.organizationId, orgId),
        ),
      )
      .run();
    return toMetadata(this.scoped(orgId, id));
  }

  remove(orgId: string, id: string): { deleted: boolean } {
    const deleted = this.db
      .delete(orgProviderConfigurations)
      .where(
        and(
          eq(orgProviderConfigurations.id, id),
          eq(orgProviderConfigurations.organizationId, orgId),
        ),
      )
      .returning({ id: orgProviderConfigurations.id })
      .all();
    if (deleted.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Konfigurasi channel tidak ditemukan.');
    }
    return { deleted: true };
  }

  /**
   * SERVER-SIDE ONLY — resolusi config OAuth BYO per-org untuk pilot Tumblr
   * (security P1-2, SA §3.2). Scoped `(id, organizationId, identifier, enabled)`
   * tanpa fallback by-identifier maupun env (Tumblr tidak ada di peta env).
   * Mengembalikan clientId/clientSecret terdekripsi hanya ke pemanggil internal.
   */
  async resolveOrgOAuthConfig(
    orgId: string,
    configId: string,
    identifier: string,
  ): Promise<{
    configId: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string | null;
    scopes: string | null;
    version: string;
    /** FBfB config_id (P2-1): dari additionalConfig terenkripsi config org. */
    additionalConfig?: Record<string, unknown>;
  }> {
    const config = this.db
      .select()
      .from(orgProviderConfigurations)
      .where(
        and(
          eq(orgProviderConfigurations.id, configId),
          eq(orgProviderConfigurations.organizationId, orgId),
          eq(orgProviderConfigurations.identifier, identifier),
          eq(orgProviderConfigurations.enabled, true),
        ),
      )
      .get();
    if (!config || !config.clientId || !config.clientSecret) {
      throw new AppError(409, 'CONFLICT', 'Konfigurasi channel belum tersedia.');
    }
    const clientId = await decryptSecret(config.clientId, this.encryptionKey);
    const clientSecret = await decryptSecret(config.clientSecret, this.encryptionKey);
    if (!clientId || !clientSecret) {
      throw new AppError(409, 'CONFLICT', 'Konfigurasi channel belum tersedia.');
    }
    let additionalConfig: Record<string, unknown> | undefined;
    if (config.additionalConfig) {
      const parsed = JSON.parse(await decryptSecret(config.additionalConfig, this.encryptionKey));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        additionalConfig = parsed as Record<string, unknown>;
      }
    }
    return {
      configId: config.id,
      clientId,
      clientSecret,
      redirectUri: config.redirectUri,
      scopes: config.scopes,
      version: config.version,
      ...(additionalConfig ? { additionalConfig } : {}),
    };
  }

  /**
   * SERVER-SIDE ONLY — tidak diekspos sebagai endpoint publik.
   * Urutan resolusi (integration.manager.ts:357-398):
   * config per-org yang terikat eksplisit (providerConfigId) menang;
   * tanpa itu, fallback env OAuth-app (channels only, live, tidak dipersist).
   * Tidak ada fallback by-identifier maupun env untuk AI/shortlink.
   */
  async resolveChannelCredentials(
    orgId: string,
    integrationId: string,
  ): Promise<ResolvedChannelCredentials | null> {
    const integration = this.db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, integrationId),
          eq(integrations.organizationId, orgId),
          isNull(integrations.deletedAt),
        ),
      )
      .get();
    if (!integration || integration.type !== 'social') return null;

    const version = integration.providerVersion || 'v1';
    if (integration.providerConfigId) {
      const config = this.db
        .select()
        .from(orgProviderConfigurations)
        .where(
          and(
            eq(orgProviderConfigurations.id, integration.providerConfigId),
            eq(orgProviderConfigurations.organizationId, orgId),
            eq(orgProviderConfigurations.enabled, true),
          ),
        )
        .get();
      if (config) {
        const additionalConfig = config.additionalConfig
          ? JSON.parse(await decryptSecret(config.additionalConfig, this.encryptionKey))
          : undefined;
        return {
          source: 'org',
          providerIdentifier: integration.providerIdentifier,
          version: config.version,
          ...(config.clientId
            ? { clientId: await decryptSecret(config.clientId, this.encryptionKey) }
            : {}),
          ...(config.clientSecret
            ? { clientSecret: await decryptSecret(config.clientSecret, this.encryptionKey) }
            : {}),
          ...(additionalConfig ? { additionalConfig } : {}),
        };
      }
    }

    const envInfo: ChannelEnvClientInfo | null = getEnvClientInfo(integration.providerIdentifier);
    if (envInfo) {
      return {
        source: 'env',
        providerIdentifier: integration.providerIdentifier,
        version,
        ...envInfo,
      };
    }
    return null;
  }
}
