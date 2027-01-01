import { Hono } from 'hono';
import { z } from 'zod';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { authGuard } from '../middleware/auth-guard';
import { resolveOrgContext } from '../lib/org-context';
import { NOTIFICATION_CATEGORIES } from '../lib/notifications';
import { NotificationService } from '../services/notification-service';

const channelToggles = z.object({
  email: z.boolean().optional(),
  push: z.boolean().optional(),
  inApp: z.boolean().optional(),
}).strict();

const categoryEntries = Object.fromEntries(
  NOTIFICATION_CATEGORIES.map((category) => [category, channelToggles.optional()]),
) as Record<(typeof NOTIFICATION_CATEGORIES)[number], z.ZodOptional<typeof channelToggles>>;

const preferencesSchema = z
  .object({
    masters: channelToggles.optional(),
    categories: z.object(categoryEntries).strict().optional(),
    digestFrequency: z.enum(['instant', 'daily', 'weekly', 'never']).optional(),
  })
  .strict();

const listQuerySchema = z
  .object({
    page: z.coerce.number().int().min(0).max(1_000_000).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

export function createNotificationRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  service?: NotificationService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new NotificationService(deps.db);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const orgGuard = async (c: Parameters<typeof success>[0], next: () => Promise<void>) => {
    await resolveOrgContext(c, deps.db);
    await next();
  };

  route.get('/notifications', requireAuth, orgGuard, (c) => {
    const parsed = listQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) {
      return success(c, { notifications: [], total: 0 });
    }
    return success(c, service.list(c.get('orgId')!, c.get('user')!.id, parsed.data.page, parsed.data.limit));
  });

  route.patch('/notifications/:id/read', requireAuth, orgGuard, (c) =>
    success(c, service.markRead(c.get('orgId')!, c.get('user')!.id, c.req.param('id') ?? '')),
  );

  route.post('/notifications/read-all', requireAuth, orgGuard, (c) =>
    success(c, service.markAllRead(c.get('orgId')!, c.get('user')!.id)),
  );

  route.get('/notification-preferences', requireAuth, (c) =>
    success(c, { preferences: service.getPreferences(c.get('user')!.id) }),
  );

  route.patch('/notification-preferences', requireAuth, async (c) => {
    const body = await parseJson(c, preferencesSchema);
    return success(c, { preferences: service.updatePreferences(c.get('user')!.id, body) });
  });

  // Alias mengikuti notifikasi.controller.ts:113 (POST /preferences).
  route.post('/notification-preferences', requireAuth, async (c) => {
    const body = await parseJson(c, preferencesSchema);
    return success(c, { preferences: service.updatePreferences(c.get('user')!.id, body) });
  });

  return route;
}
