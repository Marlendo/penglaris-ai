import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  integrations,
  posts,
  subscriptions,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import type { AppEnv } from './lib/context';
import { randomToken } from './lib/crypto';

const JWT_SECRET = 'pm0001-phase4b-test-jwt-secret-at-least-32-chars-long';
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
  return { res, cookie: cookiesFrom(res), body: (await res.json()) as any };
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

function provisionOrg(orgId: string): string {
  db.insert(subscriptions)
    .values({ id: randomToken(16), organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 5 })
    .run();
  const integrationId = randomToken(16);
  db.insert(integrations)
    .values({
      id: integrationId,
      internalId: `ext-${integrationId.slice(0, 8)}`,
      organizationId: orgId,
      name: 'Channel Uji',
      providerIdentifier: 'x',
      type: 'social',
      token: 'encrypted',
    })
    .run();
  return integrationId;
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
  app = createApp({ db, jwtSecret: JWT_SECRET });
});

afterAll(() => local.close());

describe('Phase 4b — posts, state machine, kalender, sets, tags', () => {
  test('buat org → buat post 201; list & GET hanya org sendiri; org lain gagal', async () => {
    const a = await register('post-a@contoh.id');
    const b = await register('post-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org A');
    const orgB = await createOrg(b.cookie, 'Org B');
    const intA = provisionOrg(orgA);
    provisionOrg(orgB);

    const create = await app.request('/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(a.cookie, orgA) },
      body: JSON.stringify({
        content: 'Konten terjadwal A',
        publishDate: '2027-03-10T10:00:00.000Z',
        integrationId: intA,
      }),
    });
    expect(create.status).toBe(201);
    const created = (await create.json()).data.post;
    const postId = created.id as string;
    expect(created.state).toBe('QUEUE');

    const listA = await app.request('/posts', { headers: authHeader(a.cookie, orgA) });
    expect(listA.status).toBe(200);
    expect((await listA.json()).data.posts.map((p: any) => p.id)).toEqual([postId]);

    const listB = await app.request('/posts', { headers: authHeader(b.cookie, orgB) });
    expect((await listB.json()).data.posts).toEqual([]);

    const own = await app.request(`/posts/${postId}`, { headers: authHeader(a.cookie, orgA) });
    expect(own.status).toBe(200);

    const foreign = await app.request(`/posts/${postId}`, { headers: authHeader(b.cookie, orgB) });
    expect(foreign.status).toBe(404);
    expect((await foreign.json()).code).toBe('NOT_FOUND');

    const foreignPatch = await app.request(`/posts/${postId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeader(b.cookie, orgB) },
      body: JSON.stringify({ content: 'Disusupi' }),
    });
    expect(foreignPatch.status).toBe(404);
    expect(db.select().from(posts).where(eq(posts.id, postId)).get()?.content).toBe('Konten terjadwal A');
  });

  test('state machine: transisi ilegal ditolak, draft→queue sah, jadwal masa lalu ditolak', async () => {
    const a = await register('state@contoh.id');
    const org = await createOrg(a.cookie, 'Org State');
    const intId = provisionOrg(org);
    const h = authHeader(a.cookie, org);

    const draft = await app.request('/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({
        content: 'Draft',
        publishDate: '2027-04-01T09:00:00.000Z',
        integrationId: intId,
        type: 'draft',
      }),
    });
    expect(draft.status).toBe(201);
    const createdDraft = (await draft.json()).data.post;
    const id = createdDraft.id as string;
    expect(createdDraft.state).toBe('DRAFT');

    const illegal = await app.request(`/posts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ state: 'PUBLISHED' }),
    });
    expect(illegal.status).toBe(400);
    expect((await illegal.json()).code).toBe('VALIDATION_ERROR');

    const promote = await app.request(`/posts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ state: 'QUEUE' }),
    });
    expect(promote.status).toBe(200);
    expect((await promote.json()).data.post.state).toBe('QUEUE');

    const demote = await app.request(`/posts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ state: 'DRAFT' }),
    });
    expect(demote.status).toBe(200);

    const past = await app.request('/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({
        content: 'Masa lalu',
        publishDate: '2020-01-01T09:00:00.000Z',
        integrationId: intId,
      }),
    });
    expect(past.status).toBe(400);
  });

  test('calendar read-model mengembalikan rentang tepat dan field jujur', async () => {
    const a = await register('calendar@contoh.id');
    const org = await createOrg(a.cookie, 'Org Kalender');
    const intId = provisionOrg(org);
    const h = authHeader(a.cookie, org);

    for (const date of ['2027-05-01T10:00:00.000Z', '2027-05-10T10:00:00.000Z', '2027-06-01T10:00:00.000Z']) {
      const res = await app.request('/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...h },
        body: JSON.stringify({ content: `Isi ${date}`, title: `Judul ${date}`, publishDate: date, integrationId: intId }),
      });
      expect(res.status).toBe(201);
    }

    const cal = await app.request('/posts/calendar?from=2027-05-01T00:00:00.000Z&to=2027-05-31T23:59:59.000Z', {
      headers: h,
    });
    expect(cal.status).toBe(200);
    const items = (await cal.json()).data.posts as any[];
    expect(items).toHaveLength(2);
    expect(Object.keys(items[0]).sort()).toEqual([
      'channelId', 'content', 'id', 'publishDate', 'state', 'title',
    ]);
    expect(items[0].channelId).toBe(intId);

    const tooWide = await app.request('/posts/calendar?from=2027-01-01T00:00:00.000Z&to=2028-01-01T00:00:00.000Z', {
      headers: h,
    });
    expect(tooWide.status).toBe(400);
  });

  test('PATCH/DELETE bekerja (soft delete)', async () => {
    const a = await register('patch@contoh.id');
    const org = await createOrg(a.cookie, 'Org Patch');
    const intId = provisionOrg(org);
    const h = authHeader(a.cookie, org);

    const create = await app.request('/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ content: 'Sebelum', publishDate: '2027-07-01T10:00:00.000Z', integrationId: intId }),
    });
    const id = (await create.json()).data.post.id as string;

    const patch = await app.request(`/posts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ content: 'Sesudah', title: 'Judul Baru' }),
    });
    expect(patch.status).toBe(200);
    expect((await patch.json()).data.post.content).toBe('Sesudah');

    const del = await app.request(`/posts/${id}`, { method: 'DELETE', headers: h });
    expect(del.status).toBe(200);
    expect((await del.json()).data.deleted).toBe(true);

    const after = await app.request(`/posts/${id}`, { headers: h });
    expect(after.status).toBe(404);
    expect(db.select().from(posts).where(eq(posts.id, id)).get()?.deletedAt).not.toBeNull();
  });

  test('tanpa token 401; mutasi cookie tanpa CSRF 403; dengan CSRF 201', async () => {
    const a = await register('csrf4b@contoh.id');
    const org = await createOrg(a.cookie, 'Org CSRF 4b');
    const intId = provisionOrg(org);

    const noToken = await app.request('/posts', { headers: { 'X-Org-Id': org } });
    expect(noToken.status).toBe(401);

    const body = JSON.stringify({
      content: 'Butuh CSRF',
      publishDate: '2027-08-01T10:00:00.000Z',
      integrationId: intId,
    });
    const noCsrf = await app.request('/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: a.cookie, 'X-Org-Id': org },
      body,
    });
    expect(noCsrf.status).toBe(403);

    const withCsrf = await app.request('/posts', {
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

  test('sets & tags dasar milik org, terisolasi lintas org', async () => {
    const a = await register('sets@contoh.id');
    const b = await register('sets-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org Sets A');
    const orgB = await createOrg(b.cookie, 'Org Sets B');
    const intA = provisionOrg(orgA);
    const intB = provisionOrg(orgB);

    const set = await app.request('/sets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(a.cookie, orgA) },
      body: JSON.stringify({ name: 'Template A', content: 'Teks template' }),
    });
    expect(set.status).toBe(201);
    const setId = (await set.json()).data.set.id as string;

    const listA = await app.request('/sets', { headers: authHeader(a.cookie, orgA) });
    expect((await listA.json()).data.sets).toHaveLength(1);
    const listB = await app.request('/sets', { headers: authHeader(b.cookie, orgB) });
    expect((await listB.json()).data.sets).toEqual([]);
    const deleteForeign = await app.request(`/sets/${setId}`, {
      method: 'DELETE',
      headers: authHeader(b.cookie, orgB),
    });
    expect(deleteForeign.status).toBe(404);

    const tag = await app.request('/posts/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(a.cookie, orgA) },
      body: JSON.stringify({ name: 'Promo', color: '#ff0000' }),
    });
    expect(tag.status).toBe(201);
    const tagId = (await tag.json()).data.tag.id as string;

    const post = await app.request('/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(a.cookie, orgA) },
      body: JSON.stringify({
        content: 'Bertag',
        publishDate: '2027-09-01T10:00:00.000Z',
        integrationId: intA,
        tagIds: [tagId],
      }),
    });
    expect(post.status).toBe(201);
    expect((await post.json()).data.post.tagIds).toEqual([tagId]);

    const foreignTag = await app.request('/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(b.cookie, orgB) },
      body: JSON.stringify({
        content: 'Bertag asing',
        publishDate: '2027-09-01T10:00:00.000Z',
        integrationId: intB,
        tagIds: [tagId],
      }),
    });
    expect(foreignTag.status).toBe(400);
  });
});
