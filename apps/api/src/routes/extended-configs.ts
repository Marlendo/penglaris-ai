import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { createMiddleware } from 'hono/factory';
import type { LocalDbClient } from '@penglaris/db';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { resolveOrgContext } from '../lib/org-context';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { CommsConfigService } from '../services/comms-config-service';
import { VpnConfigService } from '../services/vpn-config-service';
import { ContentPackConfigService } from '../services/content-pack-config-service';

const credentialsSchema = (value: Record<string, string>) => Object.keys(value).length <= 50;
const boundedCredentials = z.record(z.string(), z.string().max(2048)).refine(credentialsSchema, {
  message: 'Terlalu banyak field kredensial.',
});
const extraConfigSchema = z.record(z.string(), z.unknown()).refine((v) => Object.keys(v).length <= 50, {
  message: 'Terlalu banyak field konfigurasi.',
});

const commsUpsertSchema = z
  .object({
    credentials: boundedCredentials.optional(),
    enabled: z.boolean().optional(),
    extraConfig: extraConfigSchema.optional(),
  })
  .strict();
const vpnUpsertSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    credentials: boundedCredentials.optional(),
    regions: z.array(z.string().min(1).max(128)).max(100).optional(),
    enabled: z.boolean().optional(),
  })
  .strict();
const contentPackUpsertSchema = z
  .object({ credentials: boundedCredentials.optional(), extraConfig: extraConfigSchema.optional() })
  .strict();

function guards(db: LocalDbClient, jwtSecret?: string) {
  const requireAuth = authGuard({ db, jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, db));
    await next();
  });
  return { requireAuth, bindContextOrg };
}

const IDENTIFIER = z.string().min(1).max(64).regex(/^[a-z0-9][a-z0-9_-]*$/i);
const identifierOf = (c: Context<AppEnv>) => {
  const raw = c.req.param('identifier') ?? '';
  const parsed = IDENTIFIER.safeParse(raw);
  if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Identifier provider tidak valid.');
  return parsed.data;
};

/**
 * Comms config: `comms-settings.controller.ts:34-129` — RBAC `settings:read/update`,
 * tanpa billing gate. Katalog & CommsUserLink read-only; OAuth/platform-connect/
 * test/ensureWebhookUrl/link mutasi ditunda (butuh handshake & outbound).
 */
export function createCommsConfigRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  encryptionKey?: string;
  service?: CommsConfigService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new CommsConfigService(deps.db, deps.encryptionKey);
  const { requireAuth, bindContextOrg } = guards(deps.db, deps.jwtSecret);
  const readPerm = requirePermission(deps.db, 'settings', 'read');
  const updatePerm = requirePermission(deps.db, 'settings', 'update');

  route.get('/settings/comms/catalog', requireAuth, bindContextOrg, readPerm, (c) =>
    success(c, { providers: service.catalog() }),
  );

  route.get('/settings/comms/config', requireAuth, bindContextOrg, readPerm, (c) =>
    success(c, service.config(c.get('orgId')!)),
  );

  route.get('/settings/comms/links', requireAuth, bindContextOrg, readPerm, (c) =>
    success(c, { links: service.listLinks(c.get('orgId')!) }),
  );

  route.get('/settings/comms/links/:id', requireAuth, bindContextOrg, readPerm, (c) => {
    const link = service.getLink(c.get('orgId')!, c.req.param('id') ?? '');
    if (!link) throw new AppError(404, 'NOT_FOUND', 'Tautan pengguna tidak ditemukan.');
    return success(c, { link });
  });

  route.put('/settings/comms/config/:identifier', requireAuth, bindContextOrg, updatePerm, async (c) => {
    const identifier = identifierOf(c);
    const body = await parseJson(c, commsUpsertSchema);
    await service.upsert(c.get('orgId')!, identifier, body);
    return success(c, { identifier, success: true });
  });

  route.delete('/settings/comms/config/:identifier', requireAuth, bindContextOrg, updatePerm, (c) => {
    if (!service.delete(c.get('orgId')!, identifierOf(c))) {
      throw new AppError(404, 'NOT_FOUND', 'Konfigurasi comms tidak ditemukan.');
    }
    return success(c, { success: true });
  });

  return route;
}

/**
 * VPN config: `org-vpn-settings.controller.ts:25-77` — RBAC `settings:read/update`,
 * tanpa billing gate. Test connection & egress proxy ditunda.
 */
export function createVpnConfigRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  encryptionKey?: string;
  service?: VpnConfigService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new VpnConfigService(deps.db, deps.encryptionKey);
  const { requireAuth, bindContextOrg } = guards(deps.db, deps.jwtSecret);
  const readPerm = requirePermission(deps.db, 'settings', 'read');
  const updatePerm = requirePermission(deps.db, 'settings', 'update');

  route.get('/settings/vpn/providers', requireAuth, bindContextOrg, readPerm, (c) =>
    success(c, { providers: service.catalog() }),
  );

  route.get('/settings/vpn/config', requireAuth, bindContextOrg, readPerm, (c) =>
    success(c, { providers: service.list(c.get('orgId')!) }),
  );

  route.put('/settings/vpn/config/:identifier', requireAuth, bindContextOrg, updatePerm, async (c) => {
    const identifier = identifierOf(c);
    const body = await parseJson(c, vpnUpsertSchema);
    await service.upsert(c.get('orgId')!, identifier, body);
    return success(c, { identifier, success: true });
  });

  route.delete('/settings/vpn/config/:identifier', requireAuth, bindContextOrg, updatePerm, (c) => {
    if (!service.delete(c.get('orgId')!, identifierOf(c))) {
      throw new AppError(404, 'NOT_FOUND', 'Konfigurasi VPN tidak ditemukan.');
    }
    return success(c, { success: true });
  });

  return route;
}

/**
 * Content-pack config: `content-pack.controller.ts:34-125` — RBAC
 * `media-config:manage` pada semua aksi, tanpa billing gate. Test connection &
 * content fetching ditunda.
 */
export function createContentPackConfigRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  encryptionKey?: string;
  service?: ContentPackConfigService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new ContentPackConfigService(deps.db, deps.encryptionKey);
  const { requireAuth, bindContextOrg } = guards(deps.db, deps.jwtSecret);
  const managePerm = requirePermission(deps.db, 'media-config', 'manage');

  route.get('/settings/content-packs/providers', requireAuth, bindContextOrg, managePerm, (c) =>
    success(c, { providers: service.catalog() }),
  );

  route.get('/settings/content-packs/config', requireAuth, bindContextOrg, managePerm, (c) =>
    success(c, service.list(c.get('orgId')!)),
  );

  route.put('/settings/content-packs/config/:identifier', requireAuth, bindContextOrg, managePerm, async (c) => {
    const identifier = identifierOf(c);
    const body = await parseJson(c, contentPackUpsertSchema);
    await service.upsert(c.get('orgId')!, identifier, body);
    return success(c, { identifier, success: true });
  });

  route.post('/settings/content-packs/config/:identifier/set-active', requireAuth, bindContextOrg, managePerm, async (c) => {
    return success(c, await service.setActive(c.get('orgId')!, identifierOf(c)));
  });

  route.post('/settings/content-packs/deactivate', requireAuth, bindContextOrg, managePerm, async (c) =>
    success(c, await service.setActive(c.get('orgId')!, null)),
  );

  route.delete('/settings/content-packs/config/:identifier', requireAuth, bindContextOrg, managePerm, (c) => {
    if (!service.delete(c.get('orgId')!, identifierOf(c))) {
      throw new AppError(404, 'NOT_FOUND', 'Konfigurasi content pack tidak ditemukan.');
    }
    return success(c, { success: true });
  });

  return route;
}
