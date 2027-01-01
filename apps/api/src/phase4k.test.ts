import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  aiOrgProviderConfigs,
  aiSpendLogs,
  applyMigrations,
  createLocalDb,
  featuredProviders,
  seedRbacCatalog,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import type { AppEnv } from './lib/context';
import { handleError } from './middleware/error-handler';
import { authGuard } from './middleware/auth-guard';
import { requirePermission } from './middleware/rbac';
import { resolveOrgContext } from './lib/org-context';
import { success } from './lib/envelope';
import { AiSettingsService } from './services/ai-settings-service';
import type { AiCatalogEntry } from './lib/ai-provider-catalog';

const JWT_SECRET = 'pm0001-phase4k-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = 'cd'.repeat(32);

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;

function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((entry) => entry.split(';')[0])
    .filter((pair) => !/=$/.test(pair))
    .join('; ');
}

function accessFromCookie(cookie: string): string {
  return decodeURIComponent(cookie.split('; ').find((p) => p.startsWith('auth='))!.slice('auth='.length));
}

function csrfFromCookie(cookie: string): string {
  return decodeURIComponent(
    cookie.split('; ').find((p) => p.startsWith('csrf_token='))!.slice('csrf_token='.length),
  );
}

async function register(email: string) {
  const res = await app.request('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'SandiKuat123!' }),
  });
  return { cookie: cookiesFrom(res), userId: (await res.json()).data.user.id as string };
}

async function createOrg(cookie: string, name: string): Promise<string> {
  const res = await app.request('/organizations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
      'x-csrf-token': csrfFromCookie(cookie),
    },
    body: JSON.stringify({ name }),
  });
  expect(res.status).toBe(201);
  return (await res.json()).data.organization.id as string;
}

function authHeader(cookie: string, orgId: string): Record<string, string> {
  return { Authorization: `Bearer ${accessFromCookie(cookie)}`, 'X-Org-Id': orgId };
}

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY });
});

afterAll(() => local.close());

describe('Phase 4k — AI provider config, catalog & status per-org', () => {
  test('katalog 31 provider AI dari metadata aktual (7 direct / 19 hub / 5 action)', async () => {
    const owner = await register('ai-catalog@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Katalog AI');
    db.insert(featuredProviders).values({ id: 'fp-openai', domain: 'ai', providerId: 'openai', sortOrder: 1 }).run();

    const res = await app.request('/settings/ai/providers', { headers: authHeader(owner.cookie, org) });
    expect(res.status).toBe(200);
    const providers = (await res.json()).data.providers;
    expect(providers).toHaveLength(31);
    expect(providers.filter((p: any) => p.kind === 'direct')).toHaveLength(7);
    expect(providers.filter((p: any) => p.kind === 'hub')).toHaveLength(19);
    expect(providers.filter((p: any) => p.kind === 'action')).toHaveLength(5);
    expect(providers.every((p: any) => p.lifecycle === 'active' && p.version === 'v1')).toBe(true);
    expect(providers.find((p: any) => p.providerId === 'openai').featured).toBe(true);
    expect(providers.find((p: any) => p.providerId === 'anthropic').featured).toBe(false);
  });

  test('buat config → GET metadata tanpa secret, ciphertext v2:, status enabled; dua provider terisolasi', async () => {
    const owner = await register('ai-owner@contoh.id');
    const org = await createOrg(owner.cookie, 'Org AI');
    const h = authHeader(owner.cookie, org);

    expect((await (await app.request('/ai/status', { headers: h })).json()).data.enabled).toBe(false);

    const created = await app.request('/settings/ai/config/openai', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({
        credentials: { apiKey: 'sk-rahasia-openai' },
        defaultModel: 'gpt-4.1-mini',
        budgetMonthlyCap: 25,
      }),
    });
    expect(created.status).toBe(200);
    const meta = (await created.json()).data.config;
    expect(meta.hasCredentials).toBe(true);
    expect(meta.hasExtraConfig).toBe(false);
    expect(JSON.stringify(meta)).not.toContain('sk-rahasia-openai');
    expect(JSON.stringify(meta)).not.toContain('credentials');

    const stored = db
      .select()
      .from(aiOrgProviderConfigs)
      .where(eq(aiOrgProviderConfigs.id, meta.id))
      .get()!;
    expect(stored.credentials?.startsWith('v2:')).toBe(true);
    expect(stored.credentials).not.toContain('sk-rahasia-openai');

    const config = await (await app.request('/settings/ai/config', { headers: h })).json();
    expect(config.data.providers).toHaveLength(1);
    expect(JSON.stringify(config.data)).not.toContain('sk-rahasia-openai');
    expect(config.data.aiReady).toBe(true);

    const status = await (await app.request('/ai/status', { headers: h })).json();
    expect(status.data.enabled).toBe(true);
    expect(status.data.hasActiveProvider).toBe(true);
    expect(status.data.activeProvider).toBe('openai');
    expect(status.data.providers.catalog).toBe(31);

    // Provider kedua untuk org sama: dibuat non-aktif agar tidak menimpa active.
    const second = await app.request('/settings/ai/config/anthropic', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ credentials: { apiKey: 'sk-rahasia-anthropic' }, isActive: false }),
    });
    expect(second.status).toBe(200);
    const after = await (await app.request('/settings/ai/config', { headers: h })).json();
    expect(after.data.providers).toHaveLength(2);
    expect(after.data.active.identifier).toBe('openai');
    expect(JSON.stringify(after.data)).not.toContain('sk-rahasia-anthropic');

    // Pindah active ke anthropic lalu nonaktifkan → status AI mati.
    expect((await app.request('/settings/ai/config/anthropic/set-active', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({}),
    })).status).toBe(200);
    expect((await (await app.request('/ai/status', { headers: h })).json()).data.activeProvider).toBe('anthropic');
    expect((await app.request('/settings/ai/config/anthropic', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ enabled: false }),
    })).status).toBe(200);
    expect((await (await app.request('/ai/status', { headers: h })).json()).data.enabled).toBe(false);
  });

  test('TANPA env AI fallback; org lain 404; lifecycle retired/deprecated ditolak', async () => {
    const a = await register('ai-idor-a@contoh.id');
    const b = await register('ai-idor-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org A AI');
    const orgB = await createOrg(b.cookie, 'Org B AI');
    const hA = authHeader(a.cookie, orgA);
    const hB = authHeader(b.cookie, orgB);

    const previous = {
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      AI_API_KEY: process.env.AI_API_KEY,
    };
    process.env.OPENAI_API_KEY = 'sk-env-dummy-should-never-enable';
    process.env.ANTHROPIC_API_KEY = 'sk-env-dummy-should-never-enable';
    process.env.AI_API_KEY = 'sk-env-dummy-should-never-enable';
    try {
      expect((await (await app.request('/ai/status', { headers: hB })).json()).data.enabled).toBe(false);
      expect((await (await app.request('/settings/ai/config', { headers: hB })).json()).data.providers).toEqual([]);
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }

    expect((await app.request('/settings/ai/config/openai', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ credentials: { apiKey: 'sk-a' } }),
    })).status).toBe(200);

    // IDOR org lain pada config milik org A → 404.
    expect((await app.request('/settings/ai/config/openai/set-active', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hB }, body: JSON.stringify({}),
    })).status).toBe(404);
    expect((await app.request('/settings/ai/config/openai', { method: 'DELETE', headers: hB })).status).toBe(404);

    // Unknown provider → 400.
    expect((await app.request('/settings/ai/config/provider-gaib', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ credentials: { apiKey: 'x' } }),
    })).status).toBe(400);

    // Probe dengan katalog lifecycle override (hanya di test) membuktikan guard 410/400.
    const override = new Map<string, AiCatalogEntry>([
      ['openai', { providerId: 'openai', name: 'OpenAI', kind: 'hub', version: 'v1', lifecycle: 'retired' }],
      ['anthropic', { providerId: 'anthropic', name: 'Anthropic', kind: 'direct', version: 'v1', lifecycle: 'deprecated' }],
    ]);
    const probe = new Hono<AppEnv>();
    probe.use('*', async (c, next) => {
      c.set('requestId', 'probe');
      await next();
    });
    const service = new AiSettingsService(db, ENCRYPTION_KEY, override);
    probe.put('/probe/:identifier', authGuard({ db, jwtSecret: JWT_SECRET }), async (c, next) => {
      c.set('orgId', await resolveOrgContext(c, db));
      await next();
    }, requirePermission(db, 'settings', 'update'), async (c) =>
      success(c, { config: await service.upsertConfig(c.get('orgId')!, c.req.param('identifier') ?? '', { credentials: { apiKey: 'x' } }) }),
    );
    probe.onError(handleError);
    expect((await probe.request('/probe/openai', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...hA }, body: JSON.stringify({}),
    })).status).toBe(410);
    expect((await probe.request('/probe/anthropic', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...hA }, body: JSON.stringify({}),
    })).status).toBe(400);
  });

  test('spend log read-only milik org; 401; cookie tanpa CSRF 403; Zod strict 400', async () => {
    const a = await register('ai-spend-a@contoh.id');
    const b = await register('ai-spend-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org Spend A');
    const orgB = await createOrg(b.cookie, 'Org Spend B');
    const hA = authHeader(a.cookie, orgA);
    db.insert(aiSpendLogs)
      .values([
        { id: 'log-a', organizationId: orgA, userId: a.userId, provider: 'openai', model: 'gpt-4.1-mini', scope: 'agent', inputTokens: 100, outputTokens: 40, costUsd: 0.002 },
        { id: 'log-b', organizationId: orgB, userId: b.userId, provider: 'openai', model: 'gpt-4.1-mini', scope: 'agent', inputTokens: 999, outputTokens: 999, costUsd: 9.99 },
      ])
      .run();

    const logs = await (await app.request('/settings/ai/spend', { headers: hA })).json();
    expect(logs.data.spendLogs).toHaveLength(1);
    expect(logs.data.spendLogs[0].costUsd).toBe(0.002);
    expect(JSON.stringify(logs.data)).not.toContain('organizationId');
    expect(JSON.stringify(logs.data)).not.toContain('userId');

    expect((await app.request('/ai/status')).status).toBe(401);
    expect((await app.request('/settings/ai/providers')).status).toBe(401);
    const noCsrf = await app.request('/settings/ai/config/openai', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: a.cookie, 'X-Org-Id': orgA },
      body: JSON.stringify({ credentials: { apiKey: 'x' } }),
    });
    expect(noCsrf.status).toBe(403);
    const strict = await app.request('/settings/ai/config/openai', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ credentials: { apiKey: 'x' }, extraField: 1 }),
    });
    expect(strict.status).toBe(400);
  });
});
