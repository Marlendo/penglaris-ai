import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { billingGuard } from '../middleware/billing';
import { requirePermission } from '../middleware/rbac';
import { StockMediaService } from '../services/stock-media-service';

const pageSchema = z.string().regex(/^[1-9]\d{0,2}$/).optional().default('1');
const querySchema = z.string().max(200).optional().default('');
const orientationSchema = z.enum(['landscape', 'portrait', 'squarish']).optional();
const colorSchema = z.enum([
  'black_and_white', 'black', 'white', 'gray', 'red', 'orange',
  'yellow', 'green', 'blue', 'purple', 'brown',
]).optional();
const sizeSchema = z.enum(['small', 'medium', 'large']).optional();

const photosQuery = z.object({
  query: querySchema, page: pageSchema, orientation: orientationSchema, color: colorSchema,
}).strict();
const videosQuery = z.object({
  query: querySchema, page: pageSchema, orientation: orientationSchema, size: sizeSchema,
}).strict();
const vectorsQuery = z.object({
  query: querySchema, page: pageSchema, orientation: orientationSchema, color: colorSchema,
}).strict();
const simpleQuery = z.object({ query: querySchema, page: pageSchema }).strict();
const relatedIdSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter pencarian tidak valid.');
  return result.data;
}

/**
 * Port `StockMediaController` (`stock-media.controller.ts:12-94`):
 * `@CheckPolicies([Read, MEDIA])` → `billingGuard` 402 dan
 * `@RequirePermission('media', 'read')` → 403, pada tiap endpoint GET.
 * Read-only: tanpa download/import aset, favorit, koleksi, atau content pack.
 */
export function createStockMediaRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: StockMediaService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new StockMediaService();
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const pay = billingGuard(deps.db);
  const mediaRead = requirePermission(deps.db, 'media', 'read');

  route.get('/media/stock/photos', requireAuth, bindContextOrg, pay, mediaRead, async (c) => {
    const q = parse(photosQuery, c.req.query());
    return success(c, await service.searchPhotos(q.query ?? '', Number(q.page ?? '1'), q.orientation, q.color));
  });

  route.get('/media/stock/photos/:id/related', requireAuth, bindContextOrg, pay, mediaRead, async (c) => {
    const id = parse(relatedIdSchema, c.req.param('id'));
    return success(c, await service.getRelatedPhotos(id));
  });

  route.get('/media/stock/videos', requireAuth, bindContextOrg, pay, mediaRead, async (c) => {
    const q = parse(videosQuery, c.req.query());
    return success(c, await service.searchVideos(q.query ?? '', Number(q.page ?? '1'), q.orientation, q.size));
  });

  route.get('/media/stock/videos/:id/related', requireAuth, bindContextOrg, pay, mediaRead, async (c) => {
    const id = parse(relatedIdSchema, c.req.param('id'));
    return success(c, await service.getRelatedVideos(id));
  });

  route.get('/media/stock/audio', requireAuth, bindContextOrg, pay, mediaRead, async (c) => {
    const q = parse(simpleQuery, c.req.query());
    return success(c, await service.searchAudio(q.query ?? '', Number(q.page ?? '1')));
  });

  route.get('/media/stock/vectors', requireAuth, bindContextOrg, pay, mediaRead, async (c) => {
    const q = parse(vectorsQuery, c.req.query());
    return success(c, await service.searchVectors(q.query ?? '', Number(q.page ?? '1'), q.orientation, q.color));
  });

  route.get('/media/stock/stickers', requireAuth, bindContextOrg, pay, mediaRead, async (c) => {
    const q = parse(simpleQuery, c.req.query());
    return success(c, await service.searchStickers(q.query ?? '', Number(q.page ?? '1')));
  });

  route.get('/media/stock/icons', requireAuth, bindContextOrg, pay, mediaRead, async (c) => {
    const q = parse(simpleQuery, c.req.query());
    return success(c, await service.searchIcons(q.query ?? '', Number(q.page ?? '1')));
  });

  return route;
}
