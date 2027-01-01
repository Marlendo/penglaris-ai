import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  featuredProviders,
  integrations,
  orgProviderConfigurations,
  posts,
  seedRbacCatalog,
  subscriptions,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import type { AppEnv } from './lib/context';
import { randomToken } from './lib/crypto';
import { getEnvClientInfo } from './lib/channel-env-map';
import { decryptSecret, encryptSecret } from './lib/encryption';
import { ChannelCredentialsService } from './services/channel-credentials-service';

const JWT_SECRET = 'pm0001-phase4c-test-jwt-secret-at-least-32-chars-long';
const TEST_ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const OTHER_ENCRYPTION_KEY = 'fedcba9876543210'.repeat(4);
const CLIENT_SECRET_PLAIN = 'rahasia-klien-fase-4c';
const TOKEN_PLAIN = 'token-akses-rahasia-fase-4c';
const REFRESH_PLAIN = 'token-refresh-rahasia-fase-4c';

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
  return { res, cookie: cookiesFrom(res) };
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

function provisionSubscription(orgId: string): void {
  db.insert(subscriptions)
    .values({ id: randomToken(16), organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 5 })
    .run();
}

function authHeader(cookie: string, orgId?: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessFromCookie(cookie)}`,
    ...(orgId ? { 'X-Org-Id': orgId } : {}),
  };
}

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  db.insert(featuredProviders)
    .values({ id: randomToken(12), domain: 'social', providerId: 'x', sortOrder: 10 })
    .run();
  app = createApp({ db, jwtSecret: JWT_SECRET, encryptionKey: TEST_ENCRYPTION_KEY });
});

afterAll(() => local.close());

describe('Phase 4c — integrations, kredensial terenkripsi, resolusi, katalog', () => {
  test('CREATE integration + config → POST /posts 201; ciphertext v2 dan secret tidak bocor', async () => {
    const a = await register('ch-a@contoh.id');
    const org = await createOrg(a.cookie, 'Org Channel A');
    provisionSubscription(org);
    const h = authHeader(a.cookie, org);

    const configRes = await app.request('/channels/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({
        identifier: 'x',
        name: 'App X Utama',
        clientId: 'x-client-id-contoh',
        clientSecret: CLIENT_SECRET_PLAIN,
        additionalConfig: { webhook: 'https://contoh.id/hook' },
        enabled: true,
      }),
    });
    expect(configRes.status).toBe(201);
    const config = (await configRes.json()).data.config;
    expect(config.hasClientSecret).toBe(true);
    expect(config.hasClientId).toBe(true);
    expect(JSON.stringify(config)).not.toContain(CLIENT_SECRET_PLAIN);
    expect(JSON.stringify(config)).not.toContain('x-client-id-contoh');

    const storedConfig = db
      .select()
      .from(orgProviderConfigurations)
      .where(eq(orgProviderConfigurations.id, config.id))
      .get()!;
    expect(storedConfig.clientSecret).toMatch(/^v2:/);
    expect(storedConfig.clientSecret).not.toBe(CLIENT_SECRET_PLAIN);
    expect(await decryptSecret(storedConfig.clientSecret!, TEST_ENCRYPTION_KEY)).toBe(CLIENT_SECRET_PLAIN);

    const intRes = await app.request('/integrations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({
        internalId: 'ext-x-1',
        name: 'Akun X Utama',
        providerIdentifier: 'x',
        type: 'social',
        token: TOKEN_PLAIN,
        refreshToken: REFRESH_PLAIN,
        providerConfigId: config.id,
      }),
    });
    expect(intRes.status).toBe(201);
    const integration = (await intRes.json()).data.integration;
    expect(integration.hasToken).toBe(true);
    expect(integration.hasRefreshToken).toBe(true);
    expect(JSON.stringify(integration)).not.toContain(TOKEN_PLAIN);
    expect(JSON.stringify(integration)).not.toContain(REFRESH_PLAIN);

    const storedInt = db.select().from(integrations).where(eq(integrations.id, integration.id)).get()!;
    expect(storedInt.token).toMatch(/^v2:/);
    expect(storedInt.token).not.toBe(TOKEN_PLAIN);
    expect(storedInt.refreshToken).toMatch(/^v2:/);
    expect(await decryptSecret(storedInt.token, TEST_ENCRYPTION_KEY)).toBe(TOKEN_PLAIN);

    // Unblock FE: post baru bisa memakai integrationId ini.
    const postRes = await app.request('/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({
        content: 'Postingan lewat channel 4c',
        publishDate: '2027-11-01T10:00:00.000Z',
        integrationId: integration.id,
      }),
    });
    expect(postRes.status).toBe(201);
    expect((await postRes.json()).data.post.integrationId).toBe(integration.id);

    // GET list & detail tidak pernah mengembalikan secret mentah.
    for (const path of [
      '/integrations',
      `/integrations/${integration.id}`,
      '/channels/config',
      `/channels/config/${config.id}`,
    ]) {
      const res = await app.request(path, { headers: h });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain(TOKEN_PLAIN);
      expect(text).not.toContain(REFRESH_PLAIN);
      expect(text).not.toContain(CLIENT_SECRET_PLAIN);
    }

    const patched = await app.request(`/channels/config/${config.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ clientSecret: 'rahasia-baru-4c' }),
    });
    expect(patched.status).toBe(200);
    expect((await patched.json()).data.config.hasClientSecret).toBe(true);
    const afterPatch = db
      .select()
      .from(orgProviderConfigurations)
      .where(eq(orgProviderConfigurations.id, config.id))
      .get()!;
    expect(afterPatch.clientSecret).toMatch(/^v2:/);
    expect(await decryptSecret(afterPatch.clientSecret!, TEST_ENCRYPTION_KEY)).toBe('rahasia-baru-4c');
  });

  test('resolveChannelCredentials: org menang, env channels-only tanpa persist, AI tanpa fallback', async () => {
    const a = await register('resolve@contoh.id');
    const org = await createOrg(a.cookie, 'Org Resolver');
    provisionSubscription(org);
    const h = authHeader(a.cookie, org);
    const credentials = new ChannelCredentialsService(db, TEST_ENCRYPTION_KEY);

    const cfgRes = await app.request('/channels/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({
        identifier: 'x',
        name: 'Config Menang',
        clientId: 'org-client-id',
        clientSecret: CLIENT_SECRET_PLAIN,
        enabled: true,
        version: 'v2',
      }),
    });
    const cfg = (await cfgRes.json()).data.config;

    const intRes = await app.request('/integrations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({
        internalId: 'ext-resolve-org',
        name: 'X Terikat Config',
        providerIdentifier: 'x',
        token: TOKEN_PLAIN,
        providerConfigId: cfg.id,
      }),
    });
    expect(intRes.status).toBe(201);
    const bound = (await intRes.json()).data.integration;

    const prevEnv = {
      X_API_KEY: process.env.X_API_KEY,
      X_API_SECRET: process.env.X_API_SECRET,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    };
    try {
      process.env.X_API_KEY = 'env-client-id';
      process.env.X_API_SECRET = 'env-client-secret';
      process.env.OPENAI_API_KEY = 'env-ai-key-should-never-be-used';

      const orgResolved = await credentials.resolveChannelCredentials(org, bound.id);
      expect(orgResolved?.source).toBe('org');
      expect(orgResolved?.clientId).toBe('org-client-id');
      expect(orgResolved?.clientSecret).toBe(CLIENT_SECRET_PLAIN);
      expect(orgResolved?.version).toBe('v2');

      const envIntRes = await app.request('/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...h },
        body: JSON.stringify({
          internalId: 'ext-resolve-env',
          name: 'X Tanpa Config',
          providerIdentifier: 'x',
          token: TOKEN_PLAIN,
        }),
      });
      expect(envIntRes.status).toBe(201);
      const envInt = (await envIntRes.json()).data.integration;

      const envResolved = await credentials.resolveChannelCredentials(org, envInt.id);
      expect(envResolved?.source).toBe('env');
      expect(envResolved?.clientId).toBe('env-client-id');
      expect(envResolved?.clientSecret).toBe('env-client-secret');

      const configsAfter = db
        .select()
        .from(orgProviderConfigurations)
        .where(and(eq(orgProviderConfigurations.organizationId, org)))
        .all();
      expect(configsAfter).toHaveLength(1);

      // Invariant: AI / shortlink TIDAK mendapat fallback env.
      expect(getEnvClientInfo('openai')).toBeNull();
      expect(getEnvClientInfo('bitly')).toBeNull();
      const aiInt = db
        .insert(integrations)
        .values({
          id: randomToken(16),
          internalId: 'ext-ai-test',
          organizationId: org,
          name: 'AI Non-Social',
          providerIdentifier: 'openai',
          type: 'ai',
          token: 'encrypted',
        })
        .returning({ id: integrations.id })
        .get()!;
      expect(await credentials.resolveChannelCredentials(org, aiInt.id)).toBeNull();
    } finally {
      for (const [key, value] of Object.entries(prevEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  test('IDOR lintas org → 404 pada integration & config', async () => {
    const a = await register('idor-a@contoh.id');
    const b = await register('idor-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org IDOR A');
    const orgB = await createOrg(b.cookie, 'Org IDOR B');
    provisionSubscription(orgA);
    provisionSubscription(orgB);
    const hA = authHeader(a.cookie, orgA);
    const hB = authHeader(b.cookie, orgB);

    const cfg = (await (
      await app.request('/channels/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hA },
        body: JSON.stringify({ identifier: 'x', name: 'Config A', clientSecret: CLIENT_SECRET_PLAIN, enabled: true }),
      })
    ).json()).data.config;

    const integration = (await (
      await app.request('/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hA },
        body: JSON.stringify({
          internalId: 'ext-idor-a',
          name: 'Channel A',
          providerIdentifier: 'x',
          token: TOKEN_PLAIN,
          providerConfigId: cfg.id,
        }),
      })
    ).json()).data.integration;

    const listBInt = await (await app.request('/integrations', { headers: hB })).json();
    expect(listBInt.data.integrations).toEqual([]);
    const listBCfg = await (await app.request('/channels/config', { headers: hB })).json();
    expect(listBCfg.data.configs).toEqual([]);

    for (const [method, path] of [
      ['GET', `/integrations/${integration.id}`],
      ['PATCH', `/integrations/${integration.id}`],
      ['DELETE', `/integrations/${integration.id}`],
      ['GET', `/channels/config/${cfg.id}`],
      ['PATCH', `/channels/config/${cfg.id}`],
      ['DELETE', `/channels/config/${cfg.id}`],
    ] as const) {
      const res = await app.request(path, {
        method,
        headers: { 'Content-Type': 'application/json', ...hB },
        ...(method === 'PATCH' ? { body: JSON.stringify({ name: 'Disusupi' }) } : {}),
      });
      expect(res.status).toBe(404);
      expect((await res.json()).code).toBe('NOT_FOUND');
    }

    const foreignConfig = await app.request('/integrations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hB },
      body: JSON.stringify({
        internalId: 'ext-idor-b',
        name: 'Channel B',
        providerIdentifier: 'x',
        token: TOKEN_PLAIN,
        providerConfigId: cfg.id,
      }),
    });
    expect(foreignConfig.status).toBe(404);
    expect(db.select().from(integrations).where(eq(integrations.id, integration.id)).get()?.name).toBe('Channel A');
  });

  test('tanpa token 401; mutasi cookie tanpa CSRF 403; Zod strict menolak field asing', async () => {
    const a = await register('guard@contoh.id');
    const org = await createOrg(a.cookie, 'Org Guard');
    provisionSubscription(org);

    expect((await app.request('/integrations', { headers: { 'X-Org-Id': org } })).status).toBe(401);
    expect((await app.request('/channels/config', { headers: { 'X-Org-Id': org } })).status).toBe(401);
    expect((await app.request('/providers/catalog', { headers: { 'X-Org-Id': org } })).status).toBe(401);

    const body = JSON.stringify({ identifier: 'x', name: 'Config Guard', enabled: true });
    const noCsrf = await app.request('/channels/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: a.cookie, 'X-Org-Id': org },
      body,
    });
    expect(noCsrf.status).toBe(403);

    const unknownField = await app.request('/channels/config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: a.cookie,
        'x-csrf-token': csrfFromCookie(a.cookie),
        'X-Org-Id': org,
      },
      body: JSON.stringify({ identifier: 'x', name: 'Config Guard', field_asing: 1 }),
    });
    expect(unknownField.status).toBe(400);

    const withCsrf = await app.request('/channels/config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: a.cookie,
        'x-csrf-token': csrfFromCookie(a.cookie),
        'X-Org-Id': org,
      },
      body,
    });
    expect(withCsrf.status).toBe(201);
  });

  test('katalog provider read-only mencerminkan lifecycle & menolak domain asing', async () => {
    const a = await register('catalog@contoh.id');
    const org = await createOrg(a.cookie, 'Org Katalog');
    const h = authHeader(a.cookie, org);

    const social = await app.request('/providers/catalog?domain=social', { headers: h });
    expect(social.status).toBe(200);
    const list = (await social.json()).data.providers as any[];
    expect(list.some((p) => p.providerId === 'x' && p.domain === 'social' && p.status === 'active' && p.featured)).toBe(true);
    expect(list.some((p) => p.providerId === 'linkedin' && p.status === 'active')).toBe(true);

    const unknown = await app.request('/providers/catalog?domain=tidak-ada', { headers: h });
    expect(unknown.status).toBe(400);
    expect((await unknown.json()).code).toBe('VALIDATION_ERROR');
  });

  test('enkripsi fail-closed: kunci invalid / beda kunci gagal, tanpa fallback', async () => {
    const cipher = await encryptSecret(TOKEN_PLAIN, TEST_ENCRYPTION_KEY);
    expect(cipher).toMatch(/^v2:/);
    expect(cipher).not.toContain(TOKEN_PLAIN);
    await expect(decryptSecret(cipher, OTHER_ENCRYPTION_KEY)).rejects.toThrow();
    await expect(encryptSecret(TOKEN_PLAIN, 'too-short')).rejects.toThrow();
    const prev = process.env.ENCRYPTION_KEY;
    try {
      delete process.env.ENCRYPTION_KEY;
      await expect(encryptSecret(TOKEN_PLAIN)).rejects.toThrow();
    } finally {
      if (prev !== undefined) process.env.ENCRYPTION_KEY = prev;
    }
  });
});
