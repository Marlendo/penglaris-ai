import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  applyMigrations,
  campaigns,
  createLocalDb,
  integrations,
  posts,
  seedRbacCatalog,
  sets,
  subscriptions,
  userOrganizations,
  appRoles,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import type { AppEnv } from './lib/context';
import { randomToken } from './lib/crypto';
import { appendCampaignUtm, campaignUtmSlug } from './lib/campaign-utm';

const JWT_SECRET = 'pm0001-phase4f-test-jwt-secret-at-least-32-chars-long';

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
  return { res, cookie: cookiesFrom(res), userId: (await res.json()).data.user.id as string };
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

function provision(orgId: string): { integrationId: string; setId: string; postId: string } {
  db.insert(subscriptions)
    .values({ id: randomToken(16), organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 5 })
    .run();
  const integrationId = randomToken(16);
  db.insert(integrations)
    .values({
      id: integrationId,
      internalId: `ext-${integrationId.slice(0, 8)}`,
      organizationId: orgId,
      name: 'Channel',
      providerIdentifier: 'x',
      type: 'social',
      token: 'encrypted',
    })
    .run();
  const setId = randomToken(16);
  db.insert(sets).values({ id: setId, organizationId: orgId, name: 'Template', content: 'Teks' }).run();
  const postId = randomToken(16);
  db.insert(posts)
    .values({
      id: postId,
      organizationId: orgId,
      integrationId,
      content: 'Postingan kampanye',
      publishDate: new Date('2027-12-01T10:00:00.000Z'),
      state: 'QUEUE',
      group: randomToken(8),
    })
    .run();
  return { integrationId, setId, postId };
}

function addEditorMember(orgId: string, userId: string): void {
  const editor = db.select({ id: appRoles.id }).from(appRoles).where(eq(appRoles.key, 'editor')).get()!;
  db.insert(userOrganizations)
    .values({ id: randomToken(16), userId, organizationId: orgId, roleId: editor.id })
    .run();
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
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
});

afterAll(() => local.close());

describe('Phase 4f — campaigns, items, notes, reactions, UTM', () => {
  test('buat campaign → item → list scoped org; soft-delete & validasi tanggal', async () => {
    const a = await register('camp-a@contoh.id');
    const org = await createOrg(a.cookie, 'Org Campaign A');
    const { postId, setId } = provision(org);
    const h = authHeader(a.cookie, org);

    const badDates = await app.request('/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({
        name: 'Tanggal Balik',
        startDate: '2027-10-10T00:00:00.000Z',
        endDate: '2027-10-01T00:00:00.000Z',
      }),
    });
    expect(badDates.status).toBe(400);

    const create = await app.request('/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({
        name: 'Peluncuran Q4',
        description: 'Kampanye utama',
        startDate: '2027-10-01T00:00:00.000Z',
        endDate: '2027-12-31T00:00:00.000Z',
        utmEnabled: true,
        tags: ['launch'],
        goals: [{ metric: 'clicks', target: 500 }],
      }),
    });
    expect(create.status).toBe(201);
    const campaign = (await create.json()).data.campaign;
    expect(campaign.shareToken).toBeUndefined();
    expect(campaign.shareEnabled).toBeUndefined();
    expect(campaign.utmEnabled).toBe(true);
    expect(campaign.goals).toEqual([{ metric: 'clicks', target: 500 }]);
    const id = campaign.id as string;

    expect((await app.request(`/campaigns/${id}/items`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ entityType: 'post', entityId: postId }) })).status).toBe(200);
    expect((await app.request(`/campaigns/${id}/items`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ entityType: 'set', entityId: setId }) })).status).toBe(200);

    const items = await (await app.request(`/campaigns/${id}/items`, { headers: h })).json();
    expect(items.data.items.map((i: any) => `${i.entityType}:${i.entityId}`).sort()).toEqual([
      `post:${postId}`, `set:${setId}`,
    ]);
    expect(db.select().from(posts).where(eq(posts.id, postId)).get()?.campaignId).toBe(id);

    const patch = await app.request(`/campaigns/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'Peluncuran Q4 Revisi', archived: true }),
    });
    expect(patch.status).toBe(200);
    expect((await patch.json()).data.campaign.archived).toBe(true);

    expect((await app.request(`/campaigns/${id}/items/set/${setId}`, { method: 'DELETE', headers: h })).status).toBe(200);
    const afterRemove = await (await app.request(`/campaigns/${id}/items`, { headers: h })).json();
    expect(afterRemove.data.items).toHaveLength(1);

    expect((await app.request(`/campaigns/${id}`, { method: 'DELETE', headers: h })).status).toBe(200);
    expect(db.select().from(campaigns).where(eq(campaigns.id, id)).get()?.deletedAt).not.toBeNull();
    expect((await app.request(`/campaigns/${id}`, { headers: h })).status).toBe(404);
  });

  test('IDOR lintas org → 404 pada campaign, item, dan note', async () => {
    const a = await register('camp-idor-a@contoh.id');
    const b = await register('camp-idor-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org IDOR A');
    const orgB = await createOrg(b.cookie, 'Org IDOR B');
    const { postId } = provision(orgA);
    provision(orgB);
    const hA = authHeader(a.cookie, orgA);
    const hB = authHeader(b.cookie, orgB);

    const campaign = (await (
      await app.request('/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hA },
        body: JSON.stringify({ name: 'Pribadi A' }),
      })
    ).json()).data.campaign;
    const id = campaign.id as string;

    expect((await app.request(`/campaigns/${id}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ entityType: 'post', entityId: postId }),
    })).status).toBe(200);

    const note = (await (
      await app.request(`/campaigns/${id}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hA },
        body: JSON.stringify({ content: 'Catatan internal A' }),
      })
    ).json()).data.note;

    expect((await (await app.request('/campaigns', { headers: hB })).json()).data.campaigns).toEqual([]);

    for (const [method, path] of [
      ['GET', `/campaigns/${id}`],
      ['PATCH', `/campaigns/${id}`],
      ['DELETE', `/campaigns/${id}`],
      ['GET', `/campaigns/${id}/items`],
      ['DELETE', `/campaigns/${id}/items/post/${postId}`],
      ['GET', `/campaigns/${id}/notes`],
      ['DELETE', `/campaigns/${id}/notes/${note.id}`],
    ] as const) {
      const res = await app.request(path, {
        method,
        headers: { 'Content-Type': 'application/json', ...hB },
        ...(method === 'PATCH' ? { body: JSON.stringify({ name: 'Disusupi' }) } : {}),
      });
      expect(res.status).toBe(404);
    }
  });

  test('notes + reactions + mention lewat chokepoint notifikasi', async () => {
    const a = await register('note-a@contoh.id');
    const b = await register('note-b@contoh.id');
    const org = await createOrg(a.cookie, 'Org Notes');
    provision(org);
    addEditorMember(org, b.userId);
    const hA = authHeader(a.cookie, org);
    const hB = authHeader(b.cookie, org);

    const campaign = (await (
      await app.request('/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hA },
        body: JSON.stringify({ name: 'Diskusi' }),
      })
    ).json()).data.campaign;
    const id = campaign.id as string;

    const created = await app.request(`/campaigns/${id}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ content: 'Halo @B, siap?', mentions: [b.userId] }),
    });
    expect(created.status).toBe(201);
    const note = (await created.json()).data.note;
    expect(note.mentions).toEqual([b.userId]);

    // Chokepoint mengirim notifikasi in-app ke user yang disebut.
    const notifB = await (await app.request('/notifications', { headers: hB })).json();
    expect(notifB.data.notifications.some((n: any) => n.type === 'comments')).toBe(true);

    const react = await app.request(`/campaigns/${id}/notes/${note.id}/reactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hB },
      body: JSON.stringify({ emoji: '👍' }),
    });
    expect((await react.json()).data.reacted).toBe(true);
    const listed = await (await app.request(`/campaigns/${id}/notes`, { headers: hB })).json();
    expect(listed.data.notes[0].reactions).toEqual([{ emoji: '👍', count: 1, reactedByMe: true }]);

    const unreact = await app.request(`/campaigns/${id}/notes/${note.id}/reactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hB },
      body: JSON.stringify({ emoji: '👍' }),
    });
    expect((await unreact.json()).data.reacted).toBe(false);

    expect((await app.request(`/campaigns/${id}/notes/${note.id}/pin`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA }, body: JSON.stringify({ pinned: true }),
    })).status).toBe(200);
    expect((await app.request(`/campaigns/${id}/notes/${note.id}/resolve`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA }, body: JSON.stringify({ resolved: true }),
    })).status).toBe(200);

    // Edit/delete hanya pemilik (atau superadmin).
    expect((await app.request(`/campaigns/${id}/notes/${note.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...hB },
      body: JSON.stringify({ content: 'Disusupi' }),
    })).status).toBe(403);
    expect((await app.request(`/campaigns/${id}/notes/${note.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ content: 'Suntingan A' }),
    })).status).toBe(200);
  });

  test('UTM util murni mengikuti format existing', () => {
    expect(campaignUtmSlug('Peluncuran Q4!')).toBe('peluncuran-q4');
    const messages = ['Cek https://contoh.id/promo.', 'Sudah https://a.id?utm_campaign=lanjut'];
    const result = appendCampaignUtm(messages, { name: 'Peluncuran Q4', utmEnabled: true }, 'x');
    expect(result[0]).toBe('Cek https://contoh.id/promo?utm_campaign=peluncuran-q4&utm_source=x&utm_medium=social.');
    expect(result[1]).toBe(messages[1]);
    expect(appendCampaignUtm(['https://s.id/abc'], { name: 'Q4', utmEnabled: true }, 'x', 's.id'))
      .toEqual(['https://s.id/abc']);
    expect(appendCampaignUtm(messages, { name: 'Q4', utmEnabled: false }, 'x')).toEqual(messages);
  });

  test('tanpa token 401; cookie tanpa CSRF 403; Zod strict 400; billing 402', async () => {
    const a = await register('camp-guard@contoh.id');
    const org = await createOrg(a.cookie, 'Org Guard Camp');

    expect((await app.request('/campaigns', { headers: { 'X-Org-Id': org } })).status).toBe(401);

    const noCsrf = await app.request('/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: a.cookie, 'X-Org-Id': org },
      body: JSON.stringify({ name: 'Butuh CSRF' }),
    });
    expect(noCsrf.status).toBe(403);

    const noBilling = await app.request('/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(a.cookie, org) },
      body: JSON.stringify({ name: 'Butuh Langganan' }),
    });
    expect(noBilling.status).toBe(402);

    provision(org);
    const strict = await app.request('/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(a.cookie, org) },
      body: JSON.stringify({ name: 'A', field_asing: 1 }),
    });
    expect(strict.status).toBe(400);
  });
});
