import { and, asc, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import {
  aiOrgProviderConfigs,
  fileFolders,
  mediaProviderConfigs,
  storageProviderConfigs,
  type LocalDbClient,
} from '@penglaris/db';
import { decryptSecret, encryptSecret } from '../lib/encryption';
import { assertSafePublicHttpsUrl } from '../lib/webhook-url';

/**
 * `UNIVERSAL_AI_CREDENTIAL` persis
 * (org-media-provider-settings.service.ts:21-34): 12 provider media yang
 * kredensialnya dapat diwarisi dari config AI org yang aktif & terenkripsi.
 */
export const UNIVERSAL_AI_CREDENTIAL = new Set([
  'qwen', 'google', 'togetherai', 'siliconflow', 'groq', 'openrouter',
  'fireworks', 'deepinfra', 'gateway', 'bedrock', 'azure', 'xai',
]);

const VERSION = /^v\d+$/i;
const IDENTIFIER = /^[a-z0-9][a-z0-9._-]*$/i;

type Row = typeof mediaProviderConfigs.$inferSelect;

interface MediaProviderMeta {
  id: string | null;
  identifier: string;
  version: string;
  enabled: boolean;
  isActive: boolean;
  hasCredentials: boolean;
  accountFingerprint: string | null;
  storageProviderId: string | null;
  storageRootFolderId: string | null;
  hasExtraConfig: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

function shape(row: Row): MediaProviderMeta {
  return {
    id: row.id,
    identifier: row.identifier,
    version: row.version,
    enabled: row.enabled === true,
    isActive: row.isActive === true,
    hasCredentials: Boolean(row.credentials),
    accountFingerprint: row.accountFingerprint,
    storageProviderId: row.storageProviderId,
    storageRootFolderId: row.storageRootFolderId,
    hasExtraConfig: Boolean(row.extraConfig),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Config provider media per-org (phase 4aa). Port
 * `media-provider.controller.ts:24-107`,
 * `org-media-provider-settings.service.ts:180-282,340-391,399-427`,
 * `org-media-provider-settings.repository.ts:11-94` pada
 * `mediaProviderConfigs` (`media.ts:140-169`, unique
 * `(organizationId, identifier, version)`).
 *
 * Kredensial ditulis terenkripsi `v2:`; GET selalu metadata-only. Tidak ada
 * adapter/kernel media di port ini → lifecycle kernel, studio, seeding defaults,
 * credential live-link, dan test-connection ditunda.
 */
export class MediaProviderConfigService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly encryptionKey?: string,
  ) {}

  private assertArgs(identifier: string, version?: string): string {
    if (!IDENTIFIER.test(identifier) || identifier.length > 128) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Identifier provider media tidak valid.');
    }
    const v = version ?? 'v1';
    if (!VERSION.test(v) || v.length > 30) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Versi provider tidak valid.');
    }
    return v;
  }

  private rows(orgId: string): Row[] {
    return this.db
      .select()
      .from(mediaProviderConfigs)
      .where(eq(mediaProviderConfigs.organizationId, orgId))
      .orderBy(asc(mediaProviderConfigs.createdAt))
      .all();
  }

  private getRow(orgId: string, identifier: string, version: string): Row | undefined {
    return this.db
      .select()
      .from(mediaProviderConfigs)
      .where(
        and(
          eq(mediaProviderConfigs.organizationId, orgId),
          eq(mediaProviderConfigs.identifier, identifier),
          eq(mediaProviderConfigs.version, version),
        ),
      )
      .get();
  }

  /**
   * Pewarisan kredensial AI universal — RESOLUSI BACA LOKAL murni dari
   * `aiOrgProviderConfigs` 4k (tanpa outbound/kernel): org dengan config AI
   * enabled + kredensial `v2:` terdekripsi tidak kosong diwarisi oleh 12
   * identifier `UNIVERSAL_AI_CREDENTIAL`. Baris media eksplisit selalu menang
   * (`enabled:false` mematikan, sesuai org-media-provider-settings.service.ts:297-300).
   */
  private async inheritedIdentifiers(orgId: string): Promise<Set<string>> {
    const rows = this.db
      .select({ identifier: aiOrgProviderConfigs.identifier, credentials: aiOrgProviderConfigs.credentials })
      .from(aiOrgProviderConfigs)
      .where(
        and(
          eq(aiOrgProviderConfigs.organizationId, orgId),
          eq(aiOrgProviderConfigs.enabled, true),
        ),
      )
      .all();
    const out = new Set<string>();
    for (const row of rows) {
      if (!UNIVERSAL_AI_CREDENTIAL.has(row.identifier) || !row.credentials?.startsWith('v2:')) continue;
      try {
        const parsed = JSON.parse(await decryptSecret(row.credentials, this.encryptionKey));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length > 0) {
          out.add(row.identifier);
        }
      } catch {
        // Kredensial tak terbaca → tidak mewariskan (fail-closed).
      }
    }
    return out;
  }

  /** `GET /settings/media/providers` — katalog dari config org yang ada saja. */
  catalog(orgId: string) {
    return this.rows(orgId).map((row) => ({
      identifier: row.identifier,
      version: row.version,
      enabled: row.enabled === true,
      isActive: row.isActive === true,
      hasCredentials: Boolean(row.credentials),
      accountFingerprint: row.accountFingerprint,
      storageProviderId: row.storageProviderId,
      storageRootFolderId: row.storageRootFolderId,
      hasExtraConfig: Boolean(row.extraConfig),
    }));
  }

  /** `GET /settings/media/config` — metadata + flag pewarisan, tanpa secret. */
  async config(orgId: string) {
    const inherited = await this.inheritedIdentifiers(orgId);
    const explicit = this.rows(orgId);
    const providers = explicit.map((row) => ({
      ...shape(row),
      isConfigured: Boolean(row.credentials) || inherited.has(row.identifier),
      hasExplicitRow: true,
      inheritedCredentials: inherited.has(row.identifier),
    }));
    const seen = new Set(explicit.map((r) => r.identifier));
    for (const identifier of inherited) {
      if (seen.has(identifier)) continue;
      providers.push({
        id: null,
        identifier,
        version: 'v1',
        enabled: true,
        isActive: false,
        hasCredentials: false,
        accountFingerprint: null,
        storageProviderId: null,
        storageRootFolderId: null,
        hasExtraConfig: false,
        createdAt: null,
        updatedAt: null,
        isConfigured: true,
        hasExplicitRow: false,
        inheritedCredentials: true,
      });
    }
    return { providers };
  }

  /** `PUT /settings/media/config/:identifier` — upsert `(org, identifier, version)`. */
  async upsert(
    orgId: string,
    identifier: string,
    data: {
      credentials?: Record<string, string>;
      enabled?: boolean;
      version?: string;
    },
  ) {
    const version = this.assertArgs(identifier, data.version);
    // Gate SSRF write-time persis org-media-provider-settings.service.ts:196-206.
    if (data.credentials?.baseURL?.trim()) {
      assertSafePublicHttpsUrl(data.credentials.baseURL, 'Base URL');
    }
    const encrypted =
      data.credentials && Object.keys(data.credentials).length > 0
        ? await encryptSecret(JSON.stringify(data.credentials), this.encryptionKey)
        : undefined;
    const existing = this.getRow(orgId, identifier, version);
    if (existing) {
      this.db
        .update(mediaProviderConfigs)
        .set({
          ...(encrypted !== undefined ? { credentials: encrypted } : {}),
          ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
          updatedAt: new Date(),
        })
        .where(eq(mediaProviderConfigs.id, existing.id))
        .run();
    } else {
      this.db
        .insert(mediaProviderConfigs)
        .values({
          organizationId: orgId,
          identifier,
          version,
          enabled: data.enabled ?? true,
          credentials: encrypted ?? null,
        })
        .run();
    }
    return { identifier, success: true };
  }

  private assertStorageOwnership(orgId: string, storageProviderId: string, rootFolderId?: string) {
    const provider = this.db
      .select({ id: storageProviderConfigs.id })
      .from(storageProviderConfigs)
      .where(
        and(
          eq(storageProviderConfigs.id, storageProviderId),
          eq(storageProviderConfigs.organizationId, orgId),
        ),
      )
      .get();
    if (!provider) throw new AppError(400, 'VALIDATION_ERROR', 'Storage provider tidak ditemukan di organisasi ini.');
    if (rootFolderId) {
      const folder = this.db
        .select({ id: fileFolders.id })
        .from(fileFolders)
        .where(and(eq(fileFolders.id, rootFolderId), eq(fileFolders.organizationId, orgId)))
        .get();
      if (!folder) throw new AppError(400, 'VALIDATION_ERROR', 'Folder root tidak ditemukan di organisasi ini.');
    }
  }

  /** `PUT /settings/media/config/:identifier/storage` — bind storage org-scoped. */
  setStorage(
    orgId: string,
    identifier: string,
    data: { storageProviderId: string; storageRootFolderId?: string; version?: string },
  ) {
    const version = this.assertArgs(identifier, data.version);
    this.assertStorageOwnership(orgId, data.storageProviderId, data.storageRootFolderId);
    const existing = this.getRow(orgId, identifier, version);
    if (existing) {
      this.db
        .update(mediaProviderConfigs)
        .set({
          storageProviderId: data.storageProviderId,
          storageRootFolderId: data.storageRootFolderId ?? null,
          updatedAt: new Date(),
        })
        .where(eq(mediaProviderConfigs.id, existing.id))
        .run();
    } else {
      this.db
        .insert(mediaProviderConfigs)
        .values({
          organizationId: orgId,
          identifier,
          version,
          enabled: true,
          storageProviderId: data.storageProviderId,
          storageRootFolderId: data.storageRootFolderId ?? null,
        })
        .run();
    }
    return { identifier, success: true };
  }

  /** `POST /settings/media/config/:identifier/set-active` — satu Primary per org. */
  async setActive(orgId: string, identifier: string, version?: string) {
    const v = this.assertArgs(identifier, version);
    const inherited = await this.inheritedIdentifiers(orgId);
    const row = this.getRow(orgId, identifier, v);
    if (!row?.credentials && !inherited.has(identifier)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Provider media belum dikonfigurasi untuk organisasi ini.');
    }
    this.db
      .update(mediaProviderConfigs)
      .set({ isActive: false })
      .where(eq(mediaProviderConfigs.organizationId, orgId))
      .run();
    if (row) {
      this.db
        .update(mediaProviderConfigs)
        .set({ isActive: true, enabled: true, updatedAt: new Date() })
        .where(eq(mediaProviderConfigs.id, row.id))
        .run();
    } else {
      // Universal-inherited provider tanpa baris media: buat baris agar ada flag isActive.
      this.db
        .insert(mediaProviderConfigs)
        .values({ organizationId: orgId, identifier, version: v, enabled: true, isActive: true })
        .run();
    }
    return { identifier, success: true, isActive: true };
  }

  /** `DELETE /settings/media/config/:identifier` — hard delete baris scoped org. */
  delete(orgId: string, identifier: string, version?: string): boolean {
    const v = this.assertArgs(identifier, version);
    const result = this.db
      .delete(mediaProviderConfigs)
      .where(
        and(
          eq(mediaProviderConfigs.organizationId, orgId),
          eq(mediaProviderConfigs.identifier, identifier),
          eq(mediaProviderConfigs.version, v),
        ),
      )
      .returning({ id: mediaProviderConfigs.id })
      .all();
    return result.length > 0;
  }
}
