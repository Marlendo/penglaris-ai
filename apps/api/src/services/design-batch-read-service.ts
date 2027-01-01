import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import { designBatches, designs, files, type LocalDbClient } from '@penglaris/db';

export interface DesignBatchSummary {
  id: string;
  name: string;
  sourceName: string | null;
  createdAt: string;
  updatedAt: string;
  count: number;
  previewUrl: string | null;
  mode: 'image';
}

export interface DesignBatchDetail {
  id: string;
  name: string;
  sourceName: string | null;
  createdAt: string;
  updatedAt: string;
  designs: Array<{
    id: string;
    name: string;
    updatedAt: string;
    previewUrl: string | null;
    mode: 'image';
  }>;
}

/**
 * Whitelist `DesignService.listBatches`/`getBatch` (design.service.ts:357-399):
 * `id`, `name`, `sourceName`, `createdAt`, `updatedAt`, `count`/`designs`,
 * `previewUrl`, `mode: 'image'`. `previewUrl` adalah `files.path` dari preview
 * design aktif — memang kontrak UI lama (`my-designs-panel.tsx:20-26`) sebagai
 * URL file existing, BUKAN path spool/storage internal. Tidak mengembalikan
 * `organizationId`, `createdById`, `jobId`, `sourceDesignId`, `sourceTemplateId`,
 * `doc`, atau `previewDataUrl`.
 */
export class DesignBatchReadService {
  constructor(private readonly db: LocalDbClient) {}

  /** Id batch org yang memiliki minimal satu design aktif (repository :255,280). */
  private activeBatchIds(orgId: string) {
    return this.db
      .selectDistinct({ id: designs.batchId })
      .from(designs)
      .where(and(
        eq(designs.organizationId, orgId),
        isNull(designs.deletedAt),
        isNotNull(designs.batchId),
      ));
  }

  private activeMembers(orgId: string, batchId: string) {
    return this.db
      .select({
        id: designs.id,
        name: designs.name,
        updatedAt: designs.updatedAt,
        createdAt: designs.createdAt,
        previewPath: files.path,
      })
      .from(designs)
      .leftJoin(files, eq(designs.previewFileId, files.id))
      .where(and(
        eq(designs.organizationId, orgId),
        eq(designs.batchId, batchId),
        isNull(designs.deletedAt),
      ))
      .orderBy(asc(designs.createdAt))
      .all();
  }

  /** `GET /media/designs/batches` (design.service.ts:357-380, repository :254-282). */
  listBatches(orgId: string, page: number, limit: number) {
    const activeIds = this.activeBatchIds(orgId);
    const rows = this.db
      .select()
      .from(designBatches)
      .where(and(
        eq(designBatches.organizationId, orgId),
        inArray(designBatches.id, activeIds),
      ))
      .orderBy(desc(designBatches.updatedAt))
      .limit(limit)
      .offset((page - 1) * limit)
      .all();

    const totalRow = this.db
      .select({ total: sql<number>`count(*)` })
      .from(designBatches)
      .where(and(
        eq(designBatches.organizationId, orgId),
        inArray(designBatches.id, activeIds),
      ))
      .get();

    const batches: DesignBatchSummary[] = rows.map((batch) => {
      const members = this.activeMembers(orgId, batch.id);
      return {
        id: batch.id,
        name: batch.name,
        sourceName: batch.sourceName,
        createdAt: batch.createdAt.toISOString(),
        updatedAt: batch.updatedAt.toISOString(),
        count: members.length,
        previewUrl: members[0]?.previewPath ?? null,
        mode: 'image',
      };
    });
    return { batches, total: totalRow?.total ?? 0, page, limit };
  }

  /** `GET /media/designs/batches/:id` (design.service.ts:382-399, repository :236-252). */
  getBatch(orgId: string, id: string): DesignBatchDetail {
    const batch = this.db
      .select()
      .from(designBatches)
      .where(and(eq(designBatches.id, id), eq(designBatches.organizationId, orgId)))
      .get();
    if (!batch) throw new AppError(404, 'NOT_FOUND', 'Batch desain tidak ditemukan.');
    return {
      id: batch.id,
      name: batch.name,
      sourceName: batch.sourceName,
      createdAt: batch.createdAt.toISOString(),
      updatedAt: batch.updatedAt.toISOString(),
      designs: this.activeMembers(orgId, batch.id).map((member) => ({
        id: member.id,
        name: member.name,
        updatedAt: member.updatedAt.toISOString(),
        previewUrl: member.previewPath ?? null,
        mode: 'image' as const,
      })),
    };
  }
}
