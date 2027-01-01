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
import { PostService } from '../services/post-service';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, 'Format tanggal tidak valid.');
const tagIds = z.array(z.string().min(1).max(128)).max(20).optional();

const createPostSchema = z
  .object({
    content: z.string().min(1).max(10000),
    publishDate: isoDate,
    integrationId: z.string().min(1).max(128),
    type: z.enum(['draft', 'schedule', 'now']).optional(),
    title: z.string().max(255).optional(),
    description: z.string().max(2000).optional(),
    delay: z.number().int().min(0).max(1440).optional(),
    intervalInDays: z.number().int().min(1).max(365).optional(),
    group: z.string().max(128).optional(),
    tagIds,
    image: z.string().max(2048).optional(),
  })
  .strict();

const updatePostSchema = z
  .object({
    content: z.string().min(1).max(10000).optional(),
    title: z.string().max(255).optional(),
    description: z.string().max(2000).optional(),
    publishDate: isoDate.optional(),
    state: z.enum(['DRAFT', 'QUEUE', 'ERROR']).optional(),
    action: z.enum(['schedule', 'update']).optional(),
    delay: z.number().int().min(0).max(1440).optional(),
    intervalInDays: z.number().int().min(1).max(365).optional(),
    tagIds,
    image: z.string().max(2048).optional(),
  })
  .strict();

const listQuerySchema = z
  .object({
    state: z.enum(['all', 'scheduled', 'draft', 'published']).optional(),
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    page: z.coerce.number().int().min(0).max(1000).optional(),
    display: z.string().max(32).optional(),
  })
  .strict();

const calendarQuerySchema = z
  .object({ from: isoDate, to: isoDate })
  .strict();

const createTagSchema = z.object({ name: z.string().min(1).max(80), color: z.string().min(1).max(32) }).strict();

export function createPostRoute(deps: { db: LocalDbClient; jwtSecret?: string }) {
  const route = new Hono<AppEnv>();
  const service = new PostService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const perm = (resource: 'posts', action: 'read' | 'create' | 'update' | 'delete') =>
    requirePermission(deps.db, resource, action);

  const org = (c: Parameters<typeof success>[0]) => c.get('orgId')!;

  // Rute statis didaftarkan lebih dulu daripada /posts/:id.
  route.get('/posts/calendar', requireAuth, perm('posts', 'read'), async (c) => {
    const parsed = calendarQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Rentang tanggal kalender tidak valid.');
    }
    return success(c, { posts: service.calendar(org(c), parsed.data.from, parsed.data.to) });
  });

  route.get('/posts/tags', requireAuth, perm('posts', 'read'), (c) =>
    success(c, { tags: service.listTags(org(c)) }),
  );

  route.post('/posts/tags', requireAuth, perm('posts', 'update'), async (c) => {
    const body = await parseJson(c, createTagSchema);
    return success(c, { tag: service.createTag(org(c), body) }, { status: 201 });
  });

  route.delete('/posts/tags/:id', requireAuth, perm('posts', 'update'), (c) =>
    success(c, service.deleteTag(org(c), c.req.param('id') ?? '')),
  );

  route.get('/posts', requireAuth, perm('posts', 'read'), (c) => {
    const parsed = listQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Filter yang dikirim tidak valid. Periksa kembali isian Anda.');
    }
    return success(c, { posts: service.list(org(c), parsed.data) });
  });

  route.get('/posts/:id', requireAuth, perm('posts', 'read'), (c) =>
    success(c, { post: service.get(org(c), c.req.param('id') ?? '') }),
  );

  route.post('/posts', requireAuth, perm('posts', 'create'), billingGuard(deps.db), async (c) => {
    const body = await parseJson(c, createPostSchema);
    const post = service.create(org(c), c.get('user')!.id, body);
    return success(c, { post }, { status: 201, message: 'Postingan berhasil dibuat.' });
  });

  route.patch('/posts/:id', requireAuth, perm('posts', 'update'), async (c) => {
    const body = await parseJson(c, updatePostSchema);
    return success(c, { post: service.patch(org(c), c.req.param('id') ?? '', body) });
  });

  route.delete('/posts/:id', requireAuth, perm('posts', 'delete'), (c) =>
    success(c, service.remove(org(c), c.req.param('id') ?? '')),
  );

  return route;
}
