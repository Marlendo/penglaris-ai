import { and, asc, desc, eq, isNull, like } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { campaigns, designBatches, designVersions, designs, files } from '@penglaris/db';

/** Batas eksplisit serialized UTF-8 JSON; mencegah payload doc raksasa. */
export const MAX_DOC_BYTES = 1024 * 1024;
/** Padanan DESIGN_VERSIONS_KEEP_NAMED (design.service.ts:437-440). */
export const MAX_NAMED_VERSIONS = 20;
const MAX_PREVIEW_DATA_URL_BYTES = 256 * 1024;

type DesignRow = typeof designs.$inferSelect;
type VersionRow = typeof designVersions.$inferSelect;

export interface DesignInput {
  name: string;
  doc: Record<string, unknown>;
  width?: number;
  height?: number;
  previewDataUrl?: string;
  previewFileId?: string;
  campaignId?: string | null;
  batchId?: string;
}

export interface DesignPatch {
  name?: string;
  doc?: Record<string, unknown>;
  width?: number;
  height?: number;
  previewDataUrl?: string | null;
  previewFileId?: string | null;
  campaignId?: string | null;
}

export interface DesignListFilter {
  page?: number;
  limit?: number;
  query?: string;
  sort?: string;
  group?: string;
  campaignId?: string;
  batchId?: string;
}

function assertDocSize(doc: Record<string, unknown>): void {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Dokumen desain harus berupa objek JSON.');
  }
  if (Buffer.byteLength(JSON.stringify(doc), 'utf8') > MAX_DOC_BYTES) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Dokumen desain terlalu besar (maks 1 MiB).');
  }
}

function assertPreviewDataUrl(value?: string | null): void {
  if (value && Buffer.byteLength(value, 'utf8') > MAX_PREVIEW_DATA_URL_BYTES) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Pratinjau terlalu besar (maks 256 KiB).');
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/** Whitelist editor FE: tanpa organizationId, createdById, previewFileId mentah. */
function toDesign(row: DesignRow) {
  return {
    id: row.id,
    name: row.name,
    doc: row.doc,
    width: row.width,
    height: row.height,
    // Pola 4d: /files/:id/content sudah org-scoped, aman dipakai ulang.
    previewUrl: row.previewFileId ? `/files/${row.previewFileId}/content` : null,
    previewDataUrl: row.previewDataUrl,
    hasPreview: Boolean(row.previewFileId || row.previewDataUrl),
    campaignId: row.campaignId,
    batchId: row.batchId,
    mode: (row.doc as any)?.mode === 'video' ? 'video' : 'image',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toVersionMeta(row: VersionRow) {
  return {
    id: row.id,
    name: row.name,
    auto: row.auto ?? false,
    width: row.width,
    height: row.height,
    previewDataUrl: row.previewDataUrl,
    hasPreview: Boolean(row.previewDataUrl),
    createdAt: row.createdAt.toISOString(),
  };
}

function toVersionFull(row: VersionRow) {
  return { ...toVersionMeta(row), doc: row.doc };
}

export class DesignService {
  constructor(private readonly db: LocalDbClient) {}

  private scoped(orgId: string, id: string): DesignRow {
    const row = this.db
      .select()
      .from(designs)
      .where(
        and(eq(designs.id, id), eq(designs.organizationId, orgId), isNull(designs.deletedAt)),
      )
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Desain tidak ditemukan.');
    return row;
  }

  private assertReferences(orgId: string, refs: {
    previewFileId?: string | null;
    campaignId?: string | null;
    batchId?: string | null;
  }): void {
    if (refs.previewFileId) {
      const file = this.db
        .select({ id: files.id })
        .from(files)
        .where(
          and(eq(files.id, refs.previewFileId), eq(files.organizationId, orgId), isNull(files.deletedAt)),
        )
        .get();
      if (!file) throw new AppError(404, 'NOT_FOUND', 'Berkas pratinjau tidak ditemukan.');
    }
    if (refs.campaignId) {
      const campaign = this.db
        .select({ id: campaigns.id })
        .from(campaigns)
        .where(and(eq(campaigns.id, refs.campaignId), eq(campaigns.organizationId, orgId)))
        .get();
      if (!campaign) throw new AppError(404, 'NOT_FOUND', 'Kampanye tidak ditemukan.');
    }
    if (refs.batchId) {
      const batch = this.db
        .select({ id: designBatches.id })
        .from(designBatches)
        .where(and(eq(designBatches.id, refs.batchId), eq(designBatches.organizationId, orgId)))
        .get();
      if (!batch) throw new AppError(404, 'NOT_FOUND', 'Batch desain tidak ditemukan.');
    }
  }

  list(orgId: string, filter: DesignListFilter = {}) {
    const conditions = [eq(designs.organizationId, orgId), isNull(designs.deletedAt)];
    if (filter.campaignId) conditions.push(eq(designs.campaignId, filter.campaignId));
    if (filter.batchId) conditions.push(eq(designs.batchId, filter.batchId));
    if (filter.group === 'root') conditions.push(isNull(designs.batchId));
    const search = filter.query?.trim();
    if (search) conditions.push(like(designs.name, `%${escapeLike(search)}%`));

    const page = Math.max(1, Math.floor(filter.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.floor(filter.limit ?? 20)));
    const order =
      filter.sort === 'name'
        ? [asc(designs.name), asc(designs.id)]
        : filter.sort === 'newest' || filter.sort === 'recent'
          ? [desc(designs.createdAt), asc(designs.id)]
          : [desc(designs.updatedAt), asc(designs.id)];

    const where = and(...conditions);
    const rows = this.db
      .select()
      .from(designs)
      .where(where)
      .orderBy(...order)
      .limit(limit)
      .offset((page - 1) * limit)
      .all();
    const total = this.db
      .select({ id: designs.id })
      .from(designs)
      .where(where)
      .all().length;
    return { designs: rows.map(toDesign), total, page, limit };
  }

  get(orgId: string, id: string) {
    return toDesign(this.scoped(orgId, id));
  }

  create(orgId: string, userId: string, input: DesignInput) {
    assertDocSize(input.doc);
    assertPreviewDataUrl(input.previewDataUrl);
    this.assertReferences(orgId, input);
    const created = this.db
      .insert(designs)
      .values({
        id: crypto.randomUUID(),
        organizationId: orgId,
        createdById: userId,
        name: input.name,
        doc: input.doc,
        width: input.width ?? 1080,
        height: input.height ?? 1080,
        previewDataUrl: input.previewDataUrl ?? null,
        previewFileId: input.previewFileId ?? null,
        campaignId: input.campaignId ?? null,
        batchId: input.batchId ?? null,
      })
      .returning()
      .get();
    return toDesign(created);
  }

  patch(orgId: string, id: string, input: DesignPatch) {
    const existing = this.scoped(orgId, id);
    if (input.doc !== undefined) assertDocSize(input.doc);
    assertPreviewDataUrl(input.previewDataUrl);
    this.assertReferences(orgId, input);

    const update: Partial<typeof designs.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) update.name = input.name;
    if (input.doc !== undefined) update.doc = input.doc;
    if (input.width !== undefined) update.width = input.width;
    if (input.height !== undefined) update.height = input.height;
    if (input.campaignId !== undefined) update.campaignId = input.campaignId;
    if (input.previewFileId) {
      update.previewFileId = input.previewFileId;
      update.previewDataUrl = null;
    } else if (input.previewDataUrl !== undefined) {
      // Legacy updateDesignPersisted:275 — data URL menggantikan file pratinjau.
      update.previewDataUrl = input.previewDataUrl;
      update.previewFileId = null;
    }
    if (Object.keys(update).length === 1) return toDesign(existing);
    this.db.update(designs).set(update).where(eq(designs.id, existing.id)).run();
    return toDesign(this.scoped(orgId, id));
  }

  softDelete(orgId: string, id: string): { success: true } {
    const existing = this.scoped(orgId, id);
    this.db
      .update(designs)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(designs.id, existing.id))
      .run();
    return { success: true };
  }

  listVersions(orgId: string, designId: string) {
    this.scoped(orgId, designId);
    return this.db
      .select()
      .from(designVersions)
      .where(
        and(
          eq(designVersions.designId, designId),
          eq(designVersions.organizationId, orgId),
        ),
      )
      .orderBy(desc(designVersions.createdAt), asc(designVersions.id))
      .all()
      .map(toVersionMeta);
  }

  getVersion(orgId: string, designId: string, versionId: string) {
    this.scoped(orgId, designId);
    const row = this.db
      .select()
      .from(designVersions)
      .where(
        and(
          eq(designVersions.id, versionId),
          eq(designVersions.designId, designId),
          eq(designVersions.organizationId, orgId),
        ),
      )
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Versi desain tidak ditemukan.');
    return toVersionFull(row);
  }

  /** Snapshot doc desain saat ini (mengikuti DesignService.createVersion, bukan render). */
  createVersion(
    orgId: string,
    userId: string,
    designId: string,
    input: { name?: string; previewDataUrl?: string },
  ) {
    const design = this.scoped(orgId, designId);
    assertPreviewDataUrl(input.previewDataUrl);
    const created = this.db
      .insert(designVersions)
      .values({
        id: crypto.randomUUID(),
        designId: design.id,
        organizationId: orgId,
        createdById: userId,
        name: input.name?.trim() || null,
        doc: design.doc,
        auto: false,
        width: design.width,
        height: design.height,
        previewDataUrl: input.previewDataUrl ?? null,
      })
      .returning()
      .get();

    // Cap jumlah versi bernama tertua (DESIGN_VERSIONS_KEEP_NAMED default 20).
    const named = this.db
      .select({ id: designVersions.id })
      .from(designVersions)
      .where(
        and(
          eq(designVersions.designId, design.id),
          eq(designVersions.organizationId, orgId),
          eq(designVersions.auto, false),
        ),
      )
      .orderBy(desc(designVersions.createdAt), desc(designVersions.id))
      .all();
    for (const stale of named.slice(MAX_NAMED_VERSIONS)) {
      this.db.delete(designVersions).where(eq(designVersions.id, stale.id)).run();
    }
    return toVersionMeta(created);
  }
}
