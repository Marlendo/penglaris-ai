import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  seedRbacCatalog,
  aiBrandProfiles,
  aiPromptLibraryItems,
  aiPromptTemplates,
  appRoles,
  subscriptions,
  userOrganizations,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';

const JWT_SECRET = 'pm0001-phase4s-test-jwt-secret-at-least-32-chars';

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;

function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((e) => e.split(';')[0])
    .filter((p) => !/=$/.test(p))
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
function pay(orgId: string, tier: 'STARTER' | 'PRO' | 'TEAM' = 'TEAM', extraBrandKits = 0): void {
  db.insert(subscriptions)
    .values({
      id: `sub-${orgId}`, organizationId: orgId, subscriptionTier: tier,
      totalChannels: 10, extraBrandKits,
    })
    .run();
}
async function req(
  method: string,
  path: string,
  cookie: string,
  orgId: string,
  body?: unknown,
): Promise<Response> {
  return app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeader(cookie, orgId) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
function systemRoleId(key: string): string {
  return db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, key), isNull(appRoles.organizationId)))
    .get()!.id;
}
function addMember(orgId: string, userId: string, roleId: string): void {
  db.insert(userOrganizations)
    .values({ userId, organizationId: orgId, roleId, disabled: false })
    .run();
}

let owner: Awaited<ReturnType<typeof register>>;
let other: Awaited<ReturnType<typeof register>>;
let orgA: string;
let orgB: string;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
  owner = await register('s-owner@contoh.id');
  other = await register('s-other@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Brands A');
  orgB = await createOrg(other.cookie, 'Org Brands B');
  pay(orgA, 'TEAM');
  pay(orgB, 'TEAM');
});

afterAll(() => local.close());

describe('Phase 4s — Brands CRUD scoped org', () => {
  test('buat → list/get scoped org → patch/put → delete + promosi default', async () => {
    const created = await req('POST', '/brands', owner.cookie, orgA, {
      name: 'Brand Alpha & Co',
      instructions: 'Nada profesional',
      language: 'id',
      enabled: true,
      palette: [{ name: 'Utama', hex: '#112233', role: 'primary' }, '#AABBCC'],
      logoFileIds: [{ fileId: 'file-1', role: 'main' }, 'file-2'],
      fontFamilies: [{ name: 'Inter', fallback: 'sans' }],
      preferredFormats: ['post', 'story'],
      assets: [{ url: 'https://contoh.id/a.png', caption: 'Logo' }],
    });
    expect(created.status).toBe(201);
    const b1 = (await created.json()).data.brand;
    expect(b1.name).toBe('Brand Alpha & Co');
    expect(b1.slug).toBe('brand-alpha-co');
    expect(b1.isDefault).toBe(true);
    expect(b1.palette).toEqual(['#112233', '#AABBCC']);
    expect(b1.logoFileIds).toEqual(['file-1', 'file-2']);
    expect(b1.fontFamilies).toEqual(['Inter']);
    expect(b1.assets).toEqual([{ url: 'https://contoh.id/a.png', caption: 'Logo' }]);
    expect(Object.keys(b1)).not.toContain('organizationId');

    // List & get scoped.
    const list = await req('GET', '/brands', owner.cookie, orgA);
    expect(list.status).toBe(200);
    expect((await list.json()).data.brands.map((b: any) => b.id)).toEqual([b1.id]);
    expect((await req('GET', `/brands/${b1.id}`, owner.cookie, orgA)).status).toBe(200);

    // Patch & Put.
    const patched = await req('PATCH', `/brands/${b1.id}`, owner.cookie, orgA, { instructions: 'Nada ramah' });
    expect(patched.status).toBe(200);
    const patchedBody = (await patched.json()).data.brand;
    expect(patchedBody.instructions).toBe('Nada ramah');
    expect(patchedBody.name).toBe('Brand Alpha & Co');
    const put = await req('PUT', `/brands/${b1.id}`, owner.cookie, orgA, { name: 'Brand Alpha', enabled: false });
    expect(put.status).toBe(200);
    expect((await put.json()).data.brand).toMatchObject({ name: 'Brand Alpha', enabled: false, instructions: 'Nada ramah' });

    // Brand kedua → set default → hapus default lama → brand kedua tetap default.
    const b2 = (await (await req('POST', '/brands', owner.cookie, orgA, { name: 'Brand Beta' })).json()).data.brand;
    expect(b2.isDefault).toBe(false);
    const setDefault = await req('POST', `/brands/${b2.id}/default`, owner.cookie, orgA);
    expect(setDefault.status).toBe(200);
    expect((await setDefault.json()).data.brand.isDefault).toBe(true);
    expect((await req('DELETE', `/brands/${b2.id}`, owner.cookie, orgA)).status).toBe(200);
    const afterDelete = (await (await req('GET', '/brands', owner.cookie, orgA)).json()).data.brands;
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0]).toMatchObject({ id: b1.id, isDefault: true });
    expect((await req('DELETE', `/brands/${b1.id}`, owner.cookie, orgA)).status).toBe(200);
    expect((await req('GET', `/brands/${b1.id}`, owner.cookie, orgA)).status).toBe(404);
    expect(db.select().from(aiBrandProfiles).where(eq(aiBrandProfiles.organizationId, orgA)).all()).toEqual([]);
  });

  test('isolasi org 404; billing 402 (tanpa langganan & kuota habis); RBAC/CSRF/401/Zod', async () => {
    const bB = (await (await req('POST', '/brands', other.cookie, orgB, { name: 'Brand Org B' })).json()).data.brand;
    for (const [method, path] of [
      ['GET', `/brands/${bB.id}`], ['PUT', `/brands/${bB.id}`], ['PATCH', `/brands/${bB.id}`],
      ['DELETE', `/brands/${bB.id}`], ['POST', `/brands/${bB.id}/default`],
    ] as const) {
      expect((await req(method, path, owner.cookie, orgA, { name: 'Hack' })).status).toBe(404);
    }
    expect((await req('GET', '/brands', owner.cookie, orgA)).status).toBe(200);
    expect((await (await req('GET', '/brands', owner.cookie, orgA)).json()).data.brands).toEqual([]);

    // Billing: org tanpa subscription → 402 (Sections.BRANDS).
    const unpaid = await register('s-unpaid@contoh.id');
    const unpaidOrg = await createOrg(unpaid.cookie, 'Org Unpaid');
    expect((await req('POST', '/brands', unpaid.cookie, unpaidOrg, { name: 'X' })).status).toBe(402);
    expect((await req('GET', '/brands', unpaid.cookie, unpaidOrg)).status).toBe(402);

    // Kuota PRO = 2 brand → brand ke-3 ditolak 402.
    const quotaOrg = await createOrg(owner.cookie, 'Org Quota');
    pay(quotaOrg, 'PRO');
    expect((await req('POST', '/brands', owner.cookie, quotaOrg, { name: 'Satu' })).status).toBe(201);
    expect((await req('POST', '/brands', owner.cookie, quotaOrg, { name: 'Dua' })).status).toBe(201);
    expect((await req('POST', '/brands', owner.cookie, quotaOrg, { name: 'Tiga' })).status).toBe(402);

    // RBAC: role viewer punya brands:read, bukan create → 403.
    const viewer = await register('s-viewer@contoh.id');
    addMember(orgA, viewer.userId, systemRoleId('viewer'));
    expect((await req('GET', '/brands', viewer.cookie, orgA)).status).toBe(200);
    expect((await req('POST', '/brands', viewer.cookie, orgA, { name: 'Dilarang' })).status).toBe(403);

    // 401 tanpa token; CSRF 403 untuk cookie tanpa x-csrf-token.
    expect((await app.request('/brands')).status).toBe(401);
    expect((await app.request('/brands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': orgA },
      body: JSON.stringify({ name: 'CSRF' }),
    })).status).toBe(403);

    // Zod strict: field tak terdeklarasi / isDefault / organizationId / role invalid → 400.
    for (const body of [
      { name: 'X', isDefault: true },
      { name: 'X', organizationId: orgB },
      { name: '' },
      { name: 'X', palette: [{ hex: '#000', role: 'unknown' }] },
      { name: 'X', extra: 1 },
    ]) {
      expect((await req('POST', '/brands', owner.cookie, orgA, body)).status).toBe(400);
    }
  });
});

describe('Phase 4s — Prompt templates & library scoped org', () => {
  test('template sistem global read-only untuk org; CRUD org scoped; library CRUD scoped', async () => {
    // Seed template sistem (organizationId=null, globalKey) — must remain untouched.
    db.insert(aiPromptTemplates)
      .values({ id: 'tpl-global', organizationId: null, globalKey: 'utility.generatePosts', key: 'utility.generatePosts', content: 'SISTEM' })
      .run();
    // Seed template milik org lain → tak terlihat & 404 saat dihapus org A.
    db.insert(aiPromptTemplates)
      .values({ id: 'tpl-orgb', organizationId: orgB, globalKey: null, key: 'rahasia', content: 'ORG B' })
      .run();

    const put = await req('PUT', '/ai/prompt-templates', owner.cookie, orgA, {
      key: 'utility.generatePosts', content: 'Kustom org A',
    });
    expect(put.status).toBe(200);
    expect((await put.json()).data.template).toMatchObject({ key: 'utility.generatePosts', content: 'Kustom org A' });
    expect((await req('PUT', '/ai/prompt-templates', owner.cookie, orgA, {
      key: 'custom.key', content: 'Versi satu',
    })).status).toBe(200);
    const updated = await req('PUT', '/ai/prompt-templates', owner.cookie, orgA, {
      key: 'custom.key', content: 'Versi dua',
    });
    expect((await updated.json()).data.template.content).toBe('Versi dua');

    const list = await (await req('GET', '/ai/prompt-templates', owner.cookie, orgA)).json();
    expect(list.data.templates.map((t: any) => t.key)).toEqual(['custom.key', 'utility.generatePosts']);
    for (const t of list.data.templates) expect(Object.keys(t)).not.toContain('organizationId');

    // Global system template tak tersentuh (PUT membuat baris org terpisah; DELETE org hanya hapus baris org).
    expect(db.select().from(aiPromptTemplates).where(eq(aiPromptTemplates.id, 'tpl-global')).get()?.content).toBe('SISTEM');
    expect((await req('DELETE', '/ai/prompt-templates/utility.generatePosts', owner.cookie, orgA)).status).toBe(200);
    expect(db.select().from(aiPromptTemplates).where(eq(aiPromptTemplates.id, 'tpl-global')).get()?.content).toBe('SISTEM');
    expect((await req('DELETE', '/ai/prompt-templates/utility.generatePosts', owner.cookie, orgA)).status).toBe(404);
    expect((await req('DELETE', '/ai/prompt-templates/rahasia', owner.cookie, orgA)).status).toBe(404);
    expect((await req('DELETE', '/ai/prompt-templates/custom.key', owner.cookie, orgA)).status).toBe(200);
    expect((await (await req('GET', '/ai/prompt-templates', owner.cookie, orgA)).json()).data.templates).toEqual([]);

    // Library items.
    const libA = await req('POST', '/ai/prompt-library', owner.cookie, orgA, {
      title: 'Prompt Satu', content: 'Tulis caption ...',
    });
    expect(libA.status).toBe(201);
    const itemA = (await libA.json()).data.item;
    expect(Object.keys(itemA)).not.toContain('organizationId');
    expect((await req('POST', '/ai/prompt-library', other.cookie, orgB, {
      title: 'Prompt Org B', content: 'Rahasia',
    })).status).toBe(201);

    const libList = (await (await req('GET', '/ai/prompt-library', owner.cookie, orgA)).json()).data.items;
    expect(libList.map((i: any) => i.id)).toEqual([itemA.id]);
    expect((await req('DELETE', `/ai/prompt-library/${itemA.id}`, other.cookie, orgB)).status).toBe(404);
    expect((await req('DELETE', `/ai/prompt-library/${itemA.id}`, owner.cookie, orgA)).status).toBe(200);
    expect((await (await req('GET', '/ai/prompt-library', owner.cookie, orgA)).json()).data.items).toEqual([]);
    expect(db.select().from(aiPromptLibraryItems).where(eq(aiPromptLibraryItems.organizationId, orgB)).all()).toHaveLength(1);
  });

  test('RBAC ai-config (create/update/delete) 403; GET auth-only; 401; CSRF 403; Zod strict 400', async () => {
    const viewer = await register('s-prompt-viewer@contoh.id');
    addMember(orgA, viewer.userId, systemRoleId('viewer'));
    expect((await req('GET', '/ai/prompt-templates', viewer.cookie, orgA)).status).toBe(200);
    expect((await req('GET', '/ai/prompt-library', viewer.cookie, orgA)).status).toBe(200);
    expect((await req('PUT', '/ai/prompt-templates', viewer.cookie, orgA, { key: 'k', content: 'v' })).status).toBe(403);
    expect((await req('DELETE', '/ai/prompt-templates/k', viewer.cookie, orgA)).status).toBe(403);
    expect((await req('POST', '/ai/prompt-library', viewer.cookie, orgA, { title: 't', content: 'c' })).status).toBe(403);
    expect((await req('DELETE', '/ai/prompt-library/x', viewer.cookie, orgA)).status).toBe(403);

    expect((await app.request('/ai/prompt-templates')).status).toBe(401);
    expect((await app.request('/ai/prompt-library')).status).toBe(401);
    expect((await app.request('/ai/prompt-library', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': orgA },
      body: JSON.stringify({ title: 'CSRF', content: 'x' }),
    })).status).toBe(403);

    for (const [method, path, body] of [
      ['PUT', '/ai/prompt-templates', { key: 'k' }],
      ['PUT', '/ai/prompt-templates', { key: '', content: 'x' }],
      ['PUT', '/ai/prompt-templates', { key: 'k', content: 'x', extra: 1 }],
      ['POST', '/ai/prompt-library', { title: 't' }],
      ['POST', '/ai/prompt-library', { title: 't', content: 'c', key: 'x' }],
    ] as const) {
      expect((await req(method, path, owner.cookie, orgA, body)).status).toBe(400);
    }

    // Tidak ada fitur AI/generasi/knowledge: endpoint karangan tetap 404.
    expect((await req('POST', '/ai/generate', owner.cookie, orgA, {})).status).toBe(404);
    expect((await req('POST', '/brands/1/knowledge/ingest', owner.cookie, orgA, {})).status).toBe(404);
  });
});
