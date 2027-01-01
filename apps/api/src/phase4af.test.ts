import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import {
  appRolePermissions,
  appRoles,
  applyMigrations,
  createLocalDb,
  designBatches,
  designs,
  files,
  seedRbacCatalog,
  subscriptions,
  userOrganizations,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';

const JWT_SECRET = 'pm0001-phase4af-test-jwt-secret-at-least-32-chars-long';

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
function pay(orgId: string) {
  db.insert(subscriptions)
    .values({ id: `sub-${orgId}`, organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 5 })
    .run();
}
async function get(path: string, cookie: string, orgId: string) {
  return app.request(path, {
    headers: { Authorization: `Bearer ${accessFromCookie(cookie)}`, 'X-Org-Id': orgId },
  });
}
const T = (ms: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, 0, ms));

let owner: Awaited<ReturnType<typeof register>>;
let other: Awaited<ReturnType<typeof register>>;
let viewer: Awaited<ReturnType<typeof register>>;
let restricted: Awaited<ReturnType<typeof register>>;
let unpaid: Awaited<ReturnType<typeof register>>;
let orgA: string;
let orgB: string;
let orgC: string;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
  owner = await register('batch-owner@contoh.id');
  other = await register('batch-other@contoh.id');
  viewer = await register('batch-viewer@contoh.id');
  restricted = await register('batch-restricted@contoh.id');
  unpaid = await register('batch-unpaid@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Batch A');
  orgB = await createOrg(other.cookie, 'Org Batch B');
  orgC = await createOrg(unpaid.cookie, 'Org Batch C');
  pay(orgA);
  pay(orgB);

  const viewerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'viewer'), isNull(appRoles.organizationId)))
    .get()!.id;
  const emptyRole = db.insert(appRoles)
    .values({ organizationId: orgA, key: 'no-media', name: 'Tanpa Media', isSystem: false })
    .returning().get();
  const anyPerm = db.select({ id: appRolePermissions.permissionId }).from(appRolePermissions)
    .where(eq(appRolePermissions.roleId, emptyRole.id))
    .all();
  expect(anyPerm).toHaveLength(0);
  db.insert(userOrganizations)
    .values([
      { userId: viewer.userId, organizationId: orgA, roleId: viewerRole, disabled: false },
      { userId: restricted.userId, organizationId: orgA, roleId: emptyRole.id, disabled: false },
    ])
    .run();

  db.insert(files).values([
    { id: 'file-preview-a', organizationId: orgA, name: 'prev-a.png', path: 'designs/prev-a.png' },
    { id: 'file-preview-b', organizationId: orgB, name: 'prev-b.png', path: 'designs/prev-b.png' },
  ]).run();
  db.insert(designBatches).values([
    {
      id: 'batch-a1', organizationId: orgA, createdById: owner.userId,
      name: 'Batch A1', jobId: 'job-a1', sourceName: 'Template Satu',
      createdAt: T(1000), updatedAt: T(3000),
    },
    {
      id: 'batch-a2', organizationId: orgA, createdById: owner.userId,
      name: 'Batch A2', jobId: 'job-a2', sourceName: null,
      createdAt: T(2000), updatedAt: T(4000),
    },
    {
      id: 'batch-a-empty', organizationId: orgA, createdById: owner.userId,
      name: 'Batch Kosong', jobId: 'job-a-empty',
      createdAt: T(500), updatedAt: T(5000),
    },
    {
      id: 'batch-b', organizationId: orgB, createdById: other.userId,
      name: 'Batch B', jobId: 'job-b', sourceName: 'Sumber B',
      createdAt: T(600), updatedAt: T(6000),
    },
  ]).run();
  const doc = { mode: 'image', outputs: [{ width: 1080, height: 1080 }] };
  db.insert(designs).values([
    {
      id: 'des-a1-1', organizationId: orgA, createdById: owner.userId,
      name: 'Variasi 1', doc, batchId: 'batch-a1',
      previewFileId: 'file-preview-a', createdAt: T(1000), updatedAt: T(1000),
    },
    {
      id: 'des-a1-2', organizationId: orgA, createdById: owner.userId,
      name: 'Variasi 2', doc, batchId: 'batch-a1',
      previewFileId: null, createdAt: T(2000), updatedAt: T(2000),
    },
    {
      id: 'des-a1-del', organizationId: orgA, createdById: owner.userId,
      name: 'Variasi Hapus', doc, batchId: 'batch-a1',
      previewFileId: 'file-preview-a', deletedAt: T(2500), createdAt: T(900), updatedAt: T(900),
    },
    {
      id: 'des-a2-1', organizationId: orgA, createdById: owner.userId,
      name: 'Variasi A2', doc, batchId: 'batch-a2',
      previewFileId: null, createdAt: T(2500), updatedAt: T(2500),
    },
    {
      id: 'des-empty-del', organizationId: orgA, createdById: owner.userId,
      name: 'Hapus', doc, batchId: 'batch-a-empty',
      deletedAt: T(2600), createdAt: T(600), updatedAt: T(600),
    },
    {
      id: 'des-b1', organizationId: orgB, createdById: other.userId,
      name: 'Variasi B', doc, batchId: 'batch-b',
      previewFileId: 'file-preview-b', createdAt: T(700), updatedAt: T(700),
    },
  ]).run();
});

afterAll(() => local.close());

describe('Phase 4af — design batches read (DB lokal, tanpa pipeline)', () => {
  test('list & detail scoped org: urutan updatedAt desc, hitungan design aktif, whitelist', async () => {
    const list = (await (await get('/media/designs/batches', owner.cookie, orgA)).json()).data;
    expect(list).toMatchObject({ total: 2, page: 1, limit: 20 });
    expect(list.batches.map((b: any) => b.id)).toEqual(['batch-a2', 'batch-a1']);
    expect(list.batches[1]).toEqual({
      id: 'batch-a1', name: 'Batch A1', sourceName: 'Template Satu',
      createdAt: T(1000).toISOString(), updatedAt: T(3000).toISOString(),
      count: 2, previewUrl: 'designs/prev-a.png', mode: 'image',
    });
    const serialized = JSON.stringify(list);
    for (const forbidden of [
      'organizationId', 'createdById', 'jobId', 'job-a1', 'sourceDesignId',
      'sourceTemplateId', 'previewDataUrl', 'batch-a-empty', 'batch-b', 'designs/prev-b.png',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }

    const detail = (await (await get('/media/designs/batches/batch-a1', owner.cookie, orgA)).json()).data;
    expect(detail).toEqual({
      id: 'batch-a1', name: 'Batch A1', sourceName: 'Template Satu',
      createdAt: T(1000).toISOString(), updatedAt: T(3000).toISOString(),
      designs: [
        { id: 'des-a1-1', name: 'Variasi 1', updatedAt: T(1000).toISOString(), previewUrl: 'designs/prev-a.png', mode: 'image' },
        { id: 'des-a1-2', name: 'Variasi 2', updatedAt: T(2000).toISOString(), previewUrl: null, mode: 'image' },
      ],
    });
    expect(JSON.stringify(detail)).not.toContain('des-a1-del');
    // Batch tanpa design aktif tetap dapat dibaca detailnya (repository :236-252).
    expect((await (await get('/media/designs/batches/batch-a-empty', owner.cookie, orgA)).json()).data.designs)
      .toEqual([]);
  });

  test('pagination & isolasi org (IDOR 404, tanpa kebocoran)', async () => {
    const p1 = (await (await get('/media/designs/batches?page=1&limit=1', owner.cookie, orgA)).json()).data;
    expect(p1).toMatchObject({ total: 2, page: 1, limit: 1 });
    expect(p1.batches.map((b: any) => b.id)).toEqual(['batch-a2']);
    const p2 = (await (await get('/media/designs/batches?page=2&limit=1', owner.cookie, orgA)).json()).data;
    expect(p2.batches.map((b: any) => b.id)).toEqual(['batch-a1']);

    expect((await get('/media/designs/batches/batch-b', owner.cookie, orgA)).status).toBe(404);
    expect((await get('/media/designs/batches/batch-a1', other.cookie, orgB)).status).toBe(404);
    const listB = (await (await get('/media/designs/batches', other.cookie, orgB)).json()).data;
    expect(listB.batches.map((b: any) => b.id)).toEqual(['batch-b']);
    expect(JSON.stringify(listB)).not.toContain('designs/prev-a.png');
  });

  test('guard: 401, RBAC media:read 403, billing 402, Zod strict 400, mutasi 404', async () => {
    expect((await app.request('/media/designs/batches', { headers: { 'X-Org-Id': orgA } })).status).toBe(401);
    // Viewer memiliki media:read; role tanpa permission → 403.
    expect((await get('/media/designs/batches', viewer.cookie, orgA)).status).toBe(200);
    expect((await get('/media/designs/batches', restricted.cookie, orgA)).status).toBe(403);
    expect((await get('/media/designs/batches/batch-a1', restricted.cookie, orgA)).status).toBe(403);
    expect((await get('/media/designs/batches', unpaid.cookie, orgC)).status).toBe(402);
    expect((await get('/media/designs/batches?page=0', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/media/designs/batches?limit=101', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/media/designs/batches?unknown=1', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/media/designs/batches/bad;id', owner.cookie, orgA)).status).toBe(400);

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessFromCookie(owner.cookie)}`,
      'X-Org-Id': orgA,
      'x-csrf-token': csrfFromCookie(owner.cookie),
      Cookie: owner.cookie,
    };
    expect((await app.request('/media/designs/batches', { method: 'POST', headers, body: '{}' })).status).toBe(404);
    expect((await app.request('/media/designs/batches/batch-a1/render', { method: 'POST', headers, body: '{}' })).status).toBe(404);
    expect((await app.request('/media/designs/batches/batch-a1/export', { method: 'POST', headers, body: '{}' })).status).toBe(404);
    expect((await app.request('/media/designs/batches/batch-a1/retry', { method: 'POST', headers, body: '{}' })).status).toBe(404);
  });
});
