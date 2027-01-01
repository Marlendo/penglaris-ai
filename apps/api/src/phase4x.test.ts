import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import {
  aiOrgProviderConfigs,
  appRoles,
  applyMigrations,
  createLocalDb,
  orgDefaultModels,
  seedRbacCatalog,
  userOrganizations,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { AI_MODEL_CATEGORIES } from './services/ai-model-defaults-service';

const JWT_SECRET = 'pm0001-phase4x-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = 'de'.repeat(32);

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
async function req(method: string, path: string, cookie: string, orgId: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeader(cookie, orgId) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

let owner: Awaited<ReturnType<typeof register>>;
let other: Awaited<ReturnType<typeof register>>;
let viewer: Awaited<ReturnType<typeof register>>;
let orgA: string;
let orgB: string;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY });
  owner = await register('defaults-owner@contoh.id');
  other = await register('defaults-other@contoh.id');
  viewer = await register('defaults-viewer@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Defaults A');
  orgB = await createOrg(other.cookie, 'Org Defaults B');
  const viewerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'viewer'), isNull(appRoles.organizationId)))
    .get()!.id;
  db.insert(userOrganizations)
    .values({ userId: viewer.userId, organizationId: orgA, roleId: viewerRole, disabled: false })
    .run();
});

afterAll(() => local.close());

describe('Phase 4x — AI model defaults scoped org', () => {
  test('baca kosong → simpan → baca kembali sama → upsert → reset', async () => {
    const empty = (await (await req('GET', '/settings/ai/defaults', owner.cookie, orgA)).json()).data;
    expect(empty.categories).toEqual(
      AI_MODEL_CATEGORIES.map((category) => ({ category, source: null })),
    );

    const saved = await req('PUT', '/settings/ai/defaults/high-reasoning', owner.cookie, orgA, {
      providerId: 'openai',
      version: 'v1',
      model: 'gpt-4o',
      settings: { temperature: 0.2 },
    });
    expect(saved.status).toBe(200);
    expect((await saved.json()).data).toEqual({ category: 'high-reasoning', success: true });

    const rows = db.select().from(orgDefaultModels)
      .where(and(eq(orgDefaultModels.organizationId, orgA), eq(orgDefaultModels.domain, 'ai')))
      .all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: orgA, domain: 'ai', category: 'high-reasoning',
      providerId: 'openai', version: 'v1', model: 'gpt-4o',
    });
    expect(rows[0].settings).toEqual({ temperature: 0.2 });

    const read = (await (await req('GET', '/settings/ai/defaults', owner.cookie, orgA)).json()).data.categories;
    expect(read.find((c: any) => c.category === 'high-reasoning')).toEqual({
      category: 'high-reasoning', providerId: 'openai', version: 'v1',
      model: 'gpt-4o', settings: { temperature: 0.2 }, source: 'stored',
    });
    expect(read.filter((c: any) => c.category !== 'high-reasoning')).toEqual([
      { category: 'low-reasoning', source: null },
      { category: 'vision', source: null },
      { category: 'workflow', source: null },
    ]);

    // Upsert pada slot yang sama tidak menduplikasi baris.
    expect((await req('PUT', '/settings/ai/defaults/high-reasoning', owner.cookie, orgA, {
      providerId: 'anthropic', model: 'claude-sonnet-4',
    })).status).toBe(200);
    expect(db.select().from(orgDefaultModels).where(eq(orgDefaultModels.organizationId, orgA)).all()).toHaveLength(1);
    const updated = (await (await req('GET', '/settings/ai/defaults', owner.cookie, orgA)).json()).data.categories;
    expect(updated.find((c: any) => c.category === 'high-reasoning')).toEqual({
      category: 'high-reasoning', providerId: 'anthropic', version: 'v1',
      model: 'claude-sonnet-4', source: 'stored',
    });

    expect((await req('DELETE', '/settings/ai/defaults/high-reasoning', owner.cookie, orgA)).status).toBe(200);
    expect((await req('DELETE', '/settings/ai/defaults/high-reasoning', owner.cookie, orgA)).status).toBe(404);
    expect((await (await req('GET', '/settings/ai/defaults', owner.cookie, orgA)).json()).data.categories)
      .toEqual(AI_MODEL_CATEGORIES.map((category) => ({ category, source: null })));
  });

  test('isolasi org A/B: defaults A tidak terbaca/terhapus oleh B', async () => {
    expect((await req('PUT', '/settings/ai/defaults/vision', owner.cookie, orgA, {
      providerId: 'openai', model: 'gpt-4o',
    })).status).toBe(200);
    const bRead = (await (await req('GET', '/settings/ai/defaults', other.cookie, orgB)).json()).data.categories;
    expect(bRead.every((c: any) => c.source === null)).toBe(true);
    expect(bRead.every((c: any) => c.providerId === undefined)).toBe(true);
    expect((await req('DELETE', '/settings/ai/defaults/vision', other.cookie, orgB)).status).toBe(404);
    expect(db.select().from(orgDefaultModels)
      .where(and(eq(orgDefaultModels.organizationId, orgA), eq(orgDefaultModels.category, 'vision')))
      .all()).toHaveLength(1);
    expect((await req('DELETE', '/settings/ai/defaults/vision', owner.cookie, orgA)).status).toBe(200);
  });

  test('katalog lokal dari config org & invariant AI-off tanpa env fallback', async () => {
    process.env.OPENAI_API_KEY = 'env-rahasia-tidak-boleh-dipakai';
    try {
      const empty = (await (await req('GET', '/settings/ai/defaults/catalog?category=low-reasoning', owner.cookie, orgA)).json()).data;
      expect(empty).toEqual({ category: 'low-reasoning', options: [] });

      // Simpan preferensi saja TIDAK mengaktifkan AI (invariant 4k).
      expect((await req('PUT', '/settings/ai/defaults/workflow', owner.cookie, orgA, {
        providerId: 'openai',
      })).status).toBe(200);
      const status = await app.request('/ai/status', { headers: authHeader(owner.cookie, orgA) });
      expect((await status.json()).data.enabled).toBe(false);

      // Setelah org mengaktifkan provider dengan kredensial v2:, opsi katalog muncul tanpa model/env.
      expect((await req('PUT', '/settings/ai/config/openai', owner.cookie, orgA, {
        credentials: { apiKey: 'sk-rahasia' }, enabled: true, isActive: true,
      })).status).toBe(200);
      const cat = (await (await req('GET', '/settings/ai/defaults/catalog?category=low-reasoning', owner.cookie, orgA)).json()).data;
      expect(cat.options).toEqual([{ providerId: 'openai', version: 'v1', label: 'openai - OpenAI' }]);
      expect(JSON.stringify(cat)).not.toContain('sk-rahasia');
      expect(JSON.stringify(cat)).not.toContain('env-rahasia-tidak-boleh-dipakai');
      expect((await (await req('GET', '/settings/ai/defaults/catalog?category=low-reasoning', other.cookie, orgB)).json()).data.options).toEqual([]);
      expect((await req('DELETE', '/settings/ai/config/openai', owner.cookie, orgA)).status).toBe(200);
      expect((await req('DELETE', '/settings/ai/defaults/workflow', owner.cookie, orgA)).status).toBe(200);
    } finally {
      delete process.env.OPENAI_API_KEY;
    }
  });

  test('guard umum: 401, CSRF 403, RBAC 403, Zod/provider/category asing 400', async () => {
    const path = '/settings/ai/defaults/vision';
    const body = { providerId: 'openai' };
    expect((await app.request(path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })).status).toBe(401);
    expect((await app.request(path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': orgA },
      body: JSON.stringify(body),
    })).status).toBe(403);
    expect((await req('PUT', path, viewer.cookie, orgA, body)).status).toBe(403);
    expect((await req('DELETE', path, viewer.cookie, orgA)).status).toBe(403);
    expect((await req('GET', '/settings/ai/defaults', viewer.cookie, orgA)).status).toBe(200);
    expect((await req('PUT', path, owner.cookie, orgA, { ...body, unknownField: 1 })).status).toBe(400);
    expect((await req('PUT', path, owner.cookie, orgA, { providerId: 'provider-asing' })).status).toBe(400);
    expect((await req('PUT', path, owner.cookie, orgA, { providerId: 'openai', version: 'v9' })).status).toBe(400);
    expect((await req('PUT', '/settings/ai/defaults/tidak-ada', owner.cookie, orgA, body)).status).toBe(400);
    expect((await req('DELETE', '/settings/ai/defaults/tidak-ada', owner.cookie, orgA)).status).toBe(400);
    expect((await req('GET', '/settings/ai/defaults/catalog?category=tidak-ada', owner.cookie, orgA)).status).toBe(400);
    // Tidak ada auto-pick / catalog model via outbound: endpoint export/listModels tidak dipasang.
    expect((await req('GET', '/settings/ai/defaults/models', owner.cookie, orgA)).status).toBe(404);
  });
});
