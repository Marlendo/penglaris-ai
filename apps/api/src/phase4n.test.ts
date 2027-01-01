import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  applyMigrations,
  autoPosts,
  createLocalDb,
  integrations,
  posts,
  seedRbacCatalog,
  subscriptions,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';

const JWT_SECRET = 'pm0001-phase4n-test-jwt-secret-at-least-32-chars-long';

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

function seedIntegration(orgId: string, id: string): void {
  db.insert(integrations)
    .values({
      id,
      organizationId: orgId,
      internalId: `${id}-internal`,
      name: 'Kanal X',
      providerIdentifier: 'x',
      type: 'social',
      token: 'v2:tidak-dipakai-di-test-ini',
    })
    .run();
}

function payload(integrationIds: string[] = []) {
  return {
    title: 'RSS Peluncuran',
    content: 'Ringkasan artikel',
    lastUrl: '',
    onSlot: true,
    syncLast: false,
    url: 'https://contoh.id/feed.xml',
    active: true,
    addPicture: false,
    generateContent: false,
    integrations: integrationIds.map((id) => ({ id })),
  };
}

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
});

afterAll(() => local.close());

describe('Phase 4n — autopost CRUD (eksekusi ditunda)', () => {
  test('buat → list/get scoped org → patch/put/active → soft-delete; tanpa post generator', async () => {
    const owner = await register('ap-owner@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Autopost');
    pay(org);
    seedIntegration(org, 'int-ap-1');
    const h = authHeader(owner.cookie, org);

    const created = await app.request('/autopost', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify(payload(['int-ap-1'])),
    });
    expect(created.status).toBe(201);
    const row = (await created.json()).data.autoPost;
    expect(row.title).toBe('RSS Peluncuran');
    expect(row.integrations).toEqual([{ id: 'int-ap-1' }]);
    expect(row.active).toBe(true);
    expect(row.organizationId).toBeUndefined();
    expect(row.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const list = await (await app.request('/autopost', { headers: h })).json();
    expect(list.data.autoPosts).toHaveLength(1);
    expect(list.data.autoPosts[0].id).toBe(row.id);
    const get = await (await app.request(`/autopost/${row.id}`, { headers: h })).json();
    expect(get.data.autoPost.url).toBe('https://contoh.id/feed.xml');

    const patched = await app.request(`/autopost/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ title: 'RSS v2', syncLast: true }),
    });
    expect(patched.status).toBe(200);
    expect((await patched.json()).data.autoPost.title).toBe('RSS v2');

    const put = await app.request(`/autopost/${row.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify(payload([])),
    });
    expect(put.status).toBe(200);
    expect((await put.json()).data.autoPost.integrations).toEqual([]);

    const active = await app.request(`/autopost/${row.id}/active`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ active: false }),
    });
    expect(active.status).toBe(200);
    expect((await active.json()).data.autoPost.active).toBe(false);

    expect((await app.request(`/autopost/${row.id}`, { method: 'DELETE', headers: h })).status).toBe(200);
    expect((await app.request(`/autopost/${row.id}`, { headers: h })).status).toBe(404);
    expect((await (await app.request('/autopost', { headers: h })).json()).data.autoPosts).toEqual([]);
    expect(db.select({ deletedAt: autoPosts.deletedAt }).from(autoPosts).where(eq(autoPosts.id, row.id)).get()?.deletedAt).toBeTruthy();

    // Eksekusi ditunda: runner tidak membuat post QUEUE dari autopost.
    expect(db.select().from(posts).where(eq(posts.organizationId, org)).all()).toEqual([]);
  });

  test('IDOR org lain 404; referensi integrasi asing 404; URL tidak aman 400; Zod strict 400', async () => {
    const a = await register('ap-idor-a@contoh.id');
    const b = await register('ap-idor-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org A AP');
    const orgB = await createOrg(b.cookie, 'Org B AP');
    pay(orgA);
    pay(orgB);
    seedIntegration(orgA, 'int-a');
    seedIntegration(orgB, 'int-b');
    const hA = authHeader(a.cookie, orgA);
    const hB = authHeader(b.cookie, orgB);

    const created = await (await app.request('/autopost', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify(payload(['int-a'])),
    })).json();
    const id = created.data.autoPost.id;

    expect((await app.request(`/autopost/${id}`, { headers: hB })).status).toBe(404);
    expect((await app.request(`/autopost/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', ...hB }, body: JSON.stringify({ title: 'Hack' }),
    })).status).toBe(404);
    expect((await app.request(`/autopost/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...hB }, body: JSON.stringify(payload([])),
    })).status).toBe(404);
    expect((await app.request(`/autopost/${id}`, { method: 'DELETE', headers: hB })).status).toBe(404);
    expect((await app.request(`/autopost/${id}/active`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hB }, body: JSON.stringify({ active: false }),
    })).status).toBe(404);
    expect(await (await app.request('/autopost', { headers: hB })).json()).toEqual({
      success: true, data: { autoPosts: [] }, requestId: expect.any(String),
    });

    expect((await app.request('/autopost', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify(payload(['int-b'])),
    })).status).toBe(404);

    for (const badUrl of [
      'http://contoh.id/feed.xml',
      'http://127.0.0.1/feed.xml',
      'https://10.0.0.1/feed.xml',
      'https://169.254.169.254/latest/meta-data',
      'https://user:pass@contoh.id/feed.xml',
    ]) {
      expect((await app.request('/autopost', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
        body: JSON.stringify({ ...payload([]), url: badUrl }),
      })).status).toBe(400);
    }

    expect((await app.request('/autopost', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ ...payload([]), organizationId: orgB }),
    })).status).toBe(400);
    expect((await app.request(`/autopost/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ active: 'yes' }),
    })).status).toBe(400);
  });

  test('billing 402 pada create/put/patch tanpa langganan; 401; cookie tanpa CSRF 403', async () => {
    const owner = await register('ap-guard@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Guard AP');
    const h = authHeader(owner.cookie, org);

    const unpaid = await app.request('/autopost', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify(payload([])),
    });
    expect(unpaid.status).toBe(402);
    expect((await unpaid.json()).code).toBe('PAYMENT_REQUIRED');

    pay(org);
    const created = await (await app.request('/autopost', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify(payload([])),
    })).json();
    const id = created.data.autoPost.id;

    // Hapus subscription → PUT/PATCH kena 402, sedangkan GET/DELETE/active tidak (sesuai legacy).
    db.delete(subscriptions).where(eq(subscriptions.organizationId, org)).run();
    expect((await app.request(`/autopost/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(payload([])),
    })).status).toBe(402);
    expect((await app.request(`/autopost/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ title: 'x' }),
    })).status).toBe(402);
    expect((await app.request('/autopost', { headers: h })).status).toBe(200);
    expect((await app.request(`/autopost/${id}/active`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ active: false }),
    })).status).toBe(200);
    expect((await app.request(`/autopost/${id}`, { method: 'DELETE', headers: h })).status).toBe(200);

    expect((await app.request('/autopost')).status).toBe(401);
    expect((await app.request('/autopost', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': org },
      body: JSON.stringify(payload([])),
    })).status).toBe(403);
  });
});
