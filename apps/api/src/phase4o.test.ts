import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  integrations,
  integrationsToWebhooks,
  seedRbacCatalog,
  subscriptions,
  webhooks,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';

const JWT_SECRET = 'pm0001-phase4o-test-jwt-secret-at-least-32-chars-long';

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

function seedIntegration(orgId: string, id: string, name: string): void {
  db.insert(integrations)
    .values({
      id,
      organizationId: orgId,
      internalId: `${id}-internal`,
      name,
      providerIdentifier: 'x',
      type: 'social',
      token: 'v2:tidak-dipakai',
    })
    .run();
}

function payload(integrationIds: string[] = []) {
  return {
    name: 'Webhook Produksi',
    url: 'https://hooks.contoh.id/postmill',
    events: ['post.published', 'post.failed'],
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

describe('Phase 4o — webhooks CRUD (tanpa delivery)', () => {
  test('buat → list/get → patch/put attach-detach integrasi → soft-delete; test-ping tidak dipasang', async () => {
    const owner = await register('wh-owner@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Webhook');
    pay(org);
    seedIntegration(org, 'int-wh-1', 'Kanal Satu');
    seedIntegration(org, 'int-wh-2', 'Kanal Dua');
    const h = authHeader(owner.cookie, org);

    const created = await app.request('/webhooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify(payload(['int-wh-1'])),
    });
    expect(created.status).toBe(201);
    const row = (await created.json()).data.webhook;
    expect(row.name).toBe('Webhook Produksi');
    expect(row.events).toEqual(['post.published', 'post.failed']);
    expect(row.integrations).toEqual([{ id: 'int-wh-1', name: 'Kanal Satu', picture: null }]);
    expect(row.organizationId).toBeUndefined();
    expect(row.secret).toBeUndefined();
    expect(JSON.stringify(row)).not.toContain('WEBHOOK_SIGNING_SECRET');

    const list = await (await app.request('/webhooks', { headers: h })).json();
    expect(list.data.webhooks).toHaveLength(1);
    expect(list.data.webhooks[0].id).toBe(row.id);
    const get = await (await app.request(`/webhooks/${row.id}`, { headers: h })).json();
    expect(get.data.webhook.url).toBe('https://hooks.contoh.id/postmill');

    // PATCH: ganti events + attach integrasi kedua.
    const patched = await app.request(`/webhooks/${row.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ events: ['comment.new'], integrations: [{ id: 'int-wh-2' }] }),
    });
    expect(patched.status).toBe(200);
    const patchedData = (await patched.json()).data.webhook;
    expect(patchedData.events).toEqual(['comment.new']);
    expect(patchedData.integrations.map((i: any) => i.id)).toEqual(['int-wh-2']);

    // PUT /webhooks dengan id di body (legacy) → detach semua integrasi.
    const put = await app.request('/webhooks', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ id: row.id, ...payload([]) }),
    });
    expect(put.status).toBe(200);
    expect((await put.json()).data.webhook.integrations).toEqual([]);
    expect(db.select().from(integrationsToWebhooks).where(eq(integrationsToWebhooks.webhookId, row.id)).all()).toEqual([]);

    // Endpoint ping/send sengaja tidak ada → 404, tanpa outbound.
    expect((await app.request(`/webhooks/test-ping/${row.id}`, { method: 'POST', headers: h })).status).toBe(404);
    expect((await app.request('/webhooks/send', { method: 'POST', headers: h })).status).toBe(404);

    expect((await app.request(`/webhooks/${row.id}`, { method: 'DELETE', headers: h })).status).toBe(200);
    expect((await app.request(`/webhooks/${row.id}`, { headers: h })).status).toBe(404);
    expect((await (await app.request('/webhooks', { headers: h })).json()).data.webhooks).toEqual([]);
    expect(db.select({ deletedAt: webhooks.deletedAt }).from(webhooks).where(eq(webhooks.id, row.id)).get()?.deletedAt).toBeTruthy();
  });

  test('IDOR org lain 404; integrasi asing 404; URL tidak aman 400; event/strict 400', async () => {
    const a = await register('wh-idor-a@contoh.id');
    const b = await register('wh-idor-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org A WH');
    const orgB = await createOrg(b.cookie, 'Org B WH');
    pay(orgA);
    pay(orgB);
    seedIntegration(orgA, 'int-a', 'A');
    seedIntegration(orgB, 'int-b', 'B');
    const hA = authHeader(a.cookie, orgA);
    const hB = authHeader(b.cookie, orgB);

    const created = await (await app.request('/webhooks', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify(payload(['int-a'])),
    })).json();
    const id = created.data.webhook.id;

    expect((await app.request(`/webhooks/${id}`, { headers: hB })).status).toBe(404);
    expect((await app.request(`/webhooks/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', ...hB }, body: JSON.stringify({ name: 'Hack' }),
    })).status).toBe(404);
    expect((await app.request('/webhooks', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...hB },
      body: JSON.stringify({ id, ...payload([]) }),
    })).status).toBe(404);
    expect((await app.request(`/webhooks/${id}`, { method: 'DELETE', headers: hB })).status).toBe(404);
    expect(await (await app.request('/webhooks', { headers: hB })).json()).toEqual({
      success: true, data: { webhooks: [] }, requestId: expect.any(String),
    });

    expect((await app.request('/webhooks', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify(payload(['int-b'])),
    })).status).toBe(404);
    expect((await app.request(`/webhooks/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ integrations: [{ id: 'int-b' }] }),
    })).status).toBe(404);

    for (const badUrl of [
      'http://hooks.contoh.id/x',
      'http://127.0.0.1/x',
      'https://10.0.0.1/x',
      'https://169.254.169.254/latest',
      'https://user:pass@hooks.contoh.id/x',
    ]) {
      expect((await app.request('/webhooks', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
        body: JSON.stringify({ ...payload([]), url: badUrl }),
      })).status).toBe(400);
    }

    expect((await app.request('/webhooks', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ ...payload([]), events: ['event.tidak_dikenal'] }),
    })).status).toBe(400);
    expect((await app.request('/webhooks', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ ...payload([]), events: [] }),
    })).status).toBe(400);
    expect((await app.request('/webhooks', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ ...payload([]), organizationId: orgB }),
    })).status).toBe(400);
  });

  test('billing 402 hanya pada POST; 401; cookie tanpa CSRF 403', async () => {
    const owner = await register('wh-guard@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Guard WH');
    const h = authHeader(owner.cookie, org);

    const unpaid = await app.request('/webhooks', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify(payload([])),
    });
    expect(unpaid.status).toBe(402);
    expect((await unpaid.json()).code).toBe('PAYMENT_REQUIRED');

    pay(org);
    const created = await (await app.request('/webhooks', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify(payload([])),
    })).json();
    const id = created.data.webhook.id;

    // Legacy PUT/DELETE tidak memasang @CheckPolicies → tetap 200 tanpa subscription.
    db.delete(subscriptions).where(eq(subscriptions.organizationId, org)).run();
    expect((await app.request('/webhooks', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ id, ...payload([]) }),
    })).status).toBe(200);
    expect((await app.request(`/webhooks/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ name: 'x' }),
    })).status).toBe(200);
    expect((await app.request('/webhooks', { headers: h })).status).toBe(200);
    expect((await app.request(`/webhooks/${id}`, { method: 'DELETE', headers: h })).status).toBe(200);

    expect((await app.request('/webhooks')).status).toBe(401);
    expect((await app.request('/webhooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': org },
      body: JSON.stringify(payload([])),
    })).status).toBe(403);
  });
});
