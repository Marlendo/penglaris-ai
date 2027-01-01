import { Hono } from 'hono';
import { z } from 'zod';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { authGuard } from '../middleware/auth-guard';
import { requirePermission } from '../middleware/rbac';
import { billingGuard } from '../middleware/billing';
import { IntegrationService } from '../services/integration-service';
import { ChannelCredentialsService } from '../services/channel-credentials-service';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, 'Format tanggal tidak valid.');

const createIntegrationSchema = z
  .object({
    internalId: z.string().min(1).max(128),
    name: z.string().min(1).max(128),
    providerIdentifier: z.string().min(1).max(128),
    type: z.string().min(1).max(64).default('social'),
    token: z.string().min(1).max(4096),
    providerConfigId: z.string().min(1).max(128).optional(),
    providerVersion: z.string().min(1).max(32).optional(),
    disabled: z.boolean().optional(),
    refreshToken: z.string().min(1).max(4096).optional(),
    tokenExpiration: isoDate.optional(),
    profile: z.string().max(2048).optional(),
    picture: z.string().max(2048).optional(),
    inBetweenSteps: z.boolean().optional(),
    refreshNeeded: z.boolean().optional(),
  })
  .strict();

const updateIntegrationSchema = z
  .object({
    name: z.string().min(1).max(128).optional(),
    token: z.string().min(1).max(4096).optional(),
    refreshToken: z.string().min(1).max(4096).optional(),
    tokenExpiration: isoDate.nullable().optional(),
    profile: z.string().max(2048).optional(),
    picture: z.string().max(2048).optional(),
    disabled: z.boolean().optional(),
    inBetweenSteps: z.boolean().optional(),
    refreshNeeded: z.boolean().optional(),
    providerConfigId: z.string().min(1).max(128).nullable().optional(),
    providerVersion: z.string().min(1).max(32).optional(),
  })
  .strict();

const createConfigSchema = z
  .object({
    identifier: z.string().min(1).max(128),
    name: z.string().min(1).max(128),
    clientId: z.string().max(4096).optional(),
    clientSecret: z.string().max(4096).optional(),
    additionalConfig: z.record(z.unknown()).optional(),
    enabled: z.boolean().optional(),
    redirectUri: z.string().max(2048).optional(),
    scopes: z.string().max(2048).optional(),
    setupNotes: z.string().max(4096).optional(),
    version: z.string().min(1).max(32).optional(),
  })
  .strict();

const updateConfigSchema = createConfigSchema.omit({ identifier: true, version: true }).partial().strict();

export interface IntegrationRouteDeps {
  db: LocalDbClient;
  jwtSecret?: string;
  encryptionKey?: string;
}

export function createIntegrationRoute(deps: IntegrationRouteDeps) {
  const route = new Hono<AppEnv>();
  const integrationService = new IntegrationService(deps.db, deps.encryptionKey);
  const credentialsService = new ChannelCredentialsService(deps.db, deps.encryptionKey);
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const perm = (resource: 'channels', action: 'read' | 'create' | 'update' | 'delete' | 'manage') =>
    requirePermission(deps.db, resource, action);
  const org = (c: Parameters<typeof success>[0]) => c.get('orgId')!;

  // RBAC resource `channels` (integrations.controller.ts:79,115,336;
  // channel-config.per-tenant.controller.ts:33).
  route.get('/integrations', requireAuth, perm('channels', 'read'), (c) =>
    success(c, { integrations: integrationService.list(org(c)) }),
  );

  route.get('/integrations/:id', requireAuth, perm('channels', 'read'), (c) =>
    success(c, { integration: integrationService.get(org(c), c.req.param('id') ?? '') }),
  );

  route.post('/integrations', requireAuth, perm('channels', 'create'), billingGuard(deps.db), async (c) => {
    const body = await parseJson(c, createIntegrationSchema);
    return success(c, { integration: await integrationService.create(org(c), body) }, { status: 201 });
  });

  route.patch('/integrations/:id', requireAuth, perm('channels', 'update'), async (c) => {
    const body = await parseJson(c, updateIntegrationSchema);
    return success(c, { integration: await integrationService.patch(org(c), c.req.param('id') ?? '', body) });
  });

  route.delete('/integrations/:id', requireAuth, perm('channels', 'delete'), (c) =>
    success(c, integrationService.remove(org(c), c.req.param('id') ?? '')),
  );

  // Konfigurasi kredensial per-org: secret terenkripsi `v2:`, GET metadata saja.
  route.get('/channels/config', requireAuth, perm('channels', 'manage'), (c) =>
    success(c, { configs: credentialsService.list(org(c)) }),
  );

  route.get('/channels/config/:id', requireAuth, perm('channels', 'manage'), (c) =>
    success(c, { config: credentialsService.get(org(c), c.req.param('id') ?? '') }),
  );

  route.post('/channels/config', requireAuth, perm('channels', 'manage'), async (c) => {
    const body = await parseJson(c, createConfigSchema);
    return success(c, { config: await credentialsService.create(org(c), body) }, { status: 201 });
  });

  route.patch('/channels/config/:id', requireAuth, perm('channels', 'manage'), async (c) => {
    const body = await parseJson(c, updateConfigSchema);
    return success(c, { config: await credentialsService.patch(org(c), c.req.param('id') ?? '', body) });
  });

  route.delete('/channels/config/:id', requireAuth, perm('channels', 'manage'), (c) =>
    success(c, credentialsService.remove(org(c), c.req.param('id') ?? '')),
  );

  return route;
}
