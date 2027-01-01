import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import {
  aiOrgProviderConfigs,
  appRoles,
  applyMigrations,
  createLocalDb,
  fileFolders,
  mediaProviderConfigs,
  seedRbacCatalog,
  storageProviderConfigs,
  userOrganizations,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { decryptSecret, encryptSecret } from './lib/encryption';

const JWT_SECRET = 'pm0001-phase4aa-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = 'ef'.repeat(32);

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
  owner = await register('mp-owner@contoh.id');
  other = await register('mp-other@contoh.id');
  viewer = await register('mp-viewer@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Media Provider A');
  orgB = await createOrg(other.cookie, 'Org Media Provider B');
  const viewerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'viewer'), isNull(appRoles.organizationId)))
    .get()!.id;
  db.insert(userOrganizations)
    .values({ userId: viewer.userId, organizationId: orgA, roleId: viewerRole, disabled: false })
    .run();
});

afterAll(() => local.close());

describe('Phase 4aa — media provider configurations scoped org', () => {
  test('create → GET metadata tanpa secret (DB v2:) → rotasi kredensial → setStorage → set-active → delete', async () => {
    expect((await (await req('GET', '/settings/media/config', owner.cookie, orgA)).json()).data.providers).toEqual([]);
    expect((await (await req('GET', '/settings/media/providers', owner.cookie, orgA)).json()).data.providers).toEqual([]);

    const created = await req('PUT', '/settings/media/config/replicate', owner.cookie, orgA, {
      credentials: { apiKey: 'sk-rahasia-media' }, enabled: true,
    });
    expect(created.status).toBe(200);
    expect((await created.json()).data).toEqual({ identifier: 'replicate', success: true });

    const row = db.select().from(mediaProviderConfigs)
      .where(and(
        eq(mediaProviderConfigs.organizationId, orgA),
        eq(mediaProviderConfigs.identifier, 'replicate'),
      ))
      .get()!;
    expect(row.credentials).toMatch(/^v2:/);
    expect(row.version).toBe('v1');
    expect(row.enabled).toBe(true);
    expect(JSON.parse(await decryptSecret(row.credentials!, ENCRYPTION_KEY))).toEqual({ apiKey: 'sk-rahasia-media' });

    const cfg = (await (await req('GET', '/settings/media/config', owner.cookie, orgA)).json()).data.providers;
    expect(cfg).toHaveLength(1);
    expect(cfg[0]).toMatchObject({
      identifier: 'replicate', version: 'v1', enabled: true, isActive: false,
      hasCredentials: true, isConfigured: true, hasExplicitRow: true, inheritedCredentials: false,
    });
    expect(cfg[0]).not.toHaveProperty('credentials');
    expect(cfg[0]).not.toHaveProperty('organizationId');
    expect(JSON.stringify(cfg)).not.toContain('sk-rahasia-media');
    const cat = (await (await req('GET', '/settings/media/providers', owner.cookie, orgA)).json()).data.providers;
    expect(cat.map((p: any) => p.identifier)).toEqual(['replicate']);
    expect(JSON.stringify(cat)).not.toContain('sk-rahasia-media');

    // Toggle enabled tanpa credentials mempertahankan ciphertext.
    expect((await req('PUT', '/settings/media/config/replicate', owner.cookie, orgA, { enabled: false })).status).toBe(200);
    expect(db.select().from(mediaProviderConfigs).where(eq(mediaProviderConfigs.id, row.id)).get()!.credentials).toBe(row.credentials);
    // Rotasi kredensial mengganti ciphertext.
    expect((await req('PUT', '/settings/media/config/replicate', owner.cookie, orgA, {
      credentials: { apiKey: 'sk-rotasi-media' },
    })).status).toBe(200);
    const rotated = db.select().from(mediaProviderConfigs).where(eq(mediaProviderConfigs.id, row.id)).get()!;
    expect(rotated.credentials).toMatch(/^v2:/);
    expect(rotated.credentials).not.toBe(row.credentials);
    expect(JSON.parse(await decryptSecret(rotated.credentials!, ENCRYPTION_KEY))).toEqual({ apiKey: 'sk-rotasi-media' });

    // Storage binding org-scoped.
    db.insert(storageProviderConfigs)
      .values({ id: 'stor-a', organizationId: orgA, type: 'LOCAL', name: 'Lokal A', mounted: true })
      .run();
    db.insert(storageProviderConfigs)
      .values({ id: 'stor-b', organizationId: orgB, type: 'LOCAL', name: 'Lokal B', mounted: true })
      .run();
    db.insert(fileFolders)
      .values({ id: 'folder-a', organizationId: orgA, name: 'Root A', storageProviderId: 'stor-a' })
      .run();
    expect((await req('PUT', '/settings/media/config/replicate/storage', owner.cookie, orgA, {
      storageProviderId: 'stor-b',
    })).status).toBe(400);
    expect((await req('PUT', '/settings/media/config/replicate/storage', owner.cookie, orgA, {
      storageProviderId: 'stor-a', storageRootFolderId: 'folder-a',
    })).status).toBe(200);
    expect(db.select().from(mediaProviderConfigs).where(eq(mediaProviderConfigs.id, row.id)).get())
      .toMatchObject({ storageProviderId: 'stor-a', storageRootFolderId: 'folder-a' });

    // Primary: toggle isActive + enabled, mengosongkan primary lain.
    expect((await req('POST', '/settings/media/config/replicate/set-active', owner.cookie, orgA, {})).status).toBe(200);
    expect(db.select().from(mediaProviderConfigs).where(eq(mediaProviderConfigs.id, row.id)).get())
      .toMatchObject({ isActive: true, enabled: true });

    // Isolasi org B: upsert membuat baris milik B sendiri (tidak menyentuh baris A),
    // sedangkan DELETE / set-active / storage pada identifier yang belum ada di B = 404.
    expect((await (await req('GET', '/settings/media/config', other.cookie, orgB)).json()).data.providers).toEqual([]);
    expect((await req('DELETE', '/settings/media/config/replicate', other.cookie, orgB)).status).toBe(404);
    expect((await req('POST', '/settings/media/config/replicate/set-active', other.cookie, orgB, {})).status).toBe(400);
    expect((await req('PUT', '/settings/media/config/replicate/storage', other.cookie, orgB, { storageProviderId: 'stor-a' })).status).toBe(400);
    expect((await req('PUT', '/settings/media/config/replicate', other.cookie, orgB, { enabled: false })).status).toBe(200);
    expect((await (await req('GET', '/settings/media/config', other.cookie, orgB)).json()).data.providers)
      .toMatchObject([{ identifier: 'replicate', enabled: false, hasCredentials: false, isActive: false }]);
    expect(db.select().from(mediaProviderConfigs).where(eq(mediaProviderConfigs.id, row.id)).get())
      .toMatchObject({ isActive: true, enabled: true });
    expect((await req('DELETE', '/settings/media/config/replicate', other.cookie, orgB)).status).toBe(200);

    expect((await req('DELETE', '/settings/media/config/replicate', owner.cookie, orgA)).status).toBe(200);
    expect((await req('DELETE', '/settings/media/config/replicate', owner.cookie, orgA)).status).toBe(404);
    expect((await req('POST', '/settings/media/config/replicate/test', owner.cookie, orgA, {})).status).toBe(404);
  });

  test('pewarisan kredensial AI universal murni lokal (tanpa outbound) dan explicit row menang', async () => {
    const creds = await encryptSecret(JSON.stringify({ apiKey: 'sk-ai-qwen' }), ENCRYPTION_KEY);
    db.insert(aiOrgProviderConfigs)
      .values({
        organizationId: orgA, identifier: 'qwen', version: 'v1',
        enabled: true, isActive: true, credentials: creds,
      })
      .run();
    const inherited = (await (await req('GET', '/settings/media/config', owner.cookie, orgA)).json()).data.providers
      .find((p: any) => p.identifier === 'qwen');
    expect(inherited).toMatchObject({
      hasExplicitRow: false, inheritedCredentials: true, isConfigured: true,
      enabled: true, isActive: false, hasCredentials: false,
    });
    expect(JSON.stringify(inherited)).not.toContain('sk-ai-qwen');

    // Universal-inherited provider bisa di-promote tanpa baris media eksplisit.
    expect((await req('POST', '/settings/media/config/qwen/set-active', owner.cookie, orgA, {})).status).toBe(200);
    expect(db.select().from(mediaProviderConfigs)
      .where(and(eq(mediaProviderConfigs.organizationId, orgA), eq(mediaProviderConfigs.identifier, 'qwen')))
      .get()).toMatchObject({ isActive: true, enabled: true });

    // Explicit disabled row mengalahkan pewarisan (service :297-300).
    db.update(mediaProviderConfigs)
      .set({ enabled: false, isActive: false })
      .where(and(eq(mediaProviderConfigs.organizationId, orgA), eq(mediaProviderConfigs.identifier, 'qwen')))
      .run();
    const afterDisable = (await (await req('GET', '/settings/media/config', owner.cookie, orgA)).json()).data.providers
      .find((p: any) => p.identifier === 'qwen');
    expect(afterDisable).toMatchObject({ enabled: false, hasExplicitRow: true, inheritedCredentials: true });

    // Provider non-universal tidak mewarisi config AI.
    expect((await req('POST', '/settings/media/config/anthropic/set-active', owner.cookie, orgA, {})).status).toBe(400);
    db.delete(mediaProviderConfigs)
      .where(and(eq(mediaProviderConfigs.organizationId, orgA), eq(mediaProviderConfigs.identifier, 'qwen')))
      .run();
    db.delete(aiOrgProviderConfigs)
      .where(and(eq(aiOrgProviderConfigs.organizationId, orgA), eq(aiOrgProviderConfigs.identifier, 'qwen')))
      .run();
  });

  test('guard umum: 401, CSRF 403, RBAC media-config:manage 403, Zod/SSRF 400, tanpa billing', async () => {
    const path = '/settings/media/config/fal';
    const body = { credentials: { apiKey: 'k' } };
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
    expect((await req('GET', '/settings/media/config', viewer.cookie, orgA)).status).toBe(403);
    expect((await req('PUT', path, owner.cookie, orgA, { ...body, unknownField: 1 })).status).toBe(400);
    expect((await req('PUT', path, owner.cookie, orgA, {
      credentials: { baseURL: 'http://127.0.0.1:8080/v1' },
    })).status).toBe(400);
    expect((await req('PUT', path, owner.cookie, orgA, {
      credentials: { baseURL: 'http://api.example.com/v1' },
    })).status).toBe(400);
    expect((await req('DELETE', `${path}?version=v2x`, owner.cookie, orgA)).status).toBe(400);
    // Controller lama tanpa @CheckPolicies → tanpa billing gate.
    expect((await req('GET', '/settings/media/config', owner.cookie, orgA)).status).toBe(200);
  });
});
