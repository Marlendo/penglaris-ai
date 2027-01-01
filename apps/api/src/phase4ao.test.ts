import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  integrations,
  posts,
  seedRbacCatalog,
  subscriptions,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { decryptSecret, encryptSecret } from './lib/encryption';
import {
  DEVTO_API_KEY_HEADER,
  DEVTO_ARTICLES_URL,
} from './lib/direct-providers';
import { createPinnedEgress } from './lib/oauth2-egress';
import type { ResolveImpl } from './lib/safe-fetch';
import { DevToPublisher } from './services/devto-publisher';
import { JobRunner } from './services/job-runner';
import { NotificationService } from './services/notification-service';
import { ProviderPublisher } from './services/provider-publisher';

const JWT_SECRET = 'pm0001-phase4ao-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const API_KEY = 'devto-key-rahasia-4ao';
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}
const calls: Call[] = [];
let submitStatus = 200;
let submitRedirect: string | undefined;
let submitResponse: unknown = {
  id: 987654,
  url: 'https://dev.to/user4ao/postingan-pertama-987654',
};

const fetchImpl = (async (input: any, init?: any) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  const body = typeof init?.body === 'string' ? init.body : '';
  calls.push({ url, method, headers, body });
  if (url === DEVTO_ARTICLES_URL) {
    if (submitRedirect) return new Response('{}', { status: submitStatus, headers: { Location: submitRedirect } });
    if (submitStatus !== 200) return new Response('{}', { status: submitStatus });
    return new Response(JSON.stringify(submitResponse), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response('{}', { status: 404 });
}) as unknown as typeof fetch;

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;
let publisher: DevToPublisher;
let runner: JobRunner;
let orgA: string;
let integrationId: string;
let ownerCookie: string;

const prevEncKey = process.env.ENCRYPTION_KEY;
const prevDevtoKey = process.env.DEVTO_API_KEY;

function cookiesFrom(res: Response): string {
  return res.headers.getSetCookie()
    .map((e) => e.split(';')[0]).filter((p) => !/=$/.test(p)).join('; ');
}
function accessFromCookie(cookie: string): string {
  return decodeURIComponent(cookie.split('; ').find((p) => p.startsWith('auth='))!.slice('auth='.length));
}
function csrfFromCookie(cookie: string): string {
  return decodeURIComponent(cookie.split('; ').find((p) => p.startsWith('csrf_token='))!.slice('csrf_token='.length));
}
async function register(email: string) {
  const res = await app.request('/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'SandiKuat123!' }),
  });
  return { cookie: cookiesFrom(res), userId: (await res.json()).data.user.id as string };
}
async function createOrg(cookie: string, name: string): Promise<string> {
  const res = await app.request('/organizations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-csrf-token': csrfFromCookie(cookie) },
    body: JSON.stringify({ name }),
  });
  expect(res.status).toBe(201);
  return (await res.json()).data.organization.id as string;
}
function auth(cookie: string, orgId: string, withCsrf = true) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessFromCookie(cookie)}`,
    'X-Org-Id': orgId,
    ...(withCsrf ? { 'x-csrf-token': csrfFromCookie(cookie) } : {}),
  };
}
function insertPost(extra: Record<string, unknown> = {}): string {
  const id = `post-4ao-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: orgA, integrationId,
    content: 'Isi artikel markdown', title: 'Judul Artikel',
    publishDate: new Date(Date.now() - 1000), state: 'QUEUE', group: 'g-4ao',
    ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, orgA)).toBe(true);
  return id;
}
function postRow(id: string) { return db.select().from(posts).where(eq(posts.id, id)).get()!; }
function integrationRow(id: string) {
  return db.select().from(integrations).where(and(eq(integrations.id, id), eq(integrations.organizationId, orgA))).get()!;
}
function articleCalls() { return calls.filter((c) => c.url === DEVTO_ARTICLES_URL); }

beforeAll(async () => {
  process.env.ENCRYPTION_KEY = ENCRYPTION_KEY;
  delete process.env.DEVTO_API_KEY;
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);

  const egress = { env: { ...process.env }, fetchImpl, resolveImpl: RESOLVE };
  publisher = new DevToPublisher({ db, encryptionKey: ENCRYPTION_KEY, ...egress });
  runner = new JobRunner({
    db, enabled: false, notificationService: new NotificationService(db),
    publisher: new ProviderPublisher({ devto: publisher }),
  });
  app = createApp({ db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY });

  const owner = await register('devto-owner@contoh.id');
  ownerCookie = owner.cookie;
  orgA = await createOrg(ownerCookie, 'Org Dev.to 4ao');
  db.insert(subscriptions)
    .values({ id: 'sub-4ao-a', organizationId: orgA, subscriptionTier: 'PRO', totalChannels: 10 })
    .run();

  // Jalur 4c existing (POST /integrations) — tanpa endpoint OAuth baru.
  const created = await app.request('/integrations', {
    method: 'POST',
    headers: auth(ownerCookie, orgA),
    body: JSON.stringify({
      internalId: '12345', name: 'Akun Dev.to 4ao',
      providerIdentifier: 'devto', type: 'social', token: API_KEY,
    }),
  });
  expect(created.status).toBe(201);
  const body = await created.json();
  integrationId = body.data.integration.id as string;
  expect(body.data.integration).not.toHaveProperty('token');
  expect(JSON.stringify(body)).not.toContain(API_KEY);
  expect(integrationRow(integrationId).token.startsWith('v2:')).toBe(true);
  await expect(decryptSecret(integrationRow(integrationId).token, ENCRYPTION_KEY)).resolves.toBe(API_KEY);
});

afterAll(() => {
  local.close();
  if (prevEncKey === undefined) delete process.env.ENCRYPTION_KEY; else process.env.ENCRYPTION_KEY = prevEncKey;
  if (prevDevtoKey === undefined) delete process.env.DEVTO_API_KEY; else process.env.DEVTO_API_KEY = prevDevtoKey;
});

describe('Phase 4ao — Dev.to direct API-key (G3 pertama)', () => {
  test('publish sukses: header api-key, payload artikel, id+URL dari respons → PUBLISHED atomik', async () => {
    calls.length = 0;
    const p = insertPost({ settings: JSON.stringify({ title: 'Judul Dari Settings' }) });
    expect(await runner.processClaimed(postRow(p))).toBe('published');
    expect(postRow(p)).toMatchObject({
      state: 'PUBLISHED',
      releaseURL: 'https://dev.to/user4ao/postingan-pertama-987654',
      releaseId: '987654',
    });
    expect(articleCalls()).toHaveLength(1);
    expect(articleCalls()[0].method).toBe('POST');
    expect(articleCalls()[0].headers[DEVTO_API_KEY_HEADER]).toBe(API_KEY);
    expect(articleCalls()[0].headers.authorization).toBeUndefined();
    expect(articleCalls()[0].headers['user-agent']).toBeUndefined();
    expect(JSON.parse(articleCalls()[0].body)).toEqual({
      article: {
        title: 'Judul Dari Settings',
        body_markdown: 'Isi artikel markdown',
        published: true,
      },
    });
  });

  test('bukti-id: tanpa id / errors provider / URL asing / URL tanpa id → ERROR bukan PUBLISHED', async () => {
    const fixtures: unknown[] = [
      { url: 'https://dev.to/user4ao/postingan-pertama-987654' },
      { id: 987654, url: 'https://dev.to/user4ao/postingan-pertama-987654', errors: [{ field: 'title' }] },
      { id: 987654, url: 'https://evil.example/post/987654' },
      { id: 987654, url: 'https://dev.to/' },
      { id: 987654, url: 'https://dev.to/user4ao/lain-111111' },
      { id: '', url: 'https://dev.to/user4ao/postingan-pertama-987654' },
      {},
    ];
    for (const fixture of fixtures) {
      submitResponse = fixture;
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
    }
    submitResponse = { id: 987654, url: 'https://dev.to/user4ao/postingan-pertama-987654' };
  });

  test('media / settings asing / tanpa judul → ERROR 0 egress', async () => {
    calls.length = 0;
    const badExtras: Record<string, unknown>[] = [
      { image: '["foto"]' },
      { settings: JSON.stringify({ title: 'Judul', main_image: { path: 'x' } }) },
      { settings: JSON.stringify({ title: 'Judul', tags: ['react'] }) },
      { settings: JSON.stringify({ title: 'Judul', organization: 12 }) },
      { settings: JSON.stringify({ title: 'Judul', canonical: 'https://x.example' }) },
      { settings: JSON.stringify({ title: 'Judul', media: [{ path: 'x' }] }) },
      { title: null },
      { title: '' },
      { content: 'x'.repeat(100_001) },
    ];
    for (const extra of badExtras) {
      const p = insertPost(extra);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
    }
    expect(calls).toHaveLength(0);
  });

  test('allowlist host asing 0 hit + 3xx no-follow gagal terkirim', async () => {
    const pinned = createPinnedEgress({
      identifier: 'devto', allowedUrls: [DEVTO_ARTICLES_URL],
      authResponseMaxBytes: 64 * 1024, publishResponseMaxBytes: 2 * 1024 * 1024,
    }, { fetchImpl, resolveImpl: RESOLVE });
    calls.length = 0;
    await expect(pinned.jsonFetch('https://dev.to/api/articles/evil', { method: 'POST', body: '{}' }))
      .rejects.toThrow(/invalid devto endpoint/);
    await expect(pinned.jsonFetch('https://evil.example/api/articles', { method: 'POST', body: '{}' }))
      .rejects.toThrow(/invalid devto endpoint/);
    expect(calls).toHaveLength(0);

    for (const status of [301, 302, 303, 307, 308]) {
      calls.length = 0;
      submitStatus = status;
      submitRedirect = 'https://dev.to/api/articles/second';
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(articleCalls()).toHaveLength(1);
      expect(calls.some((c) => c.url.includes('/second'))).toBe(false);
    }
    submitStatus = 200;
    submitRedirect = undefined;
  });

  test('tanpa refresh: 401 → satu egress + ERROR; tanpa env fallback; api-key tidak bocor di log', async () => {
    calls.length = 0;
    submitStatus = 401;
    const p = insertPost();
    expect(await runner.processClaimed(postRow(p))).toBe('failed');
    expect(articleCalls()).toHaveLength(1); // tidak ada refresh/second attempt
    expect(calls).toHaveLength(1);
    submitStatus = 200;

    const prev = process.env.DEVTO_API_KEY;
    process.env.DEVTO_API_KEY = API_KEY;
    try {
      db.update(integrations).set({ disabled: true }).where(eq(integrations.id, integrationId)).run();
      calls.length = 0;
      const blocked = insertPost();
      expect(await runner.processClaimed(postRow(blocked))).toBe('failed');
      expect(calls).toHaveLength(0);
      db.update(integrations).set({ disabled: false }).where(eq(integrations.id, integrationId)).run();
    } finally {
      if (prev === undefined) delete process.env.DEVTO_API_KEY;
      else process.env.DEVTO_API_KEY = prev;
    }

    submitStatus = 500;
    const captured: string[] = [];
    const original = console.error;
    console.error = (...args: any[]) => { captured.push(args.join(' ')); };
    try {
      const failed = insertPost();
      expect(await runner.processClaimed(postRow(failed))).toBe('failed');
    } finally {
      console.error = original;
      submitStatus = 200;
    }
    const joined = captured.join('\n');
    for (const secret of [API_KEY, DEVTO_ARTICLES_URL]) expect(joined).not.toContain(secret);
  });

  test('gate 4c existing untuk intersect 401/403/402/CSRF tetap utuh', async () => {
    expect((await app.request('/integrations', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ internalId: '1', name: 'x', providerIdentifier: 'devto', token: 'k' }),
    })).status).toBe(401);
    expect((await app.request('/integrations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ internalId: '1', name: 'x', providerIdentifier: 'devto', token: 'k' }),
    })).status).toBe(403);
    const got = await app.request(`/integrations/${integrationId}`, {
      headers: auth(ownerCookie, orgA),
    });
    expect(got.status).toBe(200);
    expect(JSON.stringify(await got.json())).not.toContain(API_KEY);
    const res = await app.request('/integrations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: ownerCookie,
        'X-Org-Id': orgA,
      },
      body: JSON.stringify({ internalId: '1', name: 'x', providerIdentifier: 'devto', token: 'k' }),
    });
    expect(res.status).toBe(403);
  });
});
