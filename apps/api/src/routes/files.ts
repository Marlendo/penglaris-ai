import { Hono } from 'hono';
import { z } from 'zod';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { billingGuard } from '../middleware/billing';
import {
  ALLOWED_MIME_TYPES,
  DEFAULT_MAX_FILE_SIZE_MB,
  getMaxFileSizeBytes,
} from '../lib/media-storage';
import { FileService } from '../services/file-service';

const listQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000_000).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().max(255).optional(),
    folderId: z.string().max(128).optional(),
    type: z.string().max(64).optional(),
    sort: z.enum(['name', 'size', 'type', 'createdAt']).optional(),
    order: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

const updateFileSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    folderId: z.string().min(1).max(128).nullable().optional(),
    description: z.string().max(2000).nullable().optional(),
    tags: z.array(z.string().min(1).max(50)).max(20).optional(),
  })
  .strict();

const createFolderSchema = z
  .object({
    name: z.string().min(1).max(100),
    parentId: z.string().min(1).max(128).optional(),
    description: z.string().max(500).optional(),
    color: z.string().max(50).optional(),
  })
  .strict();

const updateFolderSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    color: z.string().max(50).optional(),
  })
  .strict();

const renameSchema = z.object({ name: z.string().min(1).max(100) }).strict();
const moveSchema = z.object({ folderId: z.string().min(1).max(128).nullable() }).strict();

const INVALID_FILE_MESSAGE = 'Berkas tidak valid. Periksa format dan ukuran berkas Anda.';

function safeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._ -]/g, '_').replace(/["\\\r\n]/g, '_').slice(0, 120) || 'file';
}

function validateMultipart(contentType: string | undefined): void {
  if (!contentType?.toLowerCase().startsWith('multipart/form-data')) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Unggahan harus berupa multipart/form-data.');
  }
}

export function createFileRoute(deps: { db: LocalDbClient; jwtSecret?: string }) {
  const route = new Hono<AppEnv>();
  const service = new FileService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const perm = (action: 'read' | 'create' | 'update' | 'delete') =>
    requirePermission(deps.db, 'media', action);
  const org = (c: Parameters<typeof success>[0]) => c.get('orgId')!;

  const upload = async (c: Parameters<typeof success>[0]) => {
    validateMultipart(c.req.header('content-type'));
    const form = await c.req.formData().catch(() => {
      throw new AppError(400, 'VALIDATION_ERROR', INVALID_FILE_MESSAGE);
    });
    const entry = form.get('file');
    if (!entry || typeof entry === 'string' || typeof entry.arrayBuffer !== 'function') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Berkas wajib diunggah pada field "file".');
    }
    const maxBytes = getMaxFileSizeBytes();
    if (entry.size > maxBytes) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Ukuran berkas melebihi batas ${Math.floor(maxBytes / (1024 * 1024))} MB.`,
      );
    }
    const mimeType = (entry.type || '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Jenis berkas tidak didukung.');
    }
    const bytes = new Uint8Array(await entry.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Ukuran berkas melebihi batas yang diizinkan.');
    }
    const rawName = typeof entry.name === 'string' && entry.name.trim() ? entry.name : 'berkas';
    const originalName = rawName.split(/[/\\]/).pop()!.slice(0, 255);
    const customName = form.get('name');
    const name = typeof customName === 'string' && customName.trim() ? customName.trim().slice(0, 255) : originalName;
    const folderField = form.get('folderId');
    const folderId = typeof folderField === 'string' && folderField.trim() ? folderField.trim() : null;

    const file = await service.upload(org(c), { name, originalName, mimeType, bytes, folderId });
    return success(c, { file }, { status: 201 });
  };

  // Rute statis didaftarkan lebih dulu daripada /files/:id.
  route.get('/files/limits', requireAuth, perm('read'), (c) =>
    success(c, {
      maxBytes: getMaxFileSizeBytes(),
      maxFileSizeMb: Math.floor(getMaxFileSizeBytes() / (1024 * 1024)) || DEFAULT_MAX_FILE_SIZE_MB,
      allowedMimeTypes: Array.from(ALLOWED_MIME_TYPES),
    }),
  );

  route.get('/files/folders', requireAuth, perm('read'), (c) =>
    success(c, { folders: service.listFolders(org(c)) }),
  );

  route.post('/files/folders', requireAuth, perm('create'), async (c) => {
    const body = await parseJson(c, createFolderSchema);
    return success(c, { folder: service.createFolder(org(c), body) }, { status: 201 });
  });

  route.patch('/files/folders/:id', requireAuth, perm('update'), async (c) => {
    const body = await parseJson(c, updateFolderSchema);
    return success(c, { folder: service.patchFolder(org(c), c.req.param('id') ?? '', body) });
  });

  route.put('/files/folders/:id', requireAuth, perm('update'), async (c) => {
    const body = await parseJson(c, updateFolderSchema);
    return success(c, { folder: service.patchFolder(org(c), c.req.param('id') ?? '', body) });
  });

  route.delete('/files/folders/:id', requireAuth, perm('delete'), (c) =>
    success(c, service.removeFolder(org(c), c.req.param('id') ?? '', c.req.query('force') === 'true')),
  );

  // POST /files dan alias /files/upload-simple mengikuti files.controller.ts:110,176.
  route.post('/files', requireAuth, perm('create'), billingGuard(deps.db), upload);
  route.post('/files/upload-simple', requireAuth, perm('create'), billingGuard(deps.db), upload);

  route.get('/files', requireAuth, perm('read'), (c) => {
    const parsed = listQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Filter berkas tidak valid.');
    }
    return success(c, { files: service.list(org(c), parsed.data) });
  });

  route.get('/files/:id/content', requireAuth, perm('read'), async (c) => {
    const result = await service.content(org(c), c.req.param('id') ?? '');
    const inline = result.mimeType.startsWith('image/') || result.mimeType.startsWith('video/');
    return new Response(new Uint8Array(result.bytes), {
      headers: {
        'Content-Type': result.mimeType,
        'Content-Length': String(result.bytes.byteLength),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${safeFilename(result.name)}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  });

  route.get('/files/:id', requireAuth, perm('read'), (c) =>
    success(c, { file: service.get(org(c), c.req.param('id') ?? '') }),
  );

  route.patch('/files/:id', requireAuth, perm('update'), async (c) => {
    const body = await parseJson(c, updateFileSchema);
    return success(c, { file: service.patch(org(c), c.req.param('id') ?? '', body) });
  });

  // Alias mengikuti files.controller.ts:340,351.
  route.put('/files/:id/rename', requireAuth, perm('update'), async (c) => {
    const body = await parseJson(c, renameSchema);
    return success(c, { file: service.patch(org(c), c.req.param('id') ?? '', { name: body.name }) });
  });

  route.put('/files/:id/move', requireAuth, perm('update'), async (c) => {
    const body = await parseJson(c, moveSchema);
    return success(c, { file: service.patch(org(c), c.req.param('id') ?? '', { folderId: body.folderId }) });
  });

  route.delete('/files/:id', requireAuth, perm('delete'), (c) =>
    success(c, service.remove(org(c), c.req.param('id') ?? '')),
  );

  return route;
}
