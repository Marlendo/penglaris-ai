import { Hono } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import type { LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { PublicShareRateLimiter } from '../lib/public-rate-limit';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { ShortLinkService } from '../services/shortlink-service';

const credentialMap = z.record(z.string().max(2048)).refine((v) => Object.keys(v).length <= 30, {
  message: 'Terlalu banyak field kredensial.',
});
const domainSchema = z
  .string()
  .min(3)
  .max(255)
  .regex(/^[a-z0-9.-]+(?::\d{1,5})?$/i, 'Domain kustom tidak valid.');

const configSchema = z
  .object({
    credentials: credentialMap.optional(),
    extraConfig: credentialMap.optional(),
    customDomain: domainSchema.optional(),
    name: z.string().min(1).max(120).optional(),
    version: z.string().min(1).max(30).optional(),
    enabled: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
const setActiveSchema = z.object({ configId: z.string().min(1).max(128).optional() }).strict();
const createLinkSchema = z
  .object({
    originalUrl: z.string().min(1).max(2048),
    postId: z.string().min(1).max(128).optional(),
    provider: z.string().min(1).max(120).optional(),
  })
  .strict();
const patchLinkSchema = z.object({ originalUrl: z.string().min(1).max(2048) }).strict();
const snapshotsQuerySchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();

function clientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || 'local';
}

/**
 * Base URL publik untuk shortUrl: PUBLIC_BASE_URL bila valid http/https,
 * else origin request (perilaku lama). Tidak pernah melempar error.
 */
export function resolveShortLinkBase(requestOrigin: string, configured?: string): string {
  const raw = (configured ?? process.env.PUBLIC_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        parsed.hostname &&
        !parsed.username &&
        !parsed.password
      ) {
        return (parsed.origin + parsed.pathname.replace(/\/+$/, '')).replace(/\/+$/, '');
      }
    } catch {
      // env invalid → fallback origin request
    }
  }
  return requestOrigin;
}

export function createShortLinkRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  encryptionKey?: string;
  redirectLimiter?: PublicShareRateLimiter;
}) {
  const route = new Hono<AppEnv>();
  const service = new ShortLinkService(deps.db, deps.encryptionKey);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const limiter = deps.redirectLimiter ?? new PublicShareRateLimiter();
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });
  const configPerm = requirePermission(deps.db, 'shortlink-config', 'manage');
  const linkRead = requirePermission(deps.db, 'posts', 'read');
  const linkWrite = requirePermission(deps.db, 'posts', 'update');

  // ── Config per-org (RBAC shortlink-config:manage, tanpa billing gate) ──
  route.get('/settings/shortlinks/config', requireAuth, bindContextOrg, configPerm, (c) =>
    success(c, service.listConfigs(c.get('orgId')!)),
  );

  route.put('/settings/shortlinks/config/:identifier', requireAuth, bindContextOrg, configPerm, async (c) => {
    const body = await parseJson(c, configSchema);
    return success(c, {
      config: await service.upsertConfig(c.get('orgId')!, c.req.param('identifier') ?? '', body),
    });
  });

  route.post('/settings/shortlinks/config/:identifier/set-active', requireAuth, bindContextOrg, configPerm, async (c) => {
    const body = await parseJson(c, setActiveSchema);
    return success(c, service.setActive(c.get('orgId')!, c.req.param('identifier') ?? '', body.configId));
  });

  route.delete('/settings/shortlinks/config/:identifier', requireAuth, bindContextOrg, configPerm, (c) =>
    success(c, service.deleteConfig(c.get('orgId')!, c.req.param('identifier') ?? '')),
  );

  // ── ShortLink CRUD scoped org (record lokal; provider eksternal ditunda) ──
  route.get('/shortlinks', requireAuth, bindContextOrg, linkRead, (c) =>
    success(c, { shortLinks: service.listLinks(c.get('orgId')!) }),
  );

  route.post('/shortlinks', requireAuth, bindContextOrg, linkWrite, async (c) => {
    const body = await parseJson(c, createLinkSchema);
    const origin = resolveShortLinkBase(new URL(c.req.url).origin);
    return success(c, { shortLink: await service.createLink(c.get('orgId')!, body, origin) }, { status: 201 });
  });

  route.get('/shortlinks/code/:code', requireAuth, bindContextOrg, linkRead, (c) =>
    success(c, { shortLink: service.getLinkByCode(c.get('orgId')!, c.req.param('code') ?? '') }),
  );

  route.get('/shortlinks/:id/snapshots', requireAuth, bindContextOrg, linkRead, (c) => {
    const parsed = snapshotsQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Filter snapshot tidak valid.');
    }
    return success(c, {
      snapshots: service.snapshots(c.get('orgId')!, c.req.param('id') ?? '', parsed.data.from, parsed.data.to),
    });
  });

  route.get('/shortlinks/:id', requireAuth, bindContextOrg, linkRead, (c) =>
    success(c, { shortLink: service.getLink(c.get('orgId')!, c.req.param('id') ?? '') }),
  );

  route.patch('/shortlinks/:id', requireAuth, bindContextOrg, linkWrite, async (c) => {
    const body = await parseJson(c, patchLinkSchema);
    return success(c, { shortLink: service.patchLink(c.get('orgId')!, c.req.param('id') ?? '', body) });
  });

  route.delete('/shortlinks/:id', requireAuth, bindContextOrg, linkWrite, (c) =>
    success(c, service.deleteLink(c.get('orgId')!, c.req.param('id') ?? '')),
  );

  // ── Redirect publik: /s/:code, tanpa auth, rate-limit per code+IP ──
  route.get('/s/:code', async (c) => {
    const code = c.req.param('code') ?? '';
    c.header('Cache-Control', 'private, no-store');
    try {
      limiter.assertAllowed('shortlink-redirect', code, clientIp(c));
      const resolved = service.resolveForRedirect(code);
      service.recordClick(resolved.orgId, resolved.linkId);
      console.info('[shortlink-redirect] status=302');
      return c.redirect(resolved.originalUrl, 302);
    } catch (err) {
      const status = err instanceof AppError ? err.status : 500;
      console.info(`[shortlink-redirect] status=${status}`);
      throw err;
    }
  });

  return route;
}
