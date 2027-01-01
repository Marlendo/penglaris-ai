import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { SocialCommentsReadService, VALID_COMMENT_STATUSES } from '../services/social-comments-read-service';

const idSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const cursorSchema = z.string().regex(
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/,
);
const idList = z.string().max(1000).transform((raw) =>
  raw.split(',').map((s) => s.trim()).filter(Boolean),
).pipe(z.array(idSchema).max(20));

const inboxQuery = z.object({
  status: z.enum(VALID_COMMENT_STATUSES).optional(),
  assigneeId: idSchema.optional(),
  cursor: cursorSchema.optional(),
  unreadOnly: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  campaignId: idList.optional(),
  integrationId: idList.optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(50)).optional(),
  sentiment: z.enum(['positive', 'neutral', 'negative']).optional(),
  priority: z.enum(['high', 'medium', 'low']).optional(),
  sortBy: z.literal('priority').optional(),
}).strict();

const postCommentsQuery = z.object({ cursor: cursorSchema.optional() }).strict();

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, any>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError(400, 'VALIDATION_ERROR', 'Parameter tidak valid.');
  return result.data;
}

/**
 * Port subset READ dari `SocialCommentsController` (`social-comments.controller.ts`):
 * `@Get('/inbox')` :23, `@Get('/inbox/unread-count')` :42,
 * `@Get('/:id/social-comments')` :68, `@Get('/:id/social-comments/unread-count')` :148.
 * Keempatnya **tidak** memasang `@RequirePermission` / `@CheckPolicies` →
 * auth + org context saja (tanpa RBAC & tanpa billing gate di controller lama).
 * Semua mutasi (sync, reply, like, status, assign) sengaja tidak dipasang.
 */
export function createSocialCommentsReadRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: SocialCommentsReadService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new SocialCommentsReadService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });

  route.get('/posts/inbox', requireAuth, bindContextOrg, (c) => {
    const q = parse(inboxQuery, c.req.query());
    return success(c, service.getInbox(c.get('orgId')!, {
      status: q.status,
      assigneeId: q.assigneeId,
      cursor: q.cursor,
      unreadOnly: q.unreadOnly,
      campaignIds: q.campaignId ? [...q.campaignId] : undefined,
      integrationIds: q.integrationId ? [...q.integrationId] : undefined,
      limit: q.limit,
      sentiment: q.sentiment,
      priority: q.priority,
      sortBy: q.sortBy,
    }));
  });

  route.get('/posts/inbox/unread-count', requireAuth, bindContextOrg, (c) =>
    success(c, service.getInboxUnreadCount(c.get('orgId')!)),
  );

  route.get('/posts/:id/social-comments', requireAuth, bindContextOrg, (c) => {
    const id = parse(idSchema, c.req.param('id'));
    const q = parse(postCommentsQuery, c.req.query());
    return success(c, service.getComments(c.get('orgId')!, c.get('user')!.id, id, q.cursor));
  });

  route.get('/posts/:id/social-comments/unread-count', requireAuth, bindContextOrg, (c) => {
    const id = parse(idSchema, c.req.param('id'));
    return success(c, service.getUnreadCount(c.get('orgId')!, c.get('user')!.id, id));
  });

  return route;
}
