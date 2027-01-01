import { and, asc, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import { mediaProviderConfigs, orgDefaultModels, type LocalDbClient } from '@penglaris/db';

/**
 * `AI_MEDIA_CATEGORIES` persis
 * (libraries/nestjs-libraries/src/ai/defaults/default-categories.ts:10-28).
 */
export const AI_MEDIA_CATEGORIES = [
  'text-to-speech',
  'text-to-music',
  'text-to-image',
  'text-to-video',
  'image-to-image',
  'image-to-video',
  'image-upscale',
  'image-bg-remove',
  'image-inpaint',
  'image-outpaint',
  'image-focal-point',
  'image-slide',
  'video-avatar',
  'video-caption',
  'video-to-video',
  'video-background',
  'video-upscale',
] as const;
export type AiMediaCategory = (typeof AI_MEDIA_CATEGORIES)[number];

export interface SetMediaDefaultInput {
  providerId: string;
  version?: string;
  model?: string;
  settings?: Record<string, unknown>;
}

const IDENTIFIER = /^[a-z0-9][a-z0-9._-]*$/i;
const VERSION = /^v\d+$/i;

function assertCategory(category: string): AiMediaCategory {
  const match = AI_MEDIA_CATEGORIES.find((c) => c === category);
  if (!match) throw new AppError(400, 'VALIDATION_ERROR', 'Kategori default media tidak dikenali.');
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
 * Preferensi default media per-org (phase 4y). Pasangan domain `'media'` dari 4x
 * pada tabel yang sama `org_default_models` (`channels.ts:230-248`, unique
 * `(organizationId, domain, category)`).
 *
 * Port `media-defaults.controller.ts:14-46` +
 * `media-defaults.service.ts:27-91` + `org-default-model.repository.ts:12-66`.
 * Tidak ada katalog provider media generasi di port ini → validasi `providerId`/
 * `version` hanya bentuk, `model` hanya bentuk; katalog opsi lokal dari
 * `media_provider_configs` org. TANPA outbound, `listModels`, Redis, env fallback.
 */
export class MediaDefaultsService {
  constructor(private readonly db: LocalDbClient) {}

  /** `GET /settings/content/media-defaults`: 17 slot, `source: 'stored' | null`. */
  list(orgId: string) {
    const rows = this.db
      .select()
      .from(orgDefaultModels)
      .where(and(eq(orgDefaultModels.organizationId, orgId), eq(orgDefaultModels.domain, 'media')))
      .orderBy(asc(orgDefaultModels.category))
      .all();
    const byCategory = new Map(rows.map((row) => [row.category, row]));
    return {
      categories: AI_MEDIA_CATEGORIES.map((category) => {
        const row = byCategory.get(category);
        return { category, ...(row ? rowShape(row) : {}), source: row ? ('stored' as const) : null };
      }),
    };
  }

  /**
   * `GET /settings/content/media-defaults/catalog`: opsi lokal dari
   * `mediaProviderConfigs` org yang enabled & berkredensial `v2:`. Tanpa `model`
   * atau `fields` (butuh metadata/listModels kernel yang tidak ada di port ini).
   */
  catalog(orgId: string, category: string) {
    const safeCategory = assertCategory(category);
    const configs = this.db
      .select()
      .from(mediaProviderConfigs)
      .where(
        and(
          eq(mediaProviderConfigs.organizationId, orgId),
          eq(mediaProviderConfigs.enabled, true),
        ),
      )
      .orderBy(asc(mediaProviderConfigs.createdAt))
      .all();
    const options = configs
      .filter((row) => Boolean(row.credentials?.startsWith('v2:')))
      .map((row) => ({
        providerId: row.identifier,
        version: row.version,
        label: row.identifier,
      }));
    return { category: safeCategory, options };
  }

  /** `PUT /settings/content/media-defaults/:category` — upsert scoped org + domain. */
  set(orgId: string, category: string, body: SetMediaDefaultInput) {
    const safeCategory = assertCategory(category);
    if (!IDENTIFIER.test(body.providerId) || body.providerId.length > 128) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Identifier provider media tidak valid.');
    }
    const version = body.version ?? 'v1';
    if (!VERSION.test(version) || version.length > 30) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Versi provider tidak valid.');
    }
    const values = {
      providerId: body.providerId,
      version,
      model: body.model ?? null,
      // Kolom Drizzle `mode: 'json'` → serialize otomatis.
      settings: body.settings ?? null,
      updatedAt: new Date(),
    };
    const existing = this.db
      .select({ id: orgDefaultModels.id })
      .from(orgDefaultModels)
      .where(
        and(
          eq(orgDefaultModels.organizationId, orgId),
          eq(orgDefaultModels.domain, 'media'),
          eq(orgDefaultModels.category, safeCategory),
        ),
      )
      .get();
    if (existing) {
      this.db.update(orgDefaultModels).set(values).where(eq(orgDefaultModels.id, existing.id)).run();
    } else {
      this.db.insert(orgDefaultModels).values({
        organizationId: orgId,
        domain: 'media',
        category: safeCategory,
        ...values,
      }).run();
    }
    return { category: safeCategory, success: true };
  }

  /** `DELETE /settings/content/media-defaults/:category` — reset ke Auto. */
  clear(orgId: string, category: string) {
    const safeCategory = assertCategory(category);
    const result = this.db
      .delete(orgDefaultModels)
      .where(
        and(
          eq(orgDefaultModels.organizationId, orgId),
          eq(orgDefaultModels.domain, 'media'),
          eq(orgDefaultModels.category, safeCategory),
        ),
      )
      .returning({ id: orgDefaultModels.id })
      .all();
    if (result.length === 0) throw new AppError(404, 'NOT_FOUND', 'Default media tidak ditemukan.');
    return { category: safeCategory, success: true };
  }
}
