import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  applyMigrations,
  campaigns,
  createLocalDb,
  designVersions,
  designs,
  seedRbacCatalog,
  subscriptions,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { MAX_DOC_BYTES, MAX_NAMED_VERSIONS } from './services/design-service';

const JWT_SECRET = 'pm0001-phase4m-test-jwt-secret-at-least-32-chars-long';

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

function pay(orgId: string): void {
  db.insert(subscriptions)
    .values({ id: `sub-${orgId}`, organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 5 })
    .run();
}

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
});

afterAll(() => local.close());

describe('Phase 4m — design CRUD & versions', () => {
  test('buat → list/get scoped org → patch document → version snapshot → soft-delete', async () => {
    const owner = await register('design-owner@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Design');
    pay(org);
    const h = authHeader(owner.cookie, org);
    db.insert(campaigns).values({ id: 'camp-design-1', organizationId: org, name: 'Kampanye Design' }).run();

    const doc = { mode: 'image', outputs: [{ width: 1080, height: 1080 }], layers: ['judul'] };
    const created = await app.request('/media/designs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'Poster Peluncuran', doc, campaignId: 'camp-design-1' }),
    });
    expect(created.status).toBe(201);
    const design = (await created.json()).data.design;
    expect(design.name).toBe('Poster Peluncuran');
    expect(design.width).toBe(1080);
    expect(design.hasPreview).toBe(false);
    expect(design.previewUrl).toBeNull();
    expect(design.previewFileId).toBeUndefined();
    expect(design.organizationId).toBeUndefined();
    expect(design.createdById).toBeUndefined();

    const list = await (await app.request('/media/designs?query=Peluncuran&sort=newest&limit=10', { headers: h })).json();
    expect(list.data.total).toBe(1);
    expect(list.data.designs[0].id).toBe(design.id);
    const get = await (await app.request(`/media/designs/${design.id}`, { headers: h })).json();
    expect(get.data.design.doc).toEqual(doc);

    // PATCH document + nama (PUT juga tersedia mengikuti legacy).
    const updatedDoc = { ...doc, layers: ['judul', 'subjudul'] };
    const patched = await app.request(`/media/designs/${design.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'Poster v2', doc: updatedDoc, width: 1200 }),
    });
    expect(patched.status).toBe(200);
    const patchedData = (await patched.json()).data.design;
    expect(patchedData.doc).toEqual(updatedDoc);
    expect(patchedData.width).toBe(1200);

    // Version snapshot dari doc saat ini (tanpa render).
    const v1 = await app.request(`/media/designs/${design.id}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'Versi awal' }),
    });
    expect(v1.status).toBe(201);
    const version = (await v1.json()).data.version;
    expect(version.name).toBe('Versi awal');
    expect(version.auto).toBe(false);
    expect(version.createdById).toBeUndefined();
    expect(version.organizationId).toBeUndefined();
    const versions = await (await app.request(`/media/designs/${design.id}/versions`, { headers: h })).json();
    expect(versions.data.versions).toHaveLength(1);
    expect(versions.data.versions[0].doc).toBeUndefined();
    const fullVersion = await (await app.request(`/media/designs/${design.id}/versions/${version.id}`, { headers: h })).json();
    expect(fullVersion.data.version.doc).toEqual(updatedDoc);

    // Soft-delete: list & get tidak memuat lagi, baris tetap ada dengan deletedAt.
    expect((await app.request(`/media/designs/${design.id}`, { method: 'DELETE', headers: h })).status).toBe(200);
    expect((await app.request(`/media/designs/${design.id}`, { headers: h })).status).toBe(404);
    expect((await (await app.request('/media/designs', { headers: h })).json()).data.designs).toEqual([]);
    expect((await app.request(`/media/designs/${design.id}/versions`, { headers: h })).status).toBe(404);
    expect(db.select({ deletedAt: designs.deletedAt }).from(designs).where(eq(designs.id, design.id)).get()?.deletedAt).toBeTruthy();
  });

  test('IDOR org lain 404; referensi asing 404; filter campaign/group=root/pagination; version cap', async () => {
    const a = await register('design-idor-a@contoh.id');
    const b = await register('design-idor-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org A Design');
    const orgB = await createOrg(b.cookie, 'Org B Design');
    pay(orgA);
    pay(orgB);
    const hA = authHeader(a.cookie, orgA);
    const hB = authHeader(b.cookie, orgB);
    db.insert(campaigns).values([
      { id: 'camp-a', organizationId: orgA, name: 'Kampanye A' },
      { id: 'camp-b', organizationId: orgB, name: 'Kampanye B' },
    ]).run();

    const created = await (await app.request('/media/designs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ name: 'Milik A', doc: { mode: 'image' }, campaignId: 'camp-a' }),
    })).json();
    const id = created.data.design.id;

    expect((await app.request(`/media/designs/${id}`, { headers: hB })).status).toBe(404);
    expect((await app.request(`/media/designs/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...hB }, body: JSON.stringify({ name: 'Hack' }),
    })).status).toBe(404);
    expect((await app.request(`/media/designs/${id}`, { method: 'DELETE', headers: hB })).status).toBe(404);
    expect((await app.request(`/media/designs/${id}/versions`, { headers: hB })).status).toBe(404);
    expect((await app.request(`/media/designs/${id}/versions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hB }, body: JSON.stringify({}),
    })).status).toBe(404);
    expect(await (await app.request('/media/designs', { headers: hB })).json()).toEqual({
      success: true, data: { designs: [], total: 0, page: 1, limit: 20 }, requestId: expect.any(String),
    });

    // Referensi campaign/previewFile dari org lain → 404.
    expect((await app.request('/media/designs', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ name: 'Referensi asing', doc: {}, campaignId: 'camp-b' }),
    })).status).toBe(404);
    expect((await app.request('/media/designs', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ name: 'File asing', doc: {}, previewFileId: 'file-org-b' }),
    })).status).toBe(404);

    // Filter campaign & group=root.
    expect((await (await app.request('/media/designs?campaignId=camp-a&group=root', { headers: hA })).json()).data.total).toBe(1);
    expect((await (await app.request('/media/designs?campaignId=camp-b', { headers: hA })).json()).data.total).toBe(0);
    expect((await (await app.request('/media/designs?page=2&limit=1', { headers: hA })).json()).data.designs).toEqual([]);

    // Cap 20 versi bernama (versi tertua dibuang).
    for (let i = 0; i <= MAX_NAMED_VERSIONS; i++) {
      const v = await app.request(`/media/designs/${id}/versions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...hA }, body: JSON.stringify({ name: `v${i}` }),
      });
      expect(v.status).toBe(201);
    }
    const versions = (await (await app.request(`/media/designs/${id}/versions`, { headers: hA })).json()).data.versions;
    expect(versions).toHaveLength(MAX_NAMED_VERSIONS);
    expect(db.select().from(designVersions).where(eq(designVersions.designId, id)).all()).toHaveLength(MAX_NAMED_VERSIONS);
  });

  test('doc raksasa 400; Zod strict 400; billing 402; 401; cookie tanpa CSRF 403', async () => {
    const owner = await register('design-guard@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Guard Design');
    const h = authHeader(owner.cookie, org);

    // Billing gate mengikuti @CheckPolicies lama → 402 sebelum subscription ada.
    const unpaid = await app.request('/media/designs', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'Tanpa langganan', doc: {} }),
    });
    expect(unpaid.status).toBe(402);
    expect((await unpaid.json()).code).toBe('PAYMENT_REQUIRED');
    pay(org);

    const bigDoc = { mode: 'image', blob: 'x'.repeat(MAX_DOC_BYTES) };
    const big = await app.request('/media/designs', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'Raksasa', doc: bigDoc }),
    });
    expect(big.status).toBe(400);

    const arrayDoc = await app.request('/media/designs', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'Array', doc: [1, 2, 3] }),
    });
    expect(arrayDoc.status).toBe(400);

    const strict = await app.request('/media/designs', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'Ekstra', doc: {}, organizationId: org }),
    });
    expect(strict.status).toBe(400);
    expect((await app.request('/media/designs?unknown=1', { headers: h })).status).toBe(400);

    expect((await app.request('/media/designs')).status).toBe(401);
    const noCsrf = await app.request('/media/designs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': org },
      body: JSON.stringify({ name: 'Tanpa CSRF', doc: {} }),
    });
    expect(noCsrf.status).toBe(403);
  });
});
