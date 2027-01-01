import { and, asc, desc, eq, isNull, like, or } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { fileFolders, files } from '@penglaris/db';
import { readBlob, removeBlob, writeBlob } from '../lib/media-storage';

export interface UploadFileInput {
  name: string;
  originalName?: string;
  mimeType: string;
  bytes: Uint8Array;
  folderId?: string | null;
}

export interface UpdateFileInput {
  name?: string;
  folderId?: string | null;
  description?: string | null;
  tags?: string[];
}

export interface ListFilesQuery {
  page?: number;
  limit?: number;
  search?: string;
  folderId?: string;
  type?: string;
  sort?: 'name' | 'size' | 'type' | 'createdAt';
  order?: 'asc' | 'desc';
}

export interface CreateFolderInput {
  name: string;
  parentId?: string;
  description?: string;
  color?: string;
}

export interface UpdateFolderInput {
  name?: string;
  description?: string;
  color?: string;
}

type FileRow = typeof files.$inferSelect;
type FolderRow = typeof fileFolders.$inferSelect;

const NOT_FOUND_FILE = 'Berkas tidak ditemukan.';
const NOT_FOUND_FOLDER = 'Folder tidak ditemukan.';

/** Metadata JSON tidak pernah memuat `path` server. */
function toMetadata(row: FileRow) {
  const metadata = (row.metadata ?? {}) as Record<string, unknown>;
  let tags: string[] = [];
  if (row.tags) {
    try {
      const parsed = JSON.parse(row.tags);
      if (Array.isArray(parsed)) tags = parsed.filter((v): v is string => typeof v === 'string');
    } catch {
      tags = [];
    }
  }
  return {
    id: row.id,
    name: row.name,
    originalName: row.originalName,
    type: row.type,
    fileSize: row.fileSize,
    folderId: row.folderId,
    alt: row.alt,
    description: row.description,
    tags,
    mimeType: typeof metadata.mimeType === 'string' ? metadata.mimeType : null,
    checksumSha256: typeof metadata.checksumSha256 === 'string' ? metadata.checksumSha256 : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

function toFolderMetadata(row: FolderRow, fileCount: number, childCount: number) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    parentId: row.parentId,
    name: row.name,
    description: row.description,
    color: row.color,
    fileCount,
    childCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class FileService {
  constructor(private readonly db: LocalDbClient) {}

  private scopedFile(orgId: string, id: string): FileRow {
    const row = this.db
      .select()
      .from(files)
      .where(and(eq(files.id, id), eq(files.organizationId, orgId), isNull(files.deletedAt)))
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_FILE);
    return row;
  }

  private scopedFolder(orgId: string, id: string): FolderRow {
    const row = this.db
      .select()
      .from(fileFolders)
      .where(and(eq(fileFolders.id, id), eq(fileFolders.organizationId, orgId)))
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_FOLDER);
    return row;
  }

  private assertFolder(orgId: string, folderId?: string | null): void {
    if (folderId) this.scopedFolder(orgId, folderId);
  }

  async upload(orgId: string, input: UploadFileInput) {
    this.assertFolder(orgId, input.folderId);
    const digest = await crypto.subtle.digest('SHA-256', input.bytes as BufferSource);
    const checksum = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const key = await writeBlob(orgId, input.bytes, input.mimeType);
    const id = key.split('/')[1].split('.')[0];
    const name = input.name.trim();
    try {
      this.db
        .insert(files)
        .values({
          id,
          name,
          originalName: input.originalName ?? name,
          path: key,
          organizationId: orgId,
          fileSize: input.bytes.byteLength,
          type: input.mimeType,
          folderId: input.folderId ?? null,
          metadata: { mimeType: input.mimeType, checksumSha256: checksum },
        })
        .run();
    } catch (err) {
      await removeBlob(key);
      throw err;
    }
    return toMetadata(this.scopedFile(orgId, id));
  }

  list(orgId: string, query: ListFilesQuery) {
    const conditions = [eq(files.organizationId, orgId), isNull(files.deletedAt)];
    if (query.folderId !== undefined) {
      if (query.folderId === 'null' || query.folderId === '') {
        conditions.push(isNull(files.folderId));
      } else {
        conditions.push(eq(files.folderId, query.folderId));
        this.assertFolder(orgId, query.folderId);
      }
    }
    if (query.type) {
      const prefixes: Record<string, string> = {
        image: 'image/%', video: 'video/%', audio: 'audio/%', document: 'document/%',
      };
      const prefix = prefixes[query.type];
      conditions.push(
        prefix
          ? or(eq(files.type, query.type), like(files.type, prefix))!
          : eq(files.type, query.type),
      );
    }
    if (query.search?.trim()) {
      const pattern = `%${query.search.trim()}%`;
      conditions.push(or(like(files.name, pattern), like(files.originalName, pattern))!);
    }

    const limit = Math.min(Math.max(query.limit ?? 18, 1), 100);
    const page = Math.max(query.page ?? 1, 1);
    const sort = query.sort ?? 'createdAt';
    const order = query.order === 'asc' ? asc : desc;
    const orderColumn =
      sort === 'name' ? files.name : sort === 'size' ? files.fileSize : sort === 'type' ? files.type : files.createdAt;

    return this.db
      .select()
      .from(files)
      .where(and(...conditions))
      .orderBy(order(orderColumn))
      .limit(limit)
      .offset((page - 1) * limit)
      .all()
      .map(toMetadata);
  }

  /**
   * Resolusi scoped org untuk publish media (M1/M3): metadata DB dulu
   * (termasuk cek prefix `<orgId>/` pada `row.path` dan plafon ukuran
   * pre-read), BARU `readBlob`, lalu equality byteLength === fileSize.
   * Dipakai internal publisher; tidak pernah mengekspos `path` ke HTTP.
   */
  async loadScopedBytesForPublish(orgId: string, id: string, maxBytes: number) {
    const row = this.scopedFile(orgId, id);
    if (!row.path.startsWith(`${orgId}/`)) {
      throw new Error('path scope mismatch');
    }
    if (!Number.isFinite(maxBytes) || maxBytes <= 0) throw new Error('invalid size cap');
    if (row.fileSize <= 0 || row.fileSize > maxBytes) {
      throw new Error('file size exceeds milestone cap');
    }
    const bytes = await readBlob(row.path);
    if (!bytes || bytes.byteLength !== row.fileSize) {
      throw new Error('blob size drift');
    }
    return { row, bytes };
  }

  get(orgId: string, id: string) {
    return toMetadata(this.scopedFile(orgId, id));
  }

  async content(orgId: string, id: string) {
    const row = this.scopedFile(orgId, id);
    const bytes = await readBlob(row.path);
    if (!bytes) throw new AppError(404, 'NOT_FOUND', NOT_FOUND_FILE);
    const metadata = (row.metadata ?? {}) as Record<string, unknown>;
    return {
      bytes,
      mimeType: typeof metadata.mimeType === 'string' ? metadata.mimeType : row.type,
      name: row.originalName || row.name,
    };
  }

  patch(orgId: string, id: string, input: UpdateFileInput) {
    this.scopedFile(orgId, id);
    if (input.folderId !== undefined) this.assertFolder(orgId, input.folderId);
    this.db
      .update(files)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.folderId !== undefined ? { folderId: input.folderId } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.tags !== undefined ? { tags: JSON.stringify(input.tags) } : {}),
      })
      .where(and(eq(files.id, id), eq(files.organizationId, orgId), isNull(files.deletedAt)))
      .run();
    return toMetadata(this.scopedFile(orgId, id));
  }

  /** Soft-delete mengikuti /files/:id/trash (files.controller.ts:459-465). */
  remove(orgId: string, id: string): { success: true } {
    this.scopedFile(orgId, id);
    this.db
      .update(files)
      .set({ deletedAt: new Date() })
      .where(and(eq(files.id, id), eq(files.organizationId, orgId), isNull(files.deletedAt)))
      .run();
    return { success: true };
  }

  listFolders(orgId: string) {
    const folderRows = this.db
      .select()
      .from(fileFolders)
      .where(eq(fileFolders.organizationId, orgId))
      .all();
    const activeFiles = this.db
      .select({ folderId: files.folderId })
      .from(files)
      .where(and(eq(files.organizationId, orgId), isNull(files.deletedAt)))
      .all();
    const fileCount = new Map<string, number>();
    for (const row of activeFiles) {
      if (row.folderId) fileCount.set(row.folderId, (fileCount.get(row.folderId) ?? 0) + 1);
    }
    const childCount = new Map<string, number>();
    for (const row of folderRows) {
      if (row.parentId) childCount.set(row.parentId, (childCount.get(row.parentId) ?? 0) + 1);
    }
    return folderRows
      .map((row) => toFolderMetadata(row, fileCount.get(row.id) ?? 0, childCount.get(row.id) ?? 0))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  createFolder(orgId: string, input: CreateFolderInput) {
    if (input.parentId) this.scopedFolder(orgId, input.parentId);
    const id = crypto.randomUUID();
    this.db
      .insert(fileFolders)
      .values({
        id,
        organizationId: orgId,
        parentId: input.parentId ?? null,
        name: input.name.trim(),
        description: input.description,
        color: input.color,
      })
      .run();
    return toFolderMetadata(this.scopedFolder(orgId, id), 0, 0);
  }

  patchFolder(orgId: string, id: string, input: UpdateFolderInput) {
    this.scopedFolder(orgId, id);
    this.db
      .update(fileFolders)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.color !== undefined ? { color: input.color } : {}),
      })
      .where(and(eq(fileFolders.id, id), eq(fileFolders.organizationId, orgId)))
      .run();
    const updated = this.scopedFolder(orgId, id);
    const fileCount = this.db
      .select({ id: files.id })
      .from(files)
      .where(and(eq(files.folderId, id), eq(files.organizationId, orgId), isNull(files.deletedAt)))
      .all().length;
    const childCount = this.db
      .select({ id: fileFolders.id })
      .from(fileFolders)
      .where(and(eq(fileFolders.parentId, id), eq(fileFolders.organizationId, orgId)))
      .all().length;
    return toFolderMetadata(updated, fileCount, childCount);
  }

  /** Folder tidak kosong ditolak 400 kecuali force=true (file.service.ts:447-464). */
  removeFolder(orgId: string, id: string, force = false): { success: true } {
    this.scopedFolder(orgId, id);
    const activeFiles = this.db
      .select({ id: files.id })
      .from(files)
      .where(and(eq(files.folderId, id), eq(files.organizationId, orgId), isNull(files.deletedAt)))
      .all();
    const children = this.db
      .select({ id: fileFolders.id })
      .from(fileFolders)
      .where(and(eq(fileFolders.parentId, id), eq(fileFolders.organizationId, orgId)))
      .all();
    if (!force && (activeFiles.length > 0 || children.length > 0)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Folder masih berisi berkas atau subfolder.');
    }
    if (force) {
      this.db.update(files).set({ folderId: null }).where(and(eq(files.folderId, id), eq(files.organizationId, orgId))).run();
      this.db.update(fileFolders).set({ parentId: null }).where(and(eq(fileFolders.parentId, id), eq(fileFolders.organizationId, orgId))).run();
    }
    this.db
      .delete(fileFolders)
      .where(and(eq(fileFolders.id, id), eq(fileFolders.organizationId, orgId)))
      .run();
    return { success: true };
  }
}
