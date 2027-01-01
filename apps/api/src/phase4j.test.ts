import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  orgShortLinkConfigs,
  seedRbacCatalog,
  shortLinkSnapshots,
  shortLinks,
  subscriptions,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';

const JWT_SECRET = 'pm0001-phase4j-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = 'cd'.repeat(32);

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

async function configure(orgId: string, cookie: string, identifier = 'bitly', credentials?: Record<string, string>) {
  const res = await app.request(`/settings/shortlinks/config/${identifier}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeader(cookie, orgId) },
    body: JSON.stringify({
      name: 'Bitly Org',
      customDomain: 'link.contoh.id',
      credentials: credentials ?? { token: 'rahasia-api-token' },
      extraConfig: { clientSecret: 'rahasia-oauth' },
    }),
  });
  expect(res.status).toBe(200);
  return (await res.json()).data.config;
}

function codeOf(shortUrl: string): string {
  return shortUrl.split('/s/')[1];
}

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY });
});

afterAll(() => local.close());

describe('Phase 4j — shortlink config, local links, redirect & snapshots', () => {
  test('config per-org: secret tersimpan v2:, GET hanya has* metadata', async () => {
    const owner = await register('sl-config@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Shortlink');
    const config = await configure(org, owner.cookie);
    expect(config.identifier).toBe('bitly');
    expect(config.isActive).toBe(true);
    expect(config.hasCredentials).toBe(true);
    expect(config.hasExtraConfig).toBe(true);
    expect(config.credentials).toBeUndefined();
    expect(config.extraConfig).toBeUndefined();

    const stored = db
      .select()
      .from(orgShortLinkConfigs)
      .where(eq(orgShortLinkConfigs.id, config.id))
      .get()!;
    expect(stored.credentials?.startsWith('v2:')).toBe(true);
    expect(stored.extraConfig?.startsWith('v2:')).toBe(true);
    expect(stored.credentials).not.toContain('rahasia-api-token');

    const list = await (
      await app.request('/settings/shortlinks/config', { headers: authHeader(owner.cookie, org) })
    ).json();
    expect(list.data.active.id).toBe(config.id);
    expect(JSON.stringify(list.data)).not.toContain('rahasia-api-token');
    expect(JSON.stringify(list.data)).not.toContain('rahasia-oauth');

    expect((await app.request(`/settings/shortlinks/config/bitly`, {
      method: 'DELETE', headers: authHeader(owner.cookie, org),
    })).status).toBe(200);
    expect((await app.request('/settings/shortlinks/config', {
      headers: authHeader(owner.cookie, org),
    })).status).toBe(200);
    expect((await (
      await app.request('/settings/shortlinks/config', { headers: authHeader(owner.cookie, org) })
    ).json()).data.configs).toEqual([]);
  });

  test('buat link → redirect 302 + klik tercatat tanpa IP mentah; nonaktif/tak dikenal 404', async () => {
    const owner = await register('sl-link@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Link');
    await configure(org, owner.cookie);
    const h = authHeader(owner.cookie, org);

    const created = await app.request('/shortlinks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ originalUrl: 'https://contoh.id/kampanye?utm_source=x' }),
    });
    expect(created.status).toBe(201);
    const link = (await created.json()).data.shortLink;
    expect(link.providerRegistered).toBe(false);
    expect(link.providerLinkId).toBeNull();
    expect(link.shortUrl).toMatch(/\/s\/[a-f0-9]{12}$/);
    const code = codeOf(link.shortUrl);

    const redirect = await app.request(`/s/${code}`, { headers: { 'x-forwarded-for': '203.0.113.42' } }, { redirect: 'manual' });
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get('Location')).toBe('https://contoh.id/kampanye?utm_source=x');
    expect(redirect.headers.get('Cache-Control')).toBe('private, no-store');

    const snap = await (await app.request(`/shortlinks/${link.id}/snapshots`, { headers: h })).json();
    expect(snap.data.snapshots.totalClicks).toBe(1);
    expect(snap.data.snapshots.snapshots[0].clicks).toBe(1);
    const rows = db.select().from(shortLinkSnapshots).where(eq(shortLinkSnapshots.shortLinkId, link.id)).all();
    expect(JSON.stringify(rows)).not.toContain('203.0.113.42');

    // Klik kedua menaikkan aggregat harian yang sama.
    expect((await app.request(`/s/${code}`, { redirect: 'manual' })).status).toBe(302);
    const snap2 = await (await app.request(`/shortlinks/${link.id}/snapshots`, { headers: h })).json();
    expect(snap2.data.snapshots.totalClicks).toBe(2);

    // Nonaktifkan provider org → redirect 404 (link tidak aktif).
    expect((await app.request(`/settings/shortlinks/config/bitly`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ enabled: false }),
    })).status).toBe(200);
    expect((await app.request(`/s/${code}`, { redirect: 'manual' })).status).toBe(404);
    expect((await app.request('/s/tidakdikenal123', { redirect: 'manual' })).status).toBe(404);
  });

  test('IDOR org lain 404; URL berbahaya 400; Zod strict 400', async () => {
    const a = await register('sl-idor-a@contoh.id');
    const b = await register('sl-idor-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org A Short');
    const orgB = await createOrg(b.cookie, 'Org B Short');
    await configure(orgA, a.cookie);
    await configure(orgB, b.cookie);
    const hA = authHeader(a.cookie, orgA);
    const hB = authHeader(b.cookie, orgB);

    const link = (await (await app.request('/shortlinks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ originalUrl: 'https://contoh.id/aman' }),
    })).json()).data.shortLink;
    const code = codeOf(link.shortUrl);

    expect((await app.request(`/shortlinks/${link.id}`, { headers: hB })).status).toBe(404);
    expect((await app.request(`/shortlinks/${link.id}/snapshots`, { headers: hB })).status).toBe(404);
    expect((await app.request(`/shortlinks/code/${code}`, { headers: hB })).status).toBe(404);
    expect((await app.request(`/shortlinks/${link.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', ...hB }, body: JSON.stringify({ originalUrl: 'https://b.id' }) })).status).toBe(404);
    expect((await app.request(`/shortlinks/${link.id}`, { method: 'DELETE', headers: hB })).status).toBe(404);
    expect(await (await app.request('/shortlinks', { headers: hB })).json()).toEqual({ success: true, data: { shortLinks: [] }, requestId: expect.any(String) });

    for (const bad of ['javascript:alert(1)', 'data:text/html,<script>', 'ftp://contoh.id/x', 'https://user:pass@contoh.id']) {
      const res = await app.request('/shortlinks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hA },
        body: JSON.stringify({ originalUrl: bad }),
      });
      expect(res.status).toBe(400);
    }
    expect((await app.request('/shortlinks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ originalUrl: 'https://contoh.id', organizationId: orgB }),
    })).status).toBe(400);

    // PATCH tujuan diizinkan scoped org.
    expect((await app.request(`/shortlinks/${link.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ originalUrl: 'https://contoh.id/baru' }),
    })).status).toBe(200);
    expect((await app.request(`/s/${code}`, { redirect: 'manual' })).headers.get('Location')).toBe('https://contoh.id/baru');
  });

  test('tanpa token 401 pada endpoint terautentikasi; cookie tanpa CSRF 403; /s/:code tanpa auth', async () => {
    const owner = await register('sl-guard@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Guard Short');
    db.insert(subscriptions)
      .values({ id: 'sub-sl-guard', organizationId: org, subscriptionTier: 'PRO', totalChannels: 5 })
      .run();

    expect((await app.request('/settings/shortlinks/config')).status).toBe(401);
    expect((await app.request('/shortlinks')).status).toBe(401);

    const noCsrf = await app.request('/settings/shortlinks/config/bitly', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': org },
      body: JSON.stringify({ credentials: { token: 'x' } }),
    });
    expect(noCsrf.status).toBe(403);
    expect((await app.request('/s/tidakada', { redirect: 'manual' })).status).toBe(404);
  });
});
