import { Hono } from 'hono';
import { z } from 'zod';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { billingGuard } from '../middleware/billing';
import { ENTITY_SLUGS } from '../lib/campaign-entities';
import { CampaignService } from '../services/campaign-service';
import { NotificationService } from '../services/notification-service';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, 'Format tanggal tidak valid.');
const goal = z.object({
  metric: z.enum(['impressions', 'likes', 'comments', 'clicks', 'posts', 'followers']),
  target: z.number().finite().min(0),
}).strict();

const campaignFields = {
  name: z.string().min(1).max(255).optional(),
  color: z.string().max(50).optional(),
  description: z.string().max(5000).optional(),
  startDate: isoDate.optional(),
  endDate: isoDate.optional(),
  archived: z.boolean().optional(),
  utmEnabled: z.boolean().optional(),
  client: z.string().max(255).optional(),
  project: z.string().max(255).optional(),
  tags: z.array(z.string().min(1).max(40)).max(30).optional(),
  goals: z.array(goal).max(30).optional(),
};

const createCampaignSchema = z.object({ ...campaignFields, name: z.string().min(1).max(255) }).strict();
const updateCampaignSchema = z.object(campaignFields).strict();
const listQuerySchema = z
  .object({
    page: z.coerce.number().int().min(0).max(1_000_000).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    archived: z.enum(['true', 'false']).optional(),
  })
  .strict();

const itemSchema = z
  .object({
    entityType: z.enum(ENTITY_SLUGS as [string, ...string[]]),
    entityId: z.string().min(1).max(128),
  })
  .strict();

const noteSchema = z
  .object({
    content: z.string().min(1).max(20000),
    parentId: z.string().min(1).max(128).optional(),
    mentions: z.array(z.string().min(1).max(128)).max(50).optional(),
  })
  .strict();
const editNoteSchema = z.object({ content: z.string().min(1).max(20000) }).strict();
const pinSchema = z.object({ pinned: z.boolean() }).strict();
const resolveSchema = z.object({ resolved: z.boolean() }).strict();
const reactionSchema = z.object({ emoji: z.string().min(1).max(16) }).strict();

export function createCampaignRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  notificationService?: NotificationService;
}) {
  const route = new Hono<AppEnv>();
  const service = new CampaignService(deps.db, deps.notificationService ?? new NotificationService(deps.db));
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  // Katalog 90 tidak memuat resource `campaigns`; ikuti controller lama yang
  // memakai `posts:*` (campaigns.controller.ts:111,135,340,360,396).
  const perm = (action: 'read' | 'create' | 'update' | 'delete') =>
    requirePermission(deps.db, 'posts', action);
  // Controller lama memasang @CheckPolicies POSTS_PER_MONTH di semua route.
  const pay = billingGuard(deps.db);
  const org = (c: Parameters<typeof success>[0]) => c.get('orgId')!;
  const user = (c: Parameters<typeof success>[0]) => c.get('user')!;

  // ── Items ────────────────────────────────────────────────────
  route.get('/campaigns/:id/items', requireAuth, perm('read'), pay, (c) =>
    success(c, { items: service.listItems(org(c), c.req.param('id') ?? '') }),
  );

  route.post('/campaigns/:id/items', requireAuth, perm('update'), pay, async (c) => {
    const body = await parseJson(c, itemSchema);
    return success(c, service.addItem(org(c), c.req.param('id') ?? '', user(c).id, body));
  });

  route.delete('/campaigns/:id/items/:entityType/:entityId', requireAuth, perm('update'), pay, (c) =>
    success(
      c,
      service.removeItem(
        org(c),
        c.req.param('id') ?? '',
        c.req.param('entityType') ?? '',
        c.req.param('entityId') ?? '',
      ),
    ),
  );

  // ── Notes & reactions ────────────────────────────────────────
  route.get('/campaigns/:id/notes', requireAuth, perm('read'), pay, (c) =>
    success(c, { notes: service.listNotes(org(c), c.req.param('id') ?? '', user(c).id) }),
  );

  route.post('/campaigns/:id/notes', requireAuth, perm('update'), pay, async (c) => {
    const body = await parseJson(c, noteSchema);
    return success(c, { note: service.createNote(org(c), c.req.param('id') ?? '', user(c).id, body) }, { status: 201 });
  });

  route.patch('/campaigns/:id/notes/:noteId', requireAuth, perm('update'), pay, async (c) => {
    const body = await parseJson(c, editNoteSchema);
    return success(c, {
      note: service.editNote(
        org(c), c.req.param('id') ?? '', c.req.param('noteId') ?? '',
        user(c).id, user(c).isSuperAdmin, body.content,
      ),
    });
  });

  route.put('/campaigns/:id/notes/:noteId', requireAuth, perm('update'), pay, async (c) => {
    const body = await parseJson(c, editNoteSchema);
    return success(c, {
      note: service.editNote(
        org(c), c.req.param('id') ?? '', c.req.param('noteId') ?? '',
        user(c).id, user(c).isSuperAdmin, body.content,
      ),
    });
  });

  route.delete('/campaigns/:id/notes/:noteId', requireAuth, perm('update'), pay, (c) =>
    success(c, service.removeNote(
      org(c), c.req.param('id') ?? '', c.req.param('noteId') ?? '',
      user(c).id, user(c).isSuperAdmin,
    )),
  );

  route.post('/campaigns/:id/notes/:noteId/pin', requireAuth, perm('update'), pay, async (c) => {
    const body = await parseJson(c, pinSchema);
    return success(c, service.setPinned(org(c), c.req.param('id') ?? '', c.req.param('noteId') ?? '', body.pinned));
  });

  route.post('/campaigns/:id/notes/:noteId/resolve', requireAuth, perm('update'), pay, async (c) => {
    const body = await parseJson(c, resolveSchema);
    return success(c, service.setResolved(
      org(c), c.req.param('id') ?? '', c.req.param('noteId') ?? '', user(c).id, body.resolved,
    ));
  });

  route.post('/campaigns/:id/notes/:noteId/reactions', requireAuth, perm('update'), pay, async (c) => {
    const body = await parseJson(c, reactionSchema);
    return success(c, service.toggleReaction(
      org(c), c.req.param('id') ?? '', c.req.param('noteId') ?? '', user(c).id, body.emoji,
    ));
  });

  // ── Campaigns CRUD ───────────────────────────────────────────
  route.get('/campaigns', requireAuth, perm('read'), pay, (c) => {
    const parsed = listQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) {
      return success(c, { campaigns: [] });
    }
    const archived = parsed.data.archived === undefined ? undefined : parsed.data.archived === 'true';
    return success(c, { campaigns: service.list(org(c), parsed.data.page, parsed.data.limit, archived) });
  });

  route.post('/campaigns', requireAuth, perm('create'), pay, async (c) => {
    const body = await parseJson(c, createCampaignSchema);
    return success(c, { campaign: service.create(org(c), user(c).id, body) }, { status: 201 });
  });

  route.get('/campaigns/:id', requireAuth, perm('read'), pay, (c) =>
    success(c, { campaign: service.get(org(c), c.req.param('id') ?? '') }),
  );

  route.patch('/campaigns/:id', requireAuth, perm('update'), pay, async (c) => {
    const body = await parseJson(c, updateCampaignSchema);
    return success(c, { campaign: service.patch(org(c), c.req.param('id') ?? '', body) });
  });

  route.put('/campaigns/:id', requireAuth, perm('update'), pay, async (c) => {
    const body = await parseJson(c, updateCampaignSchema);
    return success(c, { campaign: service.patch(org(c), c.req.param('id') ?? '', body) });
  });

  route.delete('/campaigns/:id', requireAuth, perm('delete'), pay, (c) =>
    success(c, service.remove(org(c), c.req.param('id') ?? '')),
  );

  return route;
}
