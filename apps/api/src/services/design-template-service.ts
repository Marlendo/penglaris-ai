import { and, asc, desc, eq, isNull, like, or, type SQL } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import {
  aiBrandProfiles,
  designTemplateFolders,
  designTemplates,
  files,
  type LocalDbClient,
} from '@penglaris/db';

type TemplateRow = typeof designTemplates.$inferSelect;
export type DesignTemplateWrite = {
  name?: string;
  category?: string;
  doc?: Record<string, unknown>;
  thumbnailFileId?: string | null;
  folderId?: string | null;
  brandProfileId?: string | null;
};

export const shapeTemplate = (row: TemplateRow) => ({
  id: row.id,
  name: row.name,
  category: row.category,
  doc: row.doc,
  thumbnailFileId: row.thumbnailFileId,
  isSystem: row.isSystem === true,
  folderId: row.folderId,
  brandProfileId: row.brandProfileId,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export interface FolderNode {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  children: FolderNode[];
  _count: { templates: number; children: number };
}

/**
 * Design templates scoped org (phase 4w). Port `DesignTemplateController`
 * (design.controller.ts:674-864) + `DesignService` (:499-775) +
 * `DesignRepository` (:39-90, :374-598):
 * - template sistem (`isSystem=true`, `organizationId=null`) tampil di list/get
 *   tetapi read-only untuk org: update/delete/move ber-filter `organizationId=orgId`
 *   sehingga menghasilkan 404 (design.repository.ts:468-503,591-598).
 * - delete = soft-delete (`deletedAt`), folder = hard delete (set null child).
 * - TANPA `DesignerDocService.validate`, `_renderPreview`, inline asset
 *   materialization, atau animated preview job (butuh renderer/editor).
 */
export class DesignTemplateService {
  constructor(private readonly db: LocalDbClient) {}

  private assertOwnedFile(orgId: string, fileId: string): void {
    const row = this.db
      .select({ id: files.id })
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.organizationId, orgId), isNull(files.deletedAt)))
      .get();
    if (!row) throw new AppError(400, 'VALIDATION_ERROR', 'File thumbnail tidak ditemukan di organisasi ini.');
  }

  private assertOwnedFolder(orgId: string, folderId: string): void {
    const row = this.db
      .select({ id: designTemplateFolders.id })
      .from(designTemplateFolders)
      .where(and(eq(designTemplateFolders.id, folderId), eq(designTemplateFolders.organizationId, orgId)))
      .get();
    if (!row) throw new AppError(400, 'VALIDATION_ERROR', 'Folder template tidak ditemukan di organisasi ini.');
  }

  private assertOwnedBrand(orgId: string, brandId: string): void {
    const row = this.db
      .select({ id: aiBrandProfiles.id })
      .from(aiBrandProfiles)
      .where(
        and(
          eq(aiBrandProfiles.id, brandId),
          eq(aiBrandProfiles.organizationId, orgId),
          eq(aiBrandProfiles.enabled, true),
        ),
      )
      .get();
    if (!row) throw new AppError(400, 'VALIDATION_ERROR', 'Brand tidak ditemukan atau tidak aktif di organisasi ini.');
  }

  list(
    orgId: string,
    opts: {
      page?: number;
      limit?: number;
      scope?: 'org';
      query?: string;
      sort?: 'name' | 'newest' | 'recent';
      folderId?: string | null;
      category?: string;
      brandId?: string;
    } = {},
  ) {
    if (opts.folderId) this.assertOwnedFolder(orgId, opts.folderId);
    const clauses: SQL[] = [isNull(designTemplates.deletedAt)];
    // templateWhere (design.repository.ts:39-51) — sistem hanya tampil bila scope!=='org'.
    clauses.push(
      opts.scope === 'org' || opts.folderId !== undefined
        ? eq(designTemplates.organizationId, orgId)
        : or(eq(designTemplates.organizationId, orgId), eq(designTemplates.isSystem, true))!,
    );
    if (opts.brandId) clauses.push(eq(designTemplates.brandProfileId, opts.brandId));
    if (opts.query) {
      const pattern = `%${opts.query.trim()}%`;
      clauses.push(or(like(designTemplates.name, pattern), like(designTemplates.category, pattern))!);
    }
    if (opts.category) clauses.push(like(designTemplates.category, opts.category));
    if (opts.folderId === null) clauses.push(isNull(designTemplates.folderId));
    else if (opts.folderId) clauses.push(eq(designTemplates.folderId, opts.folderId));

    const order =
      opts.sort === 'name'
        ? [asc(designTemplates.name)]
        : opts.sort === 'recent'
          ? [desc(designTemplates.updatedAt)]
          : [desc(designTemplates.createdAt)];

    const all = this.db
      .select()
      .from(designTemplates)
      .where(and(...clauses))
      .orderBy(...order)
      .all();
    const total = all.length;
    if (opts.page === undefined || opts.limit === undefined) {
      return { templates: all.map(shapeTemplate), total };
    }
    const offset = (opts.page - 1) * opts.limit;
    return { templates: all.slice(offset, offset + opts.limit).map(shapeTemplate), total, page: opts.page, limit: opts.limit };
  }

  /** findTemplateForOrg (design.repository.ts:468-476): org ATAU isSystem. */
  get(orgId: string, id: string) {
    const row = this.db
      .select()
      .from(designTemplates)
      .where(
        and(
          eq(designTemplates.id, id),
          isNull(designTemplates.deletedAt),
          or(eq(designTemplates.organizationId, orgId), eq(designTemplates.isSystem, true)),
        ),
      )
      .get();
    return row ? shapeTemplate(row) : null;
  }

  private validateRefs(orgId: string, data: DesignTemplateWrite): void {
    if (data.thumbnailFileId) this.assertOwnedFile(orgId, data.thumbnailFileId);
    if (data.folderId) this.assertOwnedFolder(orgId, data.folderId);
    if (data.brandProfileId) this.assertOwnedBrand(orgId, data.brandProfileId);
  }

  create(orgId: string, data: DesignTemplateWrite & { name: string; category: string; doc: Record<string, unknown> }) {
    // organizationId selalu dari konteks auth & isSystem tidak pernah dari client.
    this.validateRefs(orgId, data);
    const row = this.db
      .insert(designTemplates)
      .values({
        organizationId: orgId,
        name: data.name,
        category: data.category,
        doc: data.doc,
        thumbnailFileId: data.thumbnailFileId ?? null,
        folderId: data.folderId ?? null,
        brandProfileId: data.brandProfileId ?? null,
        isSystem: false,
      })
      .returning()
      .get();
    return shapeTemplate(row);
  }

  /** updateTemplate / deleteTemplate (design.repository.ts:491-503) — org-scoped. */
  update(orgId: string, id: string, data: DesignTemplateWrite) {
    this.validateRefs(orgId, data);
    const row = this.db
      .update(designTemplates)
      .set({ ...data, updatedAt: new Date() })
      .where(
        and(
          eq(designTemplates.id, id),
          eq(designTemplates.organizationId, orgId),
          isNull(designTemplates.deletedAt),
        ),
      )
      .returning()
      .get();
    return row ? shapeTemplate(row) : null;
  }

  delete(orgId: string, id: string): boolean {
    const result = this.db
      .update(designTemplates)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(designTemplates.id, id),
          eq(designTemplates.organizationId, orgId),
          isNull(designTemplates.deletedAt),
        ),
      )
      .returning({ id: designTemplates.id })
      .all();
    return result.length > 0;
  }

  move(orgId: string, id: string, folderId: string | null) {
    if (folderId) this.assertOwnedFolder(orgId, folderId);
    const row = this.db
      .update(designTemplates)
      .set({ folderId, updatedAt: new Date() })
      .where(
        and(
          eq(designTemplates.id, id),
          eq(designTemplates.organizationId, orgId),
          isNull(designTemplates.deletedAt),
        ),
      )
      .returning()
      .get();
    return row ? shapeTemplate(row) : null;
  }

  private shapeFolder(row: typeof designTemplateFolders.$inferSelect): FolderNode {
    const templates = this.db
      .select({ id: designTemplates.id })
      .from(designTemplates)
      .where(
        and(
          eq(designTemplates.folderId, row.id),
          eq(designTemplates.organizationId, row.organizationId),
          isNull(designTemplates.deletedAt),
        ),
      )
      .all().length;
    const children = this.db
      .select({ id: designTemplateFolders.id })
      .from(designTemplateFolders)
      .where(
        and(
          eq(designTemplateFolders.parentId, row.id),
          eq(designTemplateFolders.organizationId, row.organizationId),
        ),
      )
      .all().length;
    return {
      id: row.id,
      name: row.name,
      parentId: row.parentId,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      children: [],
      // Kontrak FE collectTemplateFolders (template-folders.ts:44-47) & legacy _count.
      _count: { templates, children },
    };
  }

  /** getFolderTree (design.repository.ts:568-589). */
  folderTree(orgId: string): FolderNode[] {
    const rows = this.db
      .select()
      .from(designTemplateFolders)
      .where(eq(designTemplateFolders.organizationId, orgId))
      .orderBy(asc(designTemplateFolders.name))
      .all();
    const nodes = new Map<string, FolderNode>();
    for (const row of rows) nodes.set(row.id, this.shapeFolder(row));
    const roots: FolderNode[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentId ? nodes.get(node.parentId) : undefined;
      if (parent) parent.children.push(node);
      else roots.push(node);
    }
    return roots;
  }

  createFolder(orgId: string, data: { name: string; parentId?: string | null }) {
    if (data.parentId) this.assertOwnedFolder(orgId, data.parentId);
    return this.shapeFolder(
      this.db
        .insert(designTemplateFolders)
        .values({ organizationId: orgId, name: data.name, parentId: data.parentId ?? null })
        .returning()
        .get(),
    );
  }

  updateFolder(orgId: string, id: string, data: { name?: string }) {
    const row = this.db
      .update(designTemplateFolders)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(designTemplateFolders.id, id), eq(designTemplateFolders.organizationId, orgId)))
      .returning()
      .get();
    return row ? this.shapeFolder(row) : null;
  }

  /** deleteFolder + force (design.service.ts:738-755): unfile contents then delete. */
  deleteFolder(orgId: string, id: string, force = false): 'deleted' | 'not_empty' | 'not_found' {
    const row = this.db
      .select({ id: designTemplateFolders.id })
      .from(designTemplateFolders)
      .where(and(eq(designTemplateFolders.id, id), eq(designTemplateFolders.organizationId, orgId)))
      .get();
    if (!row) return 'not_found';
    const templates = this.db
      .select({ id: designTemplates.id })
      .from(designTemplates)
      .where(and(eq(designTemplates.folderId, id), eq(designTemplates.organizationId, orgId), isNull(designTemplates.deletedAt)))
      .all();
    const children = this.db
      .select({ id: designTemplateFolders.id })
      .from(designTemplateFolders)
      .where(and(eq(designTemplateFolders.parentId, id), eq(designTemplateFolders.organizationId, orgId)))
      .all();
    if (!force && (templates.length > 0 || children.length > 0)) return 'not_empty';
    // Schema FK tanpa ON DELETE SET NULL → lepas referensi eksplisit dulu.
    if (templates.length > 0) {
      this.db.update(designTemplates).set({ folderId: null }).where(eq(designTemplates.folderId, id)).run();
    }
    if (children.length > 0) {
      this.db.update(designTemplateFolders).set({ parentId: null }).where(eq(designTemplateFolders.parentId, id)).run();
    }
    this.db
      .delete(designTemplateFolders)
      .where(and(eq(designTemplateFolders.id, id), eq(designTemplateFolders.organizationId, orgId)))
      .run();
    return 'deleted';
  }
}
