import { and, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import { contentPackConfigs, organizations, type LocalDbClient } from '@penglaris/db';
import { decryptSecret, encryptSecret } from '../lib/encryption';
import { contentPackCatalog } from '../lib/extended-config-catalogs';

type Row = typeof contentPackConfigs.$inferSelect;

function shape(row: Row) {
  return {
    id: row.id,
    identifier: row.identifier,
    version: row.version,
    hasCredentials: Boolean(row.credentials),
    extraConfig: (row.extraConfig ?? {}) as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * ContentPackConfig CRUD scoped org (phase 4u). Port
 * `org-content-pack-settings.service.ts:27-45,110-137,190-203`:
 * `credentials` terenkripsi v2:, pointer aktif tersimpan di
 * `organizations.activeContentPackIdentifier` (`identifier@version`),
 * dan penghapusan config aktif mengosongkan pointer. Tidak ada env fallback
 * maupun content fetching sungguhan.
 */
export class ContentPackConfigService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly encryptionKey?: string,
  ) {}

  catalog() {
    return contentPackCatalog();
  }

  private assertKnown(identifier: string): void {
    if (!contentPackCatalog().some((c) => c.identifier === identifier)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Provider content pack tidak dikenali.');
    }
  }

  private getRow(orgId: string, identifier: string): Row | undefined {
    return this.db
      .select()
      .from(contentPackConfigs)
      .where(
        and(
          eq(contentPackConfigs.organizationId, orgId),
          eq(contentPackConfigs.identifier, identifier),
        ),
      )
      .get();
  }

  private activePointer(orgId: string): string | null {
    return this.db
      .select({ activeContentPackIdentifier: organizations.activeContentPackIdentifier })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .get()?.activeContentPackIdentifier ?? null;
  }

  list(orgId: string) {
    const active = this.activePointer(orgId);
    const rows = this.db
      .select()
      .from(contentPackConfigs)
      .where(eq(contentPackConfigs.organizationId, orgId))
      .orderBy(contentPackConfigs.identifier)
      .all();
    return {
      // Metadata aktif tanpa credentials (getActiveProviderMetadata :65-75).
      active: active
        ? this.catalog().find((c) => c.identifier === active.split('@')[0]) ?? null
        : null,
      activeIdentifier: active,
      providers: rows.map((row) => ({ ...shape(row), isActive: active === `${row.identifier}@${row.version}` || active === row.identifier })),
    };
  }

  async upsert(
    orgId: string,
    identifier: string,
    data: {
      credentials?: Record<string, string>;
      extraConfig?: Record<string, unknown>;
    },
  ) {
    this.assertKnown(identifier);
    const existing = this.getRow(orgId, identifier);
    const credentials =
      data.credentials && Object.keys(data.credentials).length > 0
        ? await encryptSecret(JSON.stringify(data.credentials), this.encryptionKey)
        : undefined;
    const extraConfig = { ...((existing?.extraConfig as Record<string, unknown>) ?? {}), ...(data.extraConfig ?? {}) };

    const row = existing
      ? this.db
          .update(contentPackConfigs)
          .set({
            ...(credentials !== undefined ? { credentials } : {}),
            extraConfig,
            updatedAt: new Date(),
          })
          .where(eq(contentPackConfigs.id, existing.id))
          .returning()
          .get()
      : this.db
          .insert(contentPackConfigs)
          .values({
            organizationId: orgId,
            identifier,
            version: 'v1',
            credentials: credentials ?? null,
            extraConfig,
          })
          .returning()
          .get();
    return shape(row);
  }

  /** Port `setActive` (:139-163): butuh config dengan `credentials.apiKey`. */
  async setActive(orgId: string, identifier: string | null) {
    if (!identifier) {
      this.db.update(organizations)
        .set({ activeContentPackIdentifier: null })
        .where(eq(organizations.id, orgId))
        .run();
      return { isActive: false };
    }
    this.assertKnown(identifier);
    const row = this.getRow(orgId, identifier);
    if (!row?.credentials) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Content pack belum dikonfigurasi untuk organisasi ini.');
    }
    let hasApiKey = false;
    try {
      const parsed = JSON.parse(await decryptSecret(row.credentials, this.encryptionKey));
      hasApiKey = typeof parsed?.apiKey === 'string' && parsed.apiKey.trim().length > 0;
    } catch {
      hasApiKey = false;
    }
    if (!hasApiKey) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Kredensial content pack tidak lengkap.');
    }
    const qualified = `${row.identifier}@${row.version}`;
    this.db.update(organizations)
      .set({ activeContentPackIdentifier: qualified })
      .where(eq(organizations.id, orgId))
      .run();
    return { identifier, isActive: true };
  }

  delete(orgId: string, identifier: string): boolean {
    const result = this.db
      .delete(contentPackConfigs)
      .where(
        and(
          eq(contentPackConfigs.organizationId, orgId),
          eq(contentPackConfigs.identifier, identifier),
        ),
      )
      .returning({ id: contentPackConfigs.id })
      .all();
    const active = this.activePointer(orgId);
    if (result.length > 0 && active && (active === identifier || active.startsWith(`${identifier}@`))) {
      this.db.update(organizations)
        .set({ activeContentPackIdentifier: null })
        .where(eq(organizations.id, orgId))
        .run();
    }
    return result.length > 0;
  }
}
