import { and, asc, desc, eq } from 'drizzle-orm';
import { aiBrandProfiles, type LocalDbClient } from '@penglaris/db';

export type BrandRow = typeof aiBrandProfiles.$inferSelect;

export interface BrandWrite {
  name?: string;
  instructions?: string | null;
  language?: string | null;
  platformInstructions?: Record<string, unknown>;
  languageProfiles?: Record<string, unknown>;
  enabled?: boolean;
  logoFileIds?: string[];
  palette?: string[];
  fontFamilies?: string[];
  preferredFormats?: string[];
  introFileId?: string | null;
  outroFileId?: string | null;
  customFonts?: unknown[];
  enforcement?: Record<string, unknown>;
  assets?: unknown[];
}

/** Whitelist respons: tidak membocorkan organizationId / internal join key. */
export function shapeBrand(row: BrandRow) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    instructions: row.instructions,
    language: row.language,
    platformInstructions: row.platformInstructions,
    languageProfiles: row.languageProfiles,
    enabled: row.enabled,
    isDefault: row.isDefault,
    logoFileIds: row.logoFileIds,
    palette: row.palette,
    fontFamilies: row.fontFamilies,
    preferredFormats: row.preferredFormats,
    introFileId: row.introFileId,
    outroFileId: row.outroFileId,
    customFonts: row.customFonts,
    enforcement: row.enforcement,
    assets: row.assets,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Port slug dari brands.service.ts:29-35 (tanpa transliterasi karangan). */
export function brandSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Brands scoped org (phase 4s). Port `BrandsService` +
 * `BrandsRepository`: urutan isDefault DESC, createdAt ASC; brand pertama
 * otomatis menjadi default; menghapus default mempromosikan brand tersisa
 * pertama (brands.service.ts:63-75, brands.repository.ts:12-18,85-110).
 * Tidak ada kolom deletedAt di `ai_brand_profiles` → delete fisik (Prisma
 * legacy `deleteBrand` juga hard delete).
 */
export class BrandsService {
  constructor(private readonly db: LocalDbClient) {}

  count(orgId: string): number {
    return this.db
      .select({ id: aiBrandProfiles.id })
      .from(aiBrandProfiles)
      .where(eq(aiBrandProfiles.organizationId, orgId))
      .all()
      .length;
  }

  list(orgId: string) {
    return this.db
      .select()
      .from(aiBrandProfiles)
      .where(eq(aiBrandProfiles.organizationId, orgId))
      .orderBy(desc(aiBrandProfiles.isDefault), asc(aiBrandProfiles.createdAt))
      .all()
      .map(shapeBrand);
  }

  get(orgId: string, id: string) {
    const row = this.db
      .select()
      .from(aiBrandProfiles)
      .where(and(eq(aiBrandProfiles.id, id), eq(aiBrandProfiles.organizationId, orgId)))
      .get();
    return row ? shapeBrand(row) : null;
  }

  create(orgId: string, data: BrandWrite & { name: string }) {
    const isDefault = this.count(orgId) === 0;
    const row = this.db
      .insert(aiBrandProfiles)
      .values({
        organizationId: orgId,
        name: data.name,
        slug: brandSlug(data.name),
        isDefault,
        enabled: data.enabled ?? true,
        instructions: data.instructions ?? null,
        language: data.language ?? null,
        platformInstructions: data.platformInstructions ?? {},
        languageProfiles: data.languageProfiles ?? {},
        logoFileIds: data.logoFileIds ?? [],
        palette: data.palette ?? [],
        fontFamilies: data.fontFamilies ?? [],
        preferredFormats: data.preferredFormats ?? [],
        customFonts: data.customFonts ?? [],
        enforcement: data.enforcement ?? {},
        assets: data.assets ?? [],
        introFileId: data.introFileId ?? null,
        outroFileId: data.outroFileId ?? null,
      })
      .returning()
      .get();
    return shapeBrand(row);
  }

  update(orgId: string, id: string, data: BrandWrite) {
    const row = this.db
      .update(aiBrandProfiles)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(aiBrandProfiles.id, id), eq(aiBrandProfiles.organizationId, orgId)))
      .returning()
      .get();
    return row ? shapeBrand(row) : null;
  }

  delete(orgId: string, id: string): boolean {
    const existing = this.db
      .select()
      .from(aiBrandProfiles)
      .where(and(eq(aiBrandProfiles.id, id), eq(aiBrandProfiles.organizationId, orgId)))
      .get();
    if (!existing) return false;
    this.db
      .delete(aiBrandProfiles)
      .where(and(eq(aiBrandProfiles.id, id), eq(aiBrandProfiles.organizationId, orgId)))
      .run();
    if (existing.isDefault) {
      const first = this.db
        .select()
        .from(aiBrandProfiles)
        .where(eq(aiBrandProfiles.organizationId, orgId))
        .orderBy(asc(aiBrandProfiles.createdAt))
        .get();
      if (first) {
        this.db
          .update(aiBrandProfiles)
          .set({ isDefault: true, updatedAt: new Date() })
          .where(eq(aiBrandProfiles.id, first.id))
          .run();
      }
    }
    return true;
  }

  setDefault(orgId: string, id: string) {
    const existing = this.db
      .select()
      .from(aiBrandProfiles)
      .where(and(eq(aiBrandProfiles.id, id), eq(aiBrandProfiles.organizationId, orgId)))
      .get();
    if (!existing) return null;
    this.db
      .update(aiBrandProfiles)
      .set({ isDefault: false, updatedAt: new Date() })
      .where(and(eq(aiBrandProfiles.organizationId, orgId), eq(aiBrandProfiles.isDefault, true)))
      .run();
    const row = this.db
      .update(aiBrandProfiles)
      .set({ isDefault: true, updatedAt: new Date() })
      .where(and(eq(aiBrandProfiles.id, id), eq(aiBrandProfiles.organizationId, orgId)))
      .returning()
      .get();
    return row ? shapeBrand(row) : null;
  }

  /** Resolusi default brand org (ai-settings.service.ts:494-498) — isDefault kolom nyata. */
  getDefault(orgId: string) {
    const row = this.db
      .select()
      .from(aiBrandProfiles)
      .where(and(eq(aiBrandProfiles.organizationId, orgId), eq(aiBrandProfiles.isDefault, true)))
      .get();
    return row ? shapeBrand(row) : null;
  }
}
