import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import {
  appRoles,
  applyMigrations,
  createLocalDb,
  files,
  seedRbacCatalog,
  signatures,
  userOrganizations,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';

const JWT_SECRET = 'pm0001-phase4z-test-jwt-secret-at-least-32-chars-long';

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
  app = createApp({ db, jwtSecret: JWT_SECRET });
  owner = await register('sig-owner@contoh.id');
  other = await register('sig-other@contoh.id');
  viewer = await register('sig-viewer@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Signature A');
  orgB = await createOrg(other.cookie, 'Org Signature B');
  const viewerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'viewer'), isNull(appRoles.organizationId)))
    .get()!.id;
  db.insert(userOrganizations)
    .values({ userId: viewer.userId, organizationId: orgA, roleId: viewerRole, disabled: false })
    .run();
});

afterAll(() => local.close());

describe('Phase 4z — content signatures scoped org', () => {
  test('buat → list/get(default/auto) → patch → track-usage → soft-delete; teks apa adanya', async () => {
    expect((await (await req('GET', '/signatures', owner.cookie, orgA)).json()).data).toEqual([]);
    expect((await (await req('GET', '/signatures/default', owner.cookie, orgA)).json()).data).toEqual({});
    expect((await (await req('GET', '/signatures/auto', owner.cookie, orgA)).json()).data).toEqual([]);

    db.insert(files)
      .values({ id: 'sig-file-a', organizationId: orgA, name: 'logo.png', path: 'org-a/logo.png' })
      .run();
    db.insert(files)
      .values({ id: 'sig-file-b', organizationId: orgB, name: 'logo-b.png', path: 'org-b/logo-b.png' })
      .run();

    // Teks dengan karakter HTML sengaja tidak di-sanitasi: disimpan & dikembalikan persis.
    const content = '<b>Salam hangat</b> & terima kasih — @tim';
    const created = await req('POST', '/signatures', owner.cookie, orgA, {
      name: 'Tanda Tangan Utama',
      content,
      autoAdd: true,
      channels: ['chan-1', 'chan-2'],
      pictureId: 'sig-file-a',
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()).data;

    const row = db.select().from(signatures).where(eq(signatures.id, id)).get()!;
    expect(row.organizationId).toBe(orgA);
    expect(row.content).toBe(content);
    expect(row.usageCount).toBe(0);
    expect(row.deletedAt).toBeNull();

    const list = (await (await req('GET', '/signatures', owner.cookie, orgA)).json()).data;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id, name: 'Tanda Tangan Utama', content, autoAdd: true,
      channels: ['chan-1', 'chan-2'], usageCount: 0,
      picture: { id: 'sig-file-a', path: 'org-a/logo.png' },
    });
    expect(list[0]).not.toHaveProperty('organizationId');
    expect(list[0]).not.toHaveProperty('userId');
    expect((await (await req('GET', '/signatures/default', owner.cookie, orgA)).json()).data.id).toBe(id);
    expect((await (await req('GET', '/signatures/auto', owner.cookie, orgA)).json()).data).toHaveLength(1);

    const patched = await req('PUT', `/signatures/${id}`, owner.cookie, orgA, {
      name: 'Versi 2', content: 'Salam dari tim', autoAdd: false, channels: [], pictureId: null,
    });
    expect(patched.status).toBe(200);
    const afterPatch = (await (await req('GET', '/signatures', owner.cookie, orgA)).json()).data[0];
    expect(afterPatch).toMatchObject({
      name: 'Versi 2', content: 'Salam dari tim', autoAdd: false, channels: [], picture: null,
    });
    expect((await (await req('GET', '/signatures/default', owner.cookie, orgA)).json()).data).toEqual({});
    expect((await (await req('GET', '/signatures/auto', owner.cookie, orgA)).json()).data).toEqual([]);

    // Referensi file dari org lain ditolak 400.
    expect((await req('PUT', `/signatures/${id}`, owner.cookie, orgA, {
      content: 'x', autoAdd: false, pictureId: 'sig-file-b',
    })).status).toBe(400);

    expect((await req('POST', `/signatures/${id}/track-usage`, owner.cookie, orgA)).status).toBe(200);
    expect((await req('POST', `/signatures/${id}/track-usage`, owner.cookie, orgA)).status).toBe(200);
    expect((await (await req('GET', '/signatures', owner.cookie, orgA)).json()).data[0].usageCount).toBe(2);

    const deleted = await req('DELETE', `/signatures/${id}`, owner.cookie, orgA);
    expect(deleted.status).toBe(200);
    const deletedData = (await deleted.json()).data;
    expect(deletedData).toMatchObject({ id, content: 'Salam dari tim' });
    expect(deletedData).not.toHaveProperty('organizationId');
    expect(db.select({ deletedAt: signatures.deletedAt }).from(signatures).where(eq(signatures.id, id)).get()!.deletedAt).not.toBeNull();
    expect((await (await req('GET', '/signatures', owner.cookie, orgA)).json()).data).toEqual([]);
    expect((await req('DELETE', `/signatures/${id}`, owner.cookie, orgA)).status).toBe(404);
    expect((await req('POST', `/signatures/${id}/track-usage`, owner.cookie, orgA)).status).toBe(404);
  });

  test('isolasi org: milik org A tidak terbaca/terubah/terhapus oleh org B', async () => {
    const created = await req('POST', '/signatures', owner.cookie, orgA, {
      content: 'Rahasia Org A', autoAdd: true,
    });
    const { id } = (await created.json()).data;
    expect((await (await req('GET', '/signatures', other.cookie, orgB)).json()).data).toEqual([]);
    expect((await (await req('GET', '/signatures/default', other.cookie, orgB)).json()).data).toEqual({});
    expect((await (await req('GET', '/signatures/auto', other.cookie, orgB)).json()).data).toEqual([]);
    expect((await req('PUT', `/signatures/${id}`, other.cookie, orgB, {
      content: 'Diambil alih', autoAdd: false,
    })).status).toBe(404);
    expect((await req('DELETE', `/signatures/${id}`, other.cookie, orgB)).status).toBe(404);
    expect((await req('POST', `/signatures/${id}/track-usage`, other.cookie, orgB)).status).toBe(404);
    expect((await req('POST', '/signatures', other.cookie, orgB, {
      content: 'x', autoAdd: false, pictureId: 'sig-file-a',
    })).status).toBe(400);
    expect((await req('DELETE', `/signatures/${id}`, owner.cookie, orgA)).status).toBe(200);
    expect(db.select().from(signatures)
      .where(and(eq(signatures.organizationId, orgA), isNull(signatures.deletedAt)))
      .all()).toEqual([]);
  });

  test('guard umum: 401, CSRF 403, Zod strict 400, tanpa RBAC/billing sesuai controller lama', async () => {
    const body = { content: 'Halo', autoAdd: false };
    expect((await app.request('/signatures', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })).status).toBe(401);
    expect((await app.request('/signatures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': orgA },
      body: JSON.stringify(body),
    })).status).toBe(403);
    expect((await req('POST', '/signatures', owner.cookie, orgA, { ...body, unknownField: 1 })).status).toBe(400);
    expect((await req('POST', '/signatures', owner.cookie, orgA, { autoAdd: false })).status).toBe(400);
    expect((await req('POST', '/signatures', owner.cookie, orgA, { content: 'Halo' })).status).toBe(400);
    // Controller lama tidak memasang @RequirePermission / @CheckPolicies:
    // viewer & org tanpa subscription tetap bisa mengakses ( FE SettingsGate bersifat klien ).
    expect((await req('GET', '/signatures', viewer.cookie, orgA)).status).toBe(200);
    expect((await req('POST', '/signatures', viewer.cookie, orgA, body)).status).toBe(201);
    expect((await req('GET', '/signatures', owner.cookie, orgA)).status).toBe(200);
  });
});
