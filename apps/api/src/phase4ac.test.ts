import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import {
  appRolePermissions,
  appRoles,
  applyMigrations,
  createLocalDb,
  orgPortabilityJobs,
  permissions,
  seedRbacCatalog,
  userOrganizations,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';

const JWT_SECRET = 'pm0001-phase4ac-test-jwt-secret-at-least-32-chars-long';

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

let ownerA: Awaited<ReturnType<typeof register>>;
let ownerB: Awaited<ReturnType<typeof register>>;
let viewerA: Awaited<ReturnType<typeof register>>;
let managerA: Awaited<ReturnType<typeof register>>;
let orgA: string;
let orgB: string;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
  ownerA = await register('data-owner-a@contoh.id');
  ownerB = await register('data-owner-b@contoh.id');
  viewerA = await register('data-viewer-a@contoh.id');
  managerA = await register('data-manager-a@contoh.id');
  orgA = await createOrg(ownerA.cookie, 'Org Data A');
  orgB = await createOrg(ownerB.cookie, 'Org Data B');

  // Role kustom dengan organization:manage namun BUKAN owner → menguji _assertOwner.
  const customRole = db.insert(appRoles)
    .values({ organizationId: orgA, key: 'custom-manager', name: 'Custom Manager', isSystem: false })
    .returning().get();
  const managePerm = db.select({ id: permissions.id }).from(permissions)
    .where(and(eq(permissions.resource, 'organization'), eq(permissions.action, 'manage')))
    .get()!;
  db.insert(appRolePermissions).values({ roleId: customRole.id, permissionId: managePerm.id }).run();
  const viewerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'viewer'), isNull(appRoles.organizationId)))
    .get()!.id;
  db.insert(userOrganizations)
    .values([
      { userId: viewerA.userId, organizationId: orgA, roleId: viewerRole, disabled: false },
      { userId: managerA.userId, organizationId: orgA, roleId: customRole.id, disabled: false },
    ])
    .run();

  db.insert(orgPortabilityJobs)
    .values([
      {
        id: 'job-a-old', organizationId: orgA, ownerId: ownerA.userId, kind: 'export',
        status: 'completed', archiveSha256: 'sha-a-old', expiresAt: new Date(Date.now() + 3600_000),
        spoolPath: '/tmp/rahasia-a-old.zip', archiveKeyCiphertext: 'v2:kunci-rahasia',
        progress: { keyWrap: 'rahasia-key-wrap', counts: { posts: 3 } },
        createdAt: new Date(1000), updatedAt: new Date(2000),
      },
      {
        id: 'job-a-new', organizationId: orgA, ownerId: ownerA.userId, kind: 'export',
        status: 'pending', expiresAt: new Date(Date.now() + 3600_000),
        progress: { keyWrap: 'rahasia-key-wrap-baru' },
        createdAt: new Date(3000), updatedAt: new Date(3000),
      },
      {
        id: 'job-a-foreign-owner', organizationId: orgA, ownerId: ownerB.userId, kind: 'export',
        status: 'completed', archiveSha256: 'sha-asing', expiresAt: new Date(Date.now() + 3600_000),
        spoolPath: '/tmp/rahasia-asing.zip', progress: { keyWrap: 'rahasia-key-wrap-asing' },
      },
      {
        id: 'job-b', organizationId: orgB, ownerId: ownerB.userId, kind: 'export',
        status: 'failed', error: 'export failed', expiresAt: new Date(Date.now() + 3600_000),
        progress: { keyWrap: 'rahasia-key-wrap-b' },
      },
    ])
    .run();
});

afterAll(() => local.close());

describe('Phase 4ac — settings data (org export jobs, read-only)', () => {
  test('list/get hanya milik (org, owner) dengan whitelist tanpa secret/path/keyWrap', async () => {
    const list = (await (await req('GET', '/org-portability/jobs', ownerA.cookie, orgA)).json()).data;
    expect(list.map((j: any) => j.id)).toEqual(['job-a-new', 'job-a-old']);
    expect(list[0]).toEqual({
      id: 'job-a-new', kind: 'export', status: 'pending', archiveSha256: null,
      error: null, expiresAt: expect.any(String), createdAt: expect.any(String), updatedAt: expect.any(String),
    });
    expect(list[1]).toMatchObject({ id: 'job-a-old', status: 'completed', archiveSha256: 'sha-a-old' });
    const serialized = JSON.stringify(list);
    for (const secret of ['keyWrap', 'rahasia-key-wrap', 'v2:kunci-rahasia', '/tmp/rahasia', 'ownerId', 'organizationId', ownerA.userId]) {
      expect(serialized).not.toContain(secret);
    }

    const got = (await (await req('GET', '/org-portability/jobs/job-a-old', ownerA.cookie, orgA)).json()).data;
    expect(got.id).toBe('job-a-old');
    expect(got).not.toHaveProperty('progress');
    expect(got).not.toHaveProperty('spoolPath');
    expect(got).not.toHaveProperty('archiveKeyCiphertext');

    // Job milik org lain / owner lain pada org yang sama → 404 (tidak bocor).
    expect((await req('GET', '/org-portability/jobs/job-b', ownerA.cookie, orgA)).status).toBe(404);
    expect((await req('GET', '/org-portability/jobs/job-a-foreign-owner', ownerA.cookie, orgA)).status).toBe(404);
    const listB = (await (await req('GET', '/org-portability/jobs', ownerB.cookie, orgB)).json()).data;
    expect(listB.map((j: any) => j.id)).toEqual(['job-b']);
    expect(JSON.stringify(listB)).not.toContain('job-a-old');
  });

  test('gate: 401, RBAC 403, _assertOwner 403 pada non-owner dengan manage, Zod 400, mutasi ditunda 404', async () => {
    expect((await app.request('/org-portability/jobs', {
      headers: { 'X-Org-Id': orgA },
    })).status).toBe(401);
    expect((await req('GET', '/org-portability/jobs', viewerA.cookie, orgA)).status).toBe(403);
    expect((await req('GET', '/org-portability/jobs', managerA.cookie, orgA)).status).toBe(403);
    expect((await req('GET', '/org-portability/jobs', ownerB.cookie, orgA)).status).toBe(403);
    expect((await req('GET', '/org-portability/jobs/bad;id', ownerA.cookie, orgA)).status).toBe(400);

    // Ekspor baru, penerbitan token download, download arsip, dan hapus akun sengaja tidak dipasang.
    expect((await req('POST', '/org-portability/exports', ownerA.cookie, orgA, { passphrase: 'rahasia-panjang' })).status).toBe(404);
    expect((await req('POST', '/org-portability/jobs/job-a-old/download', ownerA.cookie, orgA)).status).toBe(404);
    expect((await req('GET', '/org-portability/download/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', ownerA.cookie, orgA)).status).toBe(404);
    expect((await req('DELETE', '/users/me', ownerA.cookie, orgA)).status).toBe(404);
  });
});
