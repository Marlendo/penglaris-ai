import { and, asc, desc, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { aiOrgProviderConfigs, aiSpendLogs, featuredProviders } from '@penglaris/db';
import { decryptSecret, encryptSecret, isEncrypted } from '../lib/encryption';
import { randomToken } from '../lib/crypto';
import { AI_CATALOG_BY_ID, AI_PROVIDER_CATALOG, type AiCatalogEntry } from '../lib/ai-provider-catalog';
import { assertProviderWritable } from '../lib/provider-lifecycle';

type ConfigRow = typeof aiOrgProviderConfigs.$inferSelect;

export interface AiConfigInput {
  credentials?: Record<string, string>;
  extraConfig?: Record<string, string>;
  defaultModel?: string;
  reasoningModel?: string;
  budgetMonthlyCap?: number;
  budgetDailyCap?: number;
  budgetAlertThresholdPct?: number;
  enabled?: boolean;
  isActive?: boolean;
  version?: string;
}

/** Metadata saja: `credentials` dan `extraConfig` TIDAK PERNAH dikirim ke HTTP. */
function toMetadata(row: ConfigRow, catalog?: AiCatalogEntry) {
  return {
    id: row.id,
    identifier: row.identifier,
    version: row.version,
    enabled: row.enabled ?? false,
    isActive: row.isActive ?? false,
    defaultModel: row.defaultModel,
    reasoningModel: row.reasoningModel,
    budgetMonthlyCap: row.budgetMonthlyCap,
    budgetDailyCap: row.budgetDailyCap,
    budgetAlertThresholdPct: row.budgetAlertThresholdPct,
    hasCredentials: Boolean(row.credentials),
    hasExtraConfig: Boolean(row.extraConfig),
    kind: catalog?.kind ?? null,
    lifecycle: catalog?.lifecycle ?? 'active',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class AiSettingsService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly encryptionKey?: string,
    private readonly catalogMap: ReadonlyMap<string, AiCatalogEntry> = AI_CATALOG_BY_ID,
  ) {}

  private assertConfigurable(identifier: string): AiCatalogEntry {
    const entry = this.catalogMap.get(identifier);
    if (!entry) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Provider AI tidak dikenali.');
    }
    assertProviderWritable(entry.lifecycle);
    return entry;
  }

  /** Resolusi kredensial internal server-side; TIDAK ADA fallback env AI-key. */
  async resolveCredentials(orgId: string, identifier: string): Promise<Record<string, string> | null> {
    const row = this.db
      .select()
      .from(aiOrgProviderConfigs)
      .where(
        and(
          eq(aiOrgProviderConfigs.organizationId, orgId),
          eq(aiOrgProviderConfigs.identifier, identifier),
          eq(aiOrgProviderConfigs.enabled, true),
        ),
      )
      .get();
    if (!row?.credentials || !isEncrypted(row.credentials)) return null;
    try {
      const parsed = JSON.parse(await decryptSecret(row.credentials, this.encryptionKey));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      return parsed as Record<string, string>;
    } catch {
      return null;
    }
  }

  /**
   * Satu-satunya penentu status AI per-org: ada config org aktif dengan
   * kredensial v2: yang dapat didekripsi dan lifecycle katalog active.
   * Tidak membaca env AI apa pun — tanpa provider org, AI = off.
   */
  async isAiEnabled(orgId: string): Promise<boolean> {
    const active = this.db
      .select()
      .from(aiOrgProviderConfigs)
      .where(
        and(
          eq(aiOrgProviderConfigs.organizationId, orgId),
          eq(aiOrgProviderConfigs.enabled, true),
          eq(aiOrgProviderConfigs.isActive, true),
        ),
      )
      .get();
    if (!active) return false;
    const entry = this.catalogMap.get(active.identifier);
    if (!entry || entry.lifecycle !== 'active') return false;
    if (!active.credentials || !isEncrypted(active.credentials)) return false;
    try {
      const parsed = JSON.parse(await decryptSecret(active.credentials, this.encryptionKey));
      return Boolean(parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0);
    } catch {
      return false;
    }
  }

  catalog(orgId?: string) {
    const featured = orgId
      ? new Map(
          this.db
            .select()
            .from(featuredProviders)
            .where(eq(featuredProviders.domain, 'ai'))
            .all()
            .map((row) => [row.providerId, row.sortOrder]),
        )
      : new Map<string, number>();
    return AI_PROVIDER_CATALOG.map((entry) => ({
      ...entry,
      featured: featured.has(entry.providerId),
      sortOrder: featured.get(entry.providerId) ?? null,
    }));
  }

  private configs(orgId: string) {
    return this.db
      .select()
      .from(aiOrgProviderConfigs)
      .where(eq(aiOrgProviderConfigs.organizationId, orgId))
      .orderBy(asc(aiOrgProviderConfigs.createdAt))
      .all();
  }

  async configSummary(orgId: string) {
    const rows = this.configs(orgId);
    const active = rows.find((r) => r.isActive && r.enabled) ?? null;
    return {
      active: active ? toMetadata(active, this.catalogMap.get(active.identifier)) : null,
      providers: rows.map((r) => toMetadata(r, this.catalogMap.get(r.identifier))),
      aiReady: await this.isAiEnabled(orgId),
    };
  }

  async upsertConfig(orgId: string, identifier: string, input: AiConfigInput) {
    const entry = this.assertConfigurable(identifier);
    const version = input.version ?? entry.version;
    const credentials =
      input.credentials && Object.keys(input.credentials).length > 0
        ? await encryptSecret(JSON.stringify(input.credentials), this.encryptionKey)
        : undefined;
    const extraConfig =
      input.extraConfig && Object.keys(input.extraConfig).length > 0
        ? await encryptSecret(JSON.stringify(input.extraConfig), this.encryptionKey)
        : undefined;

    const existing = this.db
      .select()
      .from(aiOrgProviderConfigs)
      .where(
        and(
          eq(aiOrgProviderConfigs.organizationId, orgId),
          eq(aiOrgProviderConfigs.identifier, identifier),
          eq(aiOrgProviderConfigs.version, version),
        ),
      )
      .get();

    if (existing) {
      this.db
        .update(aiOrgProviderConfigs)
        .set({
          ...(credentials !== undefined ? { credentials } : {}),
          ...(extraConfig !== undefined ? { extraConfig } : {}),
          ...(input.defaultModel !== undefined ? { defaultModel: input.defaultModel } : {}),
          ...(input.reasoningModel !== undefined ? { reasoningModel: input.reasoningModel } : {}),
          ...(input.budgetMonthlyCap !== undefined ? { budgetMonthlyCap: input.budgetMonthlyCap } : {}),
          ...(input.budgetDailyCap !== undefined ? { budgetDailyCap: input.budgetDailyCap } : {}),
          ...(input.budgetAlertThresholdPct !== undefined ? { budgetAlertThresholdPct: input.budgetAlertThresholdPct } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
          updatedAt: new Date(),
        })
        .where(eq(aiOrgProviderConfigs.id, existing.id))
        .run();
      if (input.isActive === true) this.setActive(orgId, identifier, version);
      return toMetadata(
        this.db.select().from(aiOrgProviderConfigs).where(eq(aiOrgProviderConfigs.id, existing.id)).get()!,
        entry,
      );
    }

    const first = this.configs(orgId).length === 0;
    const activate = input.isActive ?? first;
    if (activate) this.clearActive(orgId);
    const created = this.db
      .insert(aiOrgProviderConfigs)
      .values({
        id: randomToken(16),
        organizationId: orgId,
        identifier,
        version,
        enabled: input.enabled ?? true,
        isActive: activate,
        credentials: credentials ?? null,
        extraConfig: extraConfig ?? null,
        defaultModel: input.defaultModel ?? null,
        reasoningModel: input.reasoningModel ?? null,
        budgetMonthlyCap: input.budgetMonthlyCap ?? null,
        budgetDailyCap: input.budgetDailyCap ?? null,
        budgetAlertThresholdPct: input.budgetAlertThresholdPct ?? null,
      })
      .returning()
      .get();
    return toMetadata(created, entry);
  }

  private clearActive(orgId: string): void {
    this.db
      .update(aiOrgProviderConfigs)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(aiOrgProviderConfigs.organizationId, orgId))
      .run();
  }

  setActive(orgId: string, identifier: string, version?: string): { identifier: string; isActive: true } {
    this.assertConfigurable(identifier);
    const conditions = [
      eq(aiOrgProviderConfigs.organizationId, orgId),
      eq(aiOrgProviderConfigs.identifier, identifier),
    ];
    if (version) conditions.push(eq(aiOrgProviderConfigs.version, version));
    const target = this.db.select().from(aiOrgProviderConfigs).where(and(...conditions)).get();
    if (!target) {
      throw new AppError(404, 'NOT_FOUND', 'Konfigurasi provider AI tidak ditemukan.');
    }
    if (!target.credentials || !isEncrypted(target.credentials)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Kredensial terenkripsi diperlukan sebelum mengaktifkan provider.');
    }
    this.clearActive(orgId);
    this.db
      .update(aiOrgProviderConfigs)
      .set({ isActive: true, enabled: true, updatedAt: new Date() })
      .where(eq(aiOrgProviderConfigs.id, target.id))
      .run();
    return { identifier, isActive: true };
  }

  deleteConfig(orgId: string, identifier: string): { success: true } {
    const rows = this.db
      .select()
      .from(aiOrgProviderConfigs)
      .where(and(eq(aiOrgProviderConfigs.organizationId, orgId), eq(aiOrgProviderConfigs.identifier, identifier)))
      .all();
    if (rows.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Konfigurasi provider AI tidak ditemukan.');
    }
    for (const row of rows) {
      this.db.delete(aiOrgProviderConfigs).where(eq(aiOrgProviderConfigs.id, row.id)).run();
    }
    return { success: true };
  }

  async status(orgId: string) {
    const rows = this.configs(orgId);
    const active = rows.find((r) => r.isActive && r.enabled) ?? null;
    const enabled = await this.isAiEnabled(orgId);
    const counts = { direct: 0, hub: 0, action: 0 };
    for (const entry of AI_PROVIDER_CATALOG) counts[entry.kind] += 1;
    return {
      enabled,
      hasActiveProvider: Boolean(active),
      activeProvider: active ? active.identifier : null,
      providers: {
        catalog: AI_PROVIDER_CATALOG.length,
        ...counts,
        configured: rows.length,
        activeLifecycleConfigured: rows.filter((r) => this.catalogMap.get(r.identifier)?.lifecycle === 'active').length,
      },
    };
  }

  /** Read-only spend log milik org (tanpa OrganizationId/userId mentah). */
  spendLogs(orgId: string, limit = 50) {
    return this.db
      .select({
        id: aiSpendLogs.id,
        provider: aiSpendLogs.provider,
        model: aiSpendLogs.model,
        scope: aiSpendLogs.scope,
        inputTokens: aiSpendLogs.inputTokens,
        outputTokens: aiSpendLogs.outputTokens,
        costUsd: aiSpendLogs.costUsd,
        createdAt: aiSpendLogs.createdAt,
      })
      .from(aiSpendLogs)
      .where(eq(aiSpendLogs.organizationId, orgId))
      .orderBy(desc(aiSpendLogs.createdAt))
      .limit(Math.min(Math.max(limit, 1), 100))
      .all()
      .map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }
}
