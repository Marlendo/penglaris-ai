import { and, asc, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import { aiOrgProviderConfigs, orgDefaultModels, type LocalDbClient } from '@penglaris/db';
import { AI_CATALOG_BY_ID, type AiCatalogEntry } from '../lib/ai-provider-catalog';
import { assertProviderWritable } from '../lib/provider-lifecycle';

/** `AI_MODEL_CATEGORIES` (libraries/nestjs-libraries/src/ai/defaults/default-categories.ts:3-8). */
export const AI_MODEL_CATEGORIES = [
  'low-reasoning',
  'high-reasoning',
  'vision',
  'workflow',
] as const;
export type AiModelCategory = (typeof AI_MODEL_CATEGORIES)[number];

export interface SetModelDefaultInput {
  providerId: string;
  version?: string;
  model?: string;
  settings?: Record<string, unknown>;
}

function assertCategory(category: string): AiModelCategory {
  const match = AI_MODEL_CATEGORIES.find((c) => c === category);
  if (!match) throw new AppError(400, 'VALIDATION_ERROR', 'Kategori model AI tidak dikenali.');
  return match;
}

function rowShape(row: typeof orgDefaultModels.$inferSelect) {
  return {
    providerId: row.providerId,
    version: row.version,
    ...(row.model !== null ? { model: row.model } : {}),
    ...(row.settings !== null ? { settings: row.settings } : {}),
  };
}

/**
 * Preferensi default model per-org (phase 4x). Port
 * `org-ai-settings.controller.ts:107-140` + `ai-defaults.service.ts:130-168` +
 * `org-default-model.repository.ts:12-66` pada tabel `org_default_models`
 * (`channels.ts:230-248`, unique `(organizationId, domain, category)`).
 *
 * Hanya preferensi lokal: TIDAK ada auto-pick / `listModels` / Redis / env AI
 * fallback. Invariant 4k tetap — menyimpan preferensi tidak mengaktifkan AI.
 */
export class AiModelDefaultsService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly catalogMap: ReadonlyMap<string, AiCatalogEntry> = AI_CATALOG_BY_ID,
  ) {}

  /** `GET /settings/ai/defaults`: 4 slot, `source: 'stored' | null`. */
  list(orgId: string) {
    const rows = this.db
      .select()
      .from(orgDefaultModels)
      .where(and(eq(orgDefaultModels.organizationId, orgId), eq(orgDefaultModels.domain, 'ai')))
      .orderBy(asc(orgDefaultModels.category))
      .all();
    const byCategory = new Map(rows.map((row) => [row.category, row]));
    return {
      categories: AI_MODEL_CATEGORIES.map((category) => {
        const row = byCategory.get(category);
        return { category, ...(row ? rowShape(row) : {}), source: row ? ('stored' as const) : null };
      }),
    };
  }

  /**
   * `GET /settings/ai/defaults/catalog`: opsi lokal dari provider AI org yang
   * enabled & berkredensial v2:, dibatasi pada katalog 4k. Tanpa `model`
   * (enumeration model butuh `listModels` / outbound) dan tanpa env fallback.
   */
  catalog(orgId: string, category: string) {
    const safeCategory = assertCategory(category);
    const configs = this.db
      .select()
      .from(aiOrgProviderConfigs)
      .where(
        and(
          eq(aiOrgProviderConfigs.organizationId, orgId),
          eq(aiOrgProviderConfigs.enabled, true),
        ),
      )
      .orderBy(asc(aiOrgProviderConfigs.createdAt))
      .all();
    const options = configs
      .filter((row) => row.credentials?.startsWith('v2:'))
      .map((row) => this.catalogMap.get(row.identifier))
      .filter((entry): entry is AiCatalogEntry => Boolean(entry))
      .filter((entry) => entry.lifecycle === 'active')
      .map((entry) => ({
        providerId: entry.providerId,
        version: entry.version,
        label: entry.name === entry.providerId ? entry.providerId : `${entry.providerId} - ${entry.name}`,
      }));
    return { category: safeCategory, options };
  }

  private assertKnownProvider(providerId: string, version?: string): AiCatalogEntry {
    const entry = this.catalogMap.get(providerId);
    if (!entry) throw new AppError(400, 'VALIDATION_ERROR', 'Provider AI tidak dikenali.');
    assertProviderWritable(entry.lifecycle);
    if (version !== undefined && version !== entry.version) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Versi provider tidak tersedia di katalog.');
    }
    return entry;
  }

  /** `PUT /settings/ai/defaults/:category` — upsert scoped org. */
  set(orgId: string, category: string, body: SetModelDefaultInput) {
    const safeCategory = assertCategory(category);
    const entry = this.assertKnownProvider(body.providerId, body.version);
    const values = {
      providerId: entry.providerId,
      version: body.version ?? entry.version,
      model: body.model ?? null,
      // Kolom Drizzle memakai `mode: 'json'` → serialize otomatis, jangan JSON.stringify manual.
      settings: body.settings ?? null,
      updatedAt: new Date(),
    };
    const existing = this.db
      .select({ id: orgDefaultModels.id })
      .from(orgDefaultModels)
      .where(
        and(
          eq(orgDefaultModels.organizationId, orgId),
          eq(orgDefaultModels.domain, 'ai'),
          eq(orgDefaultModels.category, safeCategory),
        ),
      )
      .get();
    if (existing) {
      this.db.update(orgDefaultModels).set(values).where(eq(orgDefaultModels.id, existing.id)).run();
    } else {
      this.db.insert(orgDefaultModels).values({
        organizationId: orgId,
        domain: 'ai',
        category: safeCategory,
        ...values,
      }).run();
    }
    return { category: safeCategory, success: true };
  }

  /** `DELETE /settings/ai/defaults/:category` — reset ke Auto. */
  clear(orgId: string, category: string) {
    const safeCategory = assertCategory(category);
    const result = this.db
      .delete(orgDefaultModels)
      .where(
        and(
          eq(orgDefaultModels.organizationId, orgId),
          eq(orgDefaultModels.domain, 'ai'),
          eq(orgDefaultModels.category, safeCategory),
        ),
      )
      .returning({ id: orgDefaultModels.id })
      .all();
    if (result.length === 0) throw new AppError(404, 'NOT_FOUND', 'Default model tidak ditemukan.');
    return { category: safeCategory, success: true };
  }
}
