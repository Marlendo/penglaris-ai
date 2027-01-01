import { and, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import { orgVpnConfigs, type LocalDbClient } from '@penglaris/db';
import { encryptSecret } from '../lib/encryption';
import { vpnCatalog } from '../lib/extended-config-catalogs';

type Row = typeof orgVpnConfigs.$inferSelect;

function shape(row: Row) {
  let regions: string[] = [];
  if (row.regions) {
    try {
      const parsed = JSON.parse(row.regions);
      if (Array.isArray(parsed)) regions = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      regions = [];
    }
  }
  return {
    id: row.id,
    identifier: row.identifier,
    version: row.version,
    name: row.name,
    enabled: row.enabled,
    hasCredentials: Boolean(row.credentials),
    regions,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * OrgVpnConfig CRUD scoped org (phase 4u). Port
 * `org-vpn-config.service.ts:192-262` (+ repository upsert/delete):
 * `credentials` terenkripsi v2:, `regions` JSON string array, toggle enabled
 * tidak menghapus secret. Tidak ada env fallback untuk kredensial VPN dan
 * TIDAK ada pemasangan proxy egress ke channel (detail `@3.7` orphan-clearing
 * serta `VpnDispatcherService` menyusul di fase provider lanjutan).
 */
export class VpnConfigService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly encryptionKey?: string,
  ) {}

  catalog() {
    return vpnCatalog();
  }

  private assertKnown(identifier: string): void {
    if (!vpnCatalog().some((c) => c.identifier === identifier)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Provider VPN tidak dikenali.');
    }
  }

  private getRow(orgId: string, identifier: string): Row | undefined {
    return this.db
      .select()
      .from(orgVpnConfigs)
      .where(
        and(eq(orgVpnConfigs.organizationId, orgId), eq(orgVpnConfigs.identifier, identifier)),
      )
      .get();
  }

  list(orgId: string) {
    return this.db
      .select()
      .from(orgVpnConfigs)
      .where(eq(orgVpnConfigs.organizationId, orgId))
      .orderBy(orgVpnConfigs.identifier)
      .all()
      .map(shape);
  }

  async upsert(
    orgId: string,
    identifier: string,
    data: {
      name?: string;
      credentials?: Record<string, string>;
      regions?: string[];
      enabled?: boolean;
    },
  ) {
    this.assertKnown(identifier);
    const existing = this.getRow(orgId, identifier);
    const credentials =
      data.credentials && Object.keys(data.credentials).length > 0
        ? await encryptSecret(JSON.stringify(data.credentials), this.encryptionKey)
        : undefined;

    const row = existing
      ? this.db
          .update(orgVpnConfigs)
          .set({
            ...(data.name !== undefined ? { name: data.name } : {}),
            ...(credentials !== undefined ? { credentials } : {}),
            ...(data.regions !== undefined ? { regions: JSON.stringify(data.regions) } : {}),
            ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
            updatedAt: new Date(),
          })
          .where(eq(orgVpnConfigs.id, existing.id))
          .returning()
          .get()
      : this.db
          .insert(orgVpnConfigs)
          .values({
            organizationId: orgId,
            identifier,
            version: 'v1',
            name: data.name ?? null,
            credentials: credentials ?? null,
            regions: data.regions !== undefined ? JSON.stringify(data.regions) : null,
            enabled: data.enabled ?? false,
          })
          .returning()
          .get();
    return shape(row);
  }

  delete(orgId: string, identifier: string): boolean {
    const result = this.db
      .delete(orgVpnConfigs)
      .where(
        and(eq(orgVpnConfigs.organizationId, orgId), eq(orgVpnConfigs.identifier, identifier)),
      )
      .returning({ id: orgVpnConfigs.id })
      .all();
    return result.length > 0;
  }
}
