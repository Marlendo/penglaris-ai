import { and, asc, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import {
  commsProviderConfigs,
  commsUserLinks,
  userProfiles,
  users,
  type LocalDbClient,
} from '@penglaris/db';
import { encryptSecret } from '../lib/encryption';
import { randomToken } from '../lib/crypto';
import { commsCatalog } from '../lib/extended-config-catalogs';

const INTERNAL_CREDENTIAL_KEYS = new Set(['webhookSecret']);

type CommsRow = typeof commsProviderConfigs.$inferSelect;

function shapeConfig(row: CommsRow) {
  const extra = (row.extraConfig ?? {}) as Record<string, unknown>;
  return {
    id: row.id,
    identifier: row.identifier,
    version: row.version,
    enabled: row.enabled,
    hasCredentials: Boolean(row.credentials),
    // Hanya flag non-rahasia; `webhookToken`, `credentials`, `syncCursor`,
    // dan pesan error vendor tidak pernah dikembalikan ke klien.
    platformApp: extra.platformApp === true,
    webhookRegistered: extra.webhookRegistered === true,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Config Comms per-org per-provider (phase 4u). Port
 * `comms-config.service.ts:117-266,391-402` & `comms-config.repository.ts`:
 * upsert menyimpan `credentials` terenkripsi, menggabungkan kredensial lama
 * agar toggle `enabled` tidak menghapus secret, dan men-stable-kan
 * `webhookToken` (CSPRNG) per baris. Webhook registration, provisioning,
 * platform-connect & OAuth handshake TIDAK dijalankan di phase ini.
 *
 * Env bootstrap (`comms-platform-env.ts`) BUKAN runtime env fallback:
 * `resolveAdapter` hanya membaca baris DB org; env hanya dipakai saat
 * platform-connect/OAuth eksplisit (ditunda) → di sini hanya indikator
 * `platformConfigured` (presence boolean) di katalog.
 */
export class CommsConfigService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly encryptionKey?: string,
  ) {}

  catalog() {
    return commsCatalog();
  }

  private assertKnown(identifier: string): void {
    if (!commsCatalog().some((c) => c.identifier === identifier)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Provider comms tidak dikenali.');
    }
  }

  list(orgId: string) {
    return this.db
      .select()
      .from(commsProviderConfigs)
      .where(eq(commsProviderConfigs.organizationId, orgId))
      .orderBy(asc(commsProviderConfigs.identifier))
      .all()
      .map(shapeConfig);
  }

  private getRow(orgId: string, identifier: string): CommsRow | undefined {
    return this.db
      .select()
      .from(commsProviderConfigs)
      .where(
        and(
          eq(commsProviderConfigs.organizationId, orgId),
          eq(commsProviderConfigs.identifier, identifier),
        ),
      )
      .get();
  }

  /** `GET /settings/comms/config` — providers + links (member picker ditunda). */
  config(orgId: string) {
    return { providers: this.list(orgId), links: this.listLinks(orgId) };
  }

  async upsert(
    orgId: string,
    identifier: string,
    data: {
      credentials?: Record<string, string>;
      enabled?: boolean;
      extraConfig?: Record<string, unknown>;
    },
  ) {
    this.assertKnown(identifier);
    const existing = this.getRow(orgId, identifier);
    const extraConfig: Record<string, unknown> = {
      ...((existing?.extraConfig as Record<string, unknown>) ?? {}),
      ...(data.extraConfig ?? {}),
    };
    delete extraConfig.webhookError;

    // Tanpa dekripsi kredensial lama di phase ini, kiriman credentials dianggap
    // mengganti bagikan kredensial (internal webhookSecret tidak diterima DTO).
    let credentials: string | undefined;
    if (data.credentials) {
      const merged: Record<string, string> = {};
      for (const [key, value] of Object.entries(data.credentials)) {
        if (INTERNAL_CREDENTIAL_KEYS.has(key)) continue;
        const trimmed = value.trim();
        if (trimmed) merged[key] = trimmed;
      }
      if (Object.keys(merged).length > 0) {
        credentials = await encryptSecret(JSON.stringify(merged), this.encryptionKey);
      }
    }

    const webhookToken = existing?.webhookToken ?? randomToken(16);
    const row = existing
      ? this.db
          .update(commsProviderConfigs)
          .set({
            ...(credentials !== undefined ? { credentials } : {}),
            ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
            extraConfig,
            updatedAt: new Date(),
          })
          .where(eq(commsProviderConfigs.id, existing.id))
          .returning()
          .get()
      : this.db
          .insert(commsProviderConfigs)
          .values({
            organizationId: orgId,
            identifier,
            version: 'v1',
            credentials: credentials ?? null,
            extraConfig,
            webhookToken,
            enabled: data.enabled ?? true,
          })
          .returning()
          .get();
    return shapeConfig(row);
  }

  delete(orgId: string, identifier: string): boolean {
    const result = this.db
      .delete(commsProviderConfigs)
      .where(
        and(
          eq(commsProviderConfigs.organizationId, orgId),
          eq(commsProviderConfigs.identifier, identifier),
        ),
      )
      .returning({ id: commsProviderConfigs.id })
      .all();
    return result.length > 0;
  }

  /**
   * CommsUserLink read-only (`comms-link.service.ts:40-55`): hanya list/get
   * milik org, tanpa `connectCode` (secret sekali pakai), `externalUserId`,
   * `externalChannelId`, maupun `organizationId`. Pembuatan/klaim link butuh
   * OAuth / connect-code handshake → ditunda.
   */
  listLinks(orgId: string) {
    const rows = this.db
      .select({
        link: commsUserLinks,
        identifier: commsProviderConfigs.identifier,
        email: users.email,
        name: userProfiles.name,
      })
      .from(commsUserLinks)
      .innerJoin(commsProviderConfigs, eq(commsUserLinks.configId, commsProviderConfigs.id))
      .innerJoin(users, eq(commsUserLinks.userId, users.id))
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(commsUserLinks.organizationId, orgId))
      .orderBy(asc(commsUserLinks.createdAt))
      .all();
    return rows.map(({ link, identifier, email, name }) => ({
      id: link.id,
      identifier,
      userId: link.userId,
      userEmail: email,
      userName: name ?? undefined,
      status: link.status,
      externalDisplayName: link.externalDisplayName ?? undefined,
      agentChatEnabled: link.agentChatEnabled,
      categories: link.categories ?? {},
      connectCodeExpiresAt: link.connectCodeExpiresAt?.toISOString() ?? undefined,
      linkedAt: link.linkedAt?.toISOString() ?? undefined,
    }));
  }

  getLink(orgId: string, id: string) {
    return this.listLinks(orgId).find((link) => link.id === id) ?? null;
  }
}
