import { createHash } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import {
  auditLogs,
  fileFolders,
  storageProviderConfigs,
  type LocalDbClient,
  type StorageProviderType,
} from '@penglaris/db';
import { encryptSecret } from '../lib/encryption';
import { randomToken } from '../lib/crypto';

type Row = typeof storageProviderConfigs.$inferSelect;

export interface StorageConfigWrite {
  type?: StorageProviderType;
  name?: string;
  version?: string;
  credentials?: Record<string, string>;
  region?: string | null;
  bucket?: string | null;
  endpoint?: string | null;
  publicUrl?: string | null;
  quotaBytes?: number | null;
}

/** Metadata-only: `credentials` (ciphertext v2:) tidak pernah kembali ke klien. */
export function shapeStorageConfig(row: Row) {
  return {
    id: row.id,
    type: row.type,
    version: row.version,
    name: row.name,
    region: row.region,
    bucket: row.bucket,
    endpoint: row.endpoint,
    publicUrl: row.publicUrl,
    mounted: row.mounted,
    quotaBytes: row.quotaBytes,
    lastHealthCheck: row.lastHealthCheck?.toISOString() ?? null,
    lastHealthError: row.lastHealthError,
    defaultFolderId: row.defaultFolderId,
    accountFingerprint: row.accountFingerprint,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Port `account-fingerprint.ts` + `storage.service.ts:269-285`. */
function accountFingerprint(...parts: (string | undefined | null)[]): string {
  return createHash('sha256').update(parts.filter((p) => p != null).join('|')).digest('hex');
}

function computeFingerprint(type: StorageProviderType, credentials?: Record<string, string>) {
  if (!credentials) return undefined;
  const key = type === 'BACKBLAZE_B2' ? credentials.keyId : credentials.accessKeyId;
  return key ? accountFingerprint(type, key) : undefined;
}

/**
 * StorageProviderConfig CRUD scoped org (phase 4t). Port
 * `storage.service.ts`: #sanitize (:50-54), #audit (:73-90),
 * getProviderConfigs (:130-153), createConfig (:160-216),
 * updateConfig (:287-372), deleteConfig (:385-395),
 * setDefaultFolderForProvider (:929-952).
 *
 * TIDAK ada test-connection, mount, atau perpindahan storage aktif: blob tetap
 * lokal 4d (MEDIA_STORAGE_DIR) sampai fase storage aktif terpisah.
 */
export class StorageConfigService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly encryptionKey?: string,
  ) {}

  private getOrgRow(orgId: string, id: string): Row {
    const row = this.db
      .select()
      .from(storageProviderConfigs)
      .where(
        and(eq(storageProviderConfigs.id, id), eq(storageProviderConfigs.organizationId, orgId)),
      )
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Konfigurasi penyimpanan tidak ditemukan.');
    return row;
  }

  /** Port `#audit` (storage.service.ts:73-90): action `storage.<action>`, entity `storage_provider`. */
  private audit(
    action: string,
    orgId: string,
    config: { id?: string; type?: StorageProviderType; name?: string },
    userId?: string,
  ): void {
    this.db.insert(auditLogs)
      .values({
        id: randomToken(16),
        organizationId: orgId,
        userId: userId ?? null,
        action: `storage.${action}`,
        entity: 'storage_provider',
        entityId: config.id ?? null,
        entityName: config.name ?? null,
        details: config.type ? JSON.stringify({ type: config.type }) : null,
      })
      .run();
  }

  list(orgId: string) {
    const rows = this.db
      .select()
      .from(storageProviderConfigs)
      .where(eq(storageProviderConfigs.organizationId, orgId))
      .orderBy(asc(storageProviderConfigs.createdAt))
      .all();
    const results = rows.map(shapeStorageConfig);
    if (!rows.some((r) => r.type === 'LOCAL')) {
      results.unshift({
        id: '__virtual_local__',
        type: 'LOCAL',
        version: 'v1',
        name: 'Local Storage',
        region: null,
        bucket: null,
        endpoint: null,
        publicUrl: null,
        mounted: false,
        quotaBytes: null,
        lastHealthCheck: null,
        lastHealthError: null,
        defaultFolderId: null,
        accountFingerprint: null,
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString(),
      });
    }
    return results;
  }

  get(orgId: string, id: string) {
    if (id === '__virtual_local__') {
      return this.list(orgId).find((item) => item.id === id) ?? null;
    }
    return shapeStorageConfig(this.getOrgRow(orgId, id));
  }

  async create(orgId: string, data: StorageConfigWrite & { type: StorageProviderType; name: string }, userId?: string) {
    const credentials = data.credentials;
    const encrypted = credentials
      ? await encryptSecret(JSON.stringify(credentials), this.encryptionKey)
      : null;
    const fp = computeFingerprint(data.type, credentials);
    if (fp) {
      const clash = this.db
        .select({ id: storageProviderConfigs.id })
        .from(storageProviderConfigs)
        .where(
          and(
            eq(storageProviderConfigs.organizationId, orgId),
            eq(storageProviderConfigs.accountFingerprint, fp),
          ),
        )
        .get();
      if (clash) {
        throw new AppError(409, 'CONFLICT', 'Kredensial akun ini sudah terkonfigurasi di organisasi.');
      }
    }

    const created = this.db
      .insert(storageProviderConfigs)
      .values({
        organizationId: orgId,
        type: data.type,
        version: data.version ?? 'v1',
        name: data.name,
        credentials: encrypted,
        region: data.region ?? null,
        bucket: data.bucket ?? null,
        endpoint: data.endpoint ?? null,
        publicUrl: data.publicUrl ?? null,
        // mount/test-connection sengaja tidak dijalankan di phase ini.
        mounted: false,
        quotaBytes: data.quotaBytes ?? null,
        accountFingerprint: fp ?? null,
      })
      .returning()
      .get();
    this.audit('create', orgId, created, userId);
    return shapeStorageConfig(created);
  }

  async update(orgId: string, id: string, data: StorageConfigWrite, userId?: string) {
    const stored = this.getOrgRow(orgId, id);
    const patch: Partial<typeof storageProviderConfigs.$inferInsert> = { updatedAt: new Date() };
    if (data.name !== undefined) patch.name = data.name;
    if (data.region !== undefined) patch.region = data.region;
    if (data.bucket !== undefined) patch.bucket = data.bucket;
    if (data.endpoint !== undefined) patch.endpoint = data.endpoint;
    if (data.publicUrl !== undefined) patch.publicUrl = data.publicUrl;
    if (data.quotaBytes !== undefined) patch.quotaBytes = data.quotaBytes;
    if (data.version !== undefined) patch.version = data.version;

    if (data.credentials !== undefined) {
      patch.credentials = await encryptSecret(JSON.stringify(data.credentials), this.encryptionKey);
      const fp = computeFingerprint(stored.type, data.credentials);
      patch.accountFingerprint = fp ?? null;
      if (fp) {
        const clash = this.db
          .select({ id: storageProviderConfigs.id })
          .from(storageProviderConfigs)
          .where(
            and(
              eq(storageProviderConfigs.organizationId, orgId),
              eq(storageProviderConfigs.accountFingerprint, fp),
            ),
          )
          .get();
        if (clash && clash.id !== id) {
          throw new AppError(409, 'CONFLICT', 'Kredensial akun ini sudah terkonfigurasi di organisasi.');
        }
      }
    }

    const updated = this.db
      .update(storageProviderConfigs)
      .set(patch)
      .where(
        and(eq(storageProviderConfigs.id, id), eq(storageProviderConfigs.organizationId, orgId)),
      )
      .returning()
      .get();
    this.audit('update', orgId, updated, userId);
    return shapeStorageConfig(updated);
  }

  delete(orgId: string, id: string, userId?: string): void {
    const row = this.getOrgRow(orgId, id);
    if (row.type === 'LOCAL') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Penyimpanan lokal tidak dapat dihapus.');
    }
    if (row.mounted) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Lepas mount penyimpanan sebelum menghapus.');
    }
    this.db
      .delete(storageProviderConfigs)
      .where(
        and(eq(storageProviderConfigs.id, id), eq(storageProviderConfigs.organizationId, orgId)),
      )
      .run();
    this.audit('delete', orgId, row, userId);
  }

  setDefaultFolder(orgId: string, id: string, folderId: string | null, userId?: string) {
    const row = this.getOrgRow(orgId, id);
    if (folderId) {
      const folder = this.db
        .select({ id: fileFolders.id })
        .from(fileFolders)
        .where(and(eq(fileFolders.id, folderId), eq(fileFolders.organizationId, orgId)))
        .get();
      if (!folder) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Folder tidak ditemukan di organisasi ini.');
      }
    }
    const updated = this.db
      .update(storageProviderConfigs)
      .set({ defaultFolderId: folderId, updatedAt: new Date() })
      .where(
        and(eq(storageProviderConfigs.id, id), eq(storageProviderConfigs.organizationId, orgId)),
      )
      .returning()
      .get();
    this.audit('set-default-folder', orgId, row, userId);
    return shapeStorageConfig(updated);
  }
}
