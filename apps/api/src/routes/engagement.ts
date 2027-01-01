import { Hono } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import { and, eq, isNull } from 'drizzle-orm';
import { posts, type LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { EngagementService } from '../services/engagement-service';
import { AnalyticsReadService, parseDateRange } from '../services/analytics-read-service';
import { WebhookDispatchService } from '../services/webhook-dispatch-service';

// parentId opsional: tabel `comments` tidak punya kolom parent_id, tetapi keberadaan
// parentId pada request menandai balasan → event `comment.reply` (legacy
// social.comments.service.ts:940 mengirim reply, bukan keduanya).
const createCommentSchema = z
  .object({ comment: z.string().min(1).max(5000), parentId: z.string().min(1).max(128).optional() })
  .strict();
const commentQuerySchema = z.object({ unread: z.enum(['true', 'false']).optional() }).strict();
const inboxQuerySchema = z
  .object({
    page: z.coerce.number().int().min(0).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    unread: z.enum(['true', 'false']).default('false'),
  })
  .strict();
const summaryQuerySchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    integrations: z.string().max(2000).optional(),
  })
  .strict();
const postAnalyticsQuerySchema = z
  .object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })
  .strict();
const alertRulesQuerySchema = z.object({ enabled: z.enum(['true', 'false']).optional() }).strict();

function queryOf<T extends z.ZodTypeAny>(c: { req: { url: string } }, schema: T): z.infer<T> {
  const parsed = schema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Parameter permintaan tidak valid.');
  }
  return parsed.data as z.infer<T>;
}

export function createEngagementRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  webhookDispatcher?: WebhookDispatchService;
}) {
  const route = new Hono<AppEnv>();
  const comments = new EngagementService(deps.db);
  const analytics = new AnalyticsReadService(deps.db);
  const dispatcher = deps.webhookDispatcher ?? new WebhookDispatchService(deps.db, deps.jwtSecret);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const perm = (action: 'read' | 'create' | 'delete') =>
    requirePermission(deps.db, 'comments', action);

  /** Bind org dari konteks auth (X-Org-Id/cookie) untuk route tanpa :id. */
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });

  // ── Comment inbox (internal lintas post; auth + org + comments:read, tanpa billing) ──
  route.get('/comments', requireAuth, bindContextOrg, perm('read'), (c) => {
    const q = queryOf(c, inboxQuerySchema);
    return success(c, comments.inbox(c.get('orgId')!, c.get('user')!.id, {
      page: q.page,
      limit: q.limit,
      unread: q.unread === 'true',
    }));
  });

  // ── Post comments (internal) ─────────────────────────────────
  route.get('/posts/:id/comments', requireAuth, bindContextOrg, perm('read'), (c) => {
    const q = queryOf(c, commentQuerySchema);
    return success(c, {
      comments: comments.list(
        c.get('orgId')!,
        c.req.param('id') ?? '',
        c.get('user')!.id,
        q.unread === 'true',
      ),
    });
  });

  route.post('/posts/:id/comments', requireAuth, bindContextOrg, perm('create'), async (c) => {
    const body = await parseJson(c, createCommentSchema);
    const orgId = c.get('orgId')!;
    const postId = c.req.param('id') ?? '';
    const comment = comments.create(orgId, postId, c.get('user')!.id, body.comment);
    const post = deps.db
      .select({ integrationId: posts.integrationId })
      .from(posts)
      .where(and(eq(posts.id, postId), eq(posts.organizationId, orgId), isNull(posts.deletedAt)))
      .get();
    const event = body.parentId ? 'comment.reply' : 'comment.new';
    // Best-effort: kegagalan delivery tidak mengubah hasil pembuatan komentar.
    try {
      await dispatcher.dispatchEvent(orgId, event, {
        postId,
        commentId: comment.id,
        content: comment.content,
        integrationId: post?.integrationId,
      });
    } catch {
      // delivery tidak pernah menggagalkan komentar
    }
    return success(c, { comment }, { status: 201 });
  });

  route.delete('/posts/:id/comments/:commentId', requireAuth, bindContextOrg, perm('delete'), (c) =>
    success(c, {
      ...comments.remove(
        c.get('orgId')!,
        c.req.param('id') ?? '',
        c.req.param('commentId') ?? '',
        c.get('user')!.id,
        c.get('user')!.isSuperAdmin,
      ),
    }),
  );

  // ── Analytics read (auth-only + org context, mengikuti controller lama) ──
  const summaryHandler = (c: Parameters<typeof success>[0]) => {
    const q = queryOf(c, summaryQuerySchema);
    return success(c, {
      summary: analytics.summary(c.get('orgId')!, parseDateRange(q.from, q.to), q.integrations),
    });
  };
  route.get('/analytics/summary', requireAuth, bindContextOrg, summaryHandler);
  route.get('/public/v1/analytics/overview', requireAuth, bindContextOrg, summaryHandler);

  const postDetailHandler = (c: Parameters<typeof success>[0], postId: string) => {
    const q = queryOf(c, postAnalyticsQuerySchema);
    const range = q.date ? parseDateRange(q.date, q.date) : undefined;
    return success(c, { analytics: analytics.postDetail(c.get('orgId')!, postId, range) });
  };
  route.get('/analytics/posts/:id', requireAuth, bindContextOrg, (c) =>
    postDetailHandler(c, c.req.param('id') ?? ''),
  );
  route.get('/public/v1/analytics/post/:postId', requireAuth, bindContextOrg, (c) =>
    postDetailHandler(c, c.req.param('postId') ?? ''),
  );

  const alertRulesHandler = (c: Parameters<typeof success>[0]) => {
    const q = queryOf(c, alertRulesQuerySchema);
    return success(c, {
      alertRules: analytics.alertRules(c.get('orgId')!, q.enabled === 'true'),
    });
  };
  route.get('/analytics/alert-rules', requireAuth, bindContextOrg, alertRulesHandler);
  route.get('/public/v1/analytics/alert-rules', requireAuth, bindContextOrg, alertRulesHandler);

  return route;
}
