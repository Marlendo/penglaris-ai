import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import {
  applyMigrations,
  appRoles,
  createLocalDb,
  designTemplateFolders,
  designTemplates,
  files,
  seedRbacCatalog,
  subscriptions,
  userOrganizations,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';

const JWT_SECRET = 'pm0001-phase4w-test-jwt-secret-at-least-32-chars-long';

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
function pay(orgId: string) {
  db.insert(subscriptions)
    .values({ id: `sub-${orgId}`, organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 5 })
    .run();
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
  owner = await register('tpl-owner@contoh.id');
  other = await register('tpl-other@contoh.id');
  viewer = await register('tpl-viewer@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Template A');
  orgB = await createOrg(other.cookie, 'Org Template B');
  pay(orgA);
  pay(orgB);
  // Viewer hanya punya media:read → 403 pada create/update/delete.
  const viewerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'viewer'), isNull(appRoles.organizationId)))
    .get()!.id;
  db.insert(userOrganizations)
    .values({ userId: viewer.userId, organizationId: orgA, roleId: viewerRole, disabled: false })
    .run();
});

afterAll(() => local.close());

describe('Phase 4w — Design templates scoped org', () => {
  test('tambah template org → list/get → patch → soft-delete; without organizationId/userId mentah', async () => {
    const fileA = db.insert(files)
      .values({ id: 'file-tpl-a', organizationId: orgA, name: 'thumb.png', path: 'thumb.png' })
      .returning()
      .get();
    db.insert(files)
      .values({ id: 'file-tpl-b', organizationId: orgB, name: 'thumb-b.png', path: 'thumb-b.png' })
      .run();

    const doc = { mode: 'image', outputs: [{ width: 1080, height: 1080 }], layers: ['judul'] };
    const created = await req('POST', '/media/design-templates', owner.cookie, orgA, {
      name: 'Template Peluncuran',
      category: 'social',
      doc,
      thumbnailFileId: fileA.id,
    });
    expect(created.status).toBe(201);
    const template = (await created.json()).data.template;
    expect(template).toMatchObject({
      name: 'Template Peluncuran',
      category: 'social',
      doc,
      thumbnailFileId: fileA.id,
      isSystem: false,
      folderId: null,
      brandProfileId: null,
    });
    expect(template).not.toHaveProperty('organizationId');
    expect(template).not.toHaveProperty('createdById');
    expect(template).not.toHaveProperty('deletedAt');

    const row = db.select().from(designTemplates).where(eq(designTemplates.id, template.id)).get()!;
    expect(row.organizationId).toBe(orgA);
    expect(row.isSystem).toBe(false);
    expect(row.deletedAt).toBeNull();

    const list = await (await req('GET', '/media/design-templates?sort=newest&limit=10', owner.cookie, orgA)).json();
    expect(list.data.total).toBe(1);
    expect(list.data.templates[0].id).toBe(template.id);
    expect(list.data.templates[0]).not.toHaveProperty('organizationId');
    const got = await (await req('GET', `/media/design-templates/${template.id}`, owner.cookie, orgA)).json();
    expect(got.data.template.doc).toEqual(doc);

    const patched = await req('PUT', `/media/design-templates/${template.id}`, owner.cookie, orgA, {
      name: 'Template Peluncuran v2',
      doc: { ...doc, layers: ['judul', 'subjudul'] },
    });
    expect(patched.status).toBe(200);
    const patchedData = (await patched.json()).data.template;
    expect(patchedData.name).toBe('Template Peluncuran v2');
    expect(patchedData.doc.layers).toEqual(['judul', 'subjudul']);

    // File thumbnail dari org lain ditolak 400 (tidak ada IDOR pada referensi file).
    expect((await req('PUT', `/media/design-templates/${template.id}`, owner.cookie, orgA, {
      thumbnailFileId: 'file-tpl-b',
    })).status).toBe(400);
    expect((await req('POST', '/media/design-templates', owner.cookie, orgA, {
      name: 'Bocor', category: 'social', doc, isSystem: true,
    })).status).toBe(400);

    // Soft delete: baris tetap ada dengan deletedAt, tak lagi tampil di list/get.
    expect((await req('DELETE', `/media/design-templates/${template.id}`, owner.cookie, orgA)).status).toBe(200);
    expect(db.select({ deletedAt: designTemplates.deletedAt }).from(designTemplates).where(eq(designTemplates.id, template.id)).get()!.deletedAt).not.toBeNull();
    expect((await req('GET', `/media/design-templates/${template.id}`, owner.cookie, orgA)).status).toBe(404);
    expect((await (await req('GET', '/media/design-templates', owner.cookie, orgA)).json()).data.total).toBe(0);
    expect((await req('DELETE', `/media/design-templates/${template.id}`, owner.cookie, orgA)).status).toBe(404);
  });

  test('template sistem tampil read-only untuk org; update/delete/move 404; scope=org menyembunyikannya', async () => {
    const sys = db.insert(designTemplates)
      .values({
        id: 'tpl-sistem-1',
        organizationId: null,
        name: 'Sistem Dasar',
        category: 'basic',
        doc: { mode: 'image', outputs: [] },
        isSystem: true,
      })
      .returning()
      .get();

    const list = (await (await req('GET', '/media/design-templates', owner.cookie, orgA)).json()).data;
    expect(list.templates.some((t: any) => t.id === sys.id && t.isSystem === true)).toBe(true);
    expect((await (await req('GET', `/media/design-templates/${sys.id}`, owner.cookie, orgA)).json()).data.template.name).toBe('Sistem Dasar');
    const orgOnly = (await (await req('GET', '/media/design-templates?scope=org', owner.cookie, orgA)).json()).data;
    expect(orgOnly.templates.some((t: any) => t.id === sys.id)).toBe(false);

    expect((await req('PUT', `/media/design-templates/${sys.id}`, owner.cookie, orgA, { name: 'Diubah' })).status).toBe(404);
    expect((await req('PATCH', `/media/design-templates/${sys.id}`, owner.cookie, orgA, { name: 'Diubah' })).status).toBe(404);
    expect((await req('DELETE', `/media/design-templates/${sys.id}`, owner.cookie, orgA)).status).toBe(404);
    expect((await req('PUT', `/media/design-templates/${sys.id}/move`, owner.cookie, orgA, { folderId: null })).status).toBe(404);
    expect(db.select({ name: designTemplates.name }).from(designTemplates).where(eq(designTemplates.id, sys.id)).get()!.name).toBe('Sistem Dasar');
  });

  test('isolasi org: template & folder org lain 404', async () => {
    const doc = { mode: 'image', outputs: [] };
    const otherTpl = db.insert(designTemplates)
      .values({ id: 'tpl-org-b', organizationId: orgB, name: 'Milik B', category: 'social', doc })
      .returning()
      .get();
    const otherFolder = db.insert(designTemplateFolders)
      .values({ id: 'folder-org-b', organizationId: orgB, name: 'Folder B' })
      .returning()
      .get();

    const list = (await (await req('GET', '/media/design-templates', owner.cookie, orgA)).json()).data.templates;
    expect(list.some((t: any) => t.id === otherTpl.id)).toBe(false);
    expect((await req('GET', `/media/design-templates/${otherTpl.id}`, owner.cookie, orgA)).status).toBe(404);
    expect((await req('PUT', `/media/design-templates/${otherTpl.id}`, owner.cookie, orgA, { name: 'X' })).status).toBe(404);
    expect((await req('DELETE', `/media/design-templates/${otherTpl.id}`, owner.cookie, orgA)).status).toBe(404);
    expect((await req('PUT', `/media/design-templates/${otherTpl.id}/move`, owner.cookie, orgA, { folderId: null })).status).toBe(404);
    expect((await req('PUT', '/media/design-templates/folders/folder-org-b', owner.cookie, orgA, { name: 'X' })).status).toBe(404);
    expect((await req('DELETE', '/media/design-templates/folders/folder-org-b', owner.cookie, orgA)).status).toBe(404);
    expect((await req('GET', '/media/design-templates?folderId=folder-org-b', owner.cookie, orgA)).status).toBe(400);
    expect((await req('POST', '/media/design-templates', owner.cookie, orgA, {
      name: 'Cross', category: 'social', doc, folderId: otherFolder.id,
    })).status).toBe(400);
  });

  test('folder CRUD + move + not-empty guard + force=true', async () => {
    const created = await req('POST', '/media/design-templates/folders', owner.cookie, orgA, { name: 'Kampanye' });
    expect(created.status).toBe(201);
    const folder = (await created.json()).data.folder;
    expect(folder).toMatchObject({ name: 'Kampanye', parentId: null, children: [], _count: { templates: 0, children: 0 } });
    expect(folder).not.toHaveProperty('organizationId');

    const child = (await (await req('POST', '/media/design-templates/folders', owner.cookie, orgA, {
      name: 'Sub', parentId: folder.id,
    })).json()).data.folder;
    expect((await req('PUT', `/media/design-templates/folders/${folder.id}`, owner.cookie, orgA, { name: 'Kampanye 2' })).status).toBe(200);
    const tree = (await (await req('GET', '/media/design-templates/folders', owner.cookie, orgA)).json()).data.folders;
    expect(tree.find((f: any) => f.id === folder.id)?._count).toEqual({ templates: 0, children: 1 });
    expect(tree.find((f: any) => f.id === folder.id)?.children[0].id).toBe(child.id);

    const tpl = (await (await req('POST', '/media/design-templates', owner.cookie, orgA, {
      name: 'Dalam Folder', category: 'custom', doc: { mode: 'image', outputs: [] }, folderId: folder.id,
    })).json()).data.template;
    expect((await req('GET', '/media/design-templates?folderId=none', owner.cookie, orgA)).status).toBe(200);
    expect((await req('GET', `/media/design-templates/${tpl.id}`, owner.cookie, orgA)).status).toBe(200);
    expect((await req('PUT', `/media/design-templates/${tpl.id}/move`, owner.cookie, orgA, { folderId: child.id })).status).toBe(200);
    expect((await req('PUT', `/media/design-templates/${tpl.id}/move`, owner.cookie, orgA, {})).status).toBe(200);
    expect(db.select({ folderId: designTemplates.folderId }).from(designTemplates).where(eq(designTemplates.id, tpl.id)).get()!.folderId).toBeNull();

    const notEmpty = await req('DELETE', `/media/design-templates/folders/${folder.id}`, owner.cookie, orgA);
    expect(notEmpty.status).toBe(400);
    expect((await notEmpty.json()).message).toBe('Folder is not empty');
    expect((await req('DELETE', `/media/design-templates/folders/${folder.id}?force=true`, owner.cookie, orgA)).status).toBe(200);
    expect(db.select().from(designTemplateFolders).where(eq(designTemplateFolders.id, child.id)).get()!.parentId).toBeNull();
    expect((await req('DELETE', `/media/design-templates/folders/${folder.id}`, owner.cookie, orgA)).status).toBe(404);
  });

  test('guard umum: 401, CSRF 403, RBAC 403, Zod strict 400, billing 402, export ditunda 404', async () => {
    const path = '/media/design-templates';
    const body = { name: 'X', category: 'social', doc: { mode: 'image' } };
    expect((await app.request(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })).status).toBe(401);
    expect((await app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': orgA },
      body: JSON.stringify(body),
    })).status).toBe(403);
    expect((await req('POST', path, viewer.cookie, orgA, body)).status).toBe(403);
    expect((await req('GET', path, viewer.cookie, orgA)).status).toBe(200);
    expect((await req('POST', path, owner.cookie, orgA, { ...body, isSystem: true })).status).toBe(400);
    expect((await req('POST', path, owner.cookie, orgA, { ...body, unknownField: 1 })).status).toBe(400);
    expect((await req('GET', '/media/design-templates?page=0', owner.cookie, orgA)).status).toBe(400);
    expect((await req('GET', '/media/design-templates?scope=all', owner.cookie, orgA)).status).toBe(400);

    const unpaid = await register('tpl-unpaid@contoh.id');
    const unpaidOrg = await createOrg(unpaid.cookie, 'Org Unpaid');
    expect((await req('GET', path, unpaid.cookie, unpaidOrg)).status).toBe(402);

    expect((await req('POST', '/media/design-templates/some-id/export', owner.cookie, orgA, {})).status).toBe(404);
  });
});
