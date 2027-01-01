import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import { InMemoryCacheStore, type CacheStore } from '@penglaris/domain';
import {
  applyMigrations,
  appRoles,
  createLocalDb,
  integrations,
  orgProviderConfigurations,
  posts,
  seedRbacCatalog,
  subscriptions,
  userOrganizations,
  users,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import type { ResolveImpl } from './lib/safe-fetch';
import { decryptSecret, encryptSecret } from './lib/encryption';
import {
  TUMBLR_AUTHORIZE_URL,
  TUMBLR_STATE_KEY_PREFIX,
  TUMBLR_STATE_TTL_SECONDS,
  TUMBLR_TOKEN_URL,
  TUMBLR_USER_INFO_URL,
} from './lib/tumblr-oauth';
import type { DispatchResult } from './services/webhook-dispatch-service';
import { ChannelCredentialsService } from './services/channel-credentials-service';
import { IntegrationService } from './services/integration-service';
import { JobRunner } from './services/job-runner';
import { NotificationService } from './services/notification-service';
import { TumblrOAuthService } from './services/tumblr-oauth-service';
import { TumblrPublisher } from './services/tumblr-publisher';
import { WebhookDispatchService } from './services/webhook-dispatch-service';

const JWT_SECRET = 'pm0001-phase4aj-test-jwt-secret-at-least-32-chars-long';
const TEST_ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const CLIENT_ID = 'client-id&x=1';
const CLIENT_SECRET = 'client-secret-rahasia-4aj';
const ACCESS_TOKEN = 'akses-token-rahasia-4aj';
const REFRESH_TOKEN = 'refresh-token-rahasia-4aj';
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];
const CALLBACK_PATH = '/integrations/social/tumblr';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}
const calls: Call[] = [];
let tokenStatus = 200;
let publishStatus = 200;
let refreshStatus = 200;
let publishResponse: any = { response: { id_string: '123456789' } };
let tokenOverride: any = null;
let onRefreshGrant: (() => Promise<void>) | undefined;

const fetchImpl = (async (input: any, init?: any) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  const body = typeof init?.body === 'string' ? init.body : '';
  calls.push({ url, method, headers, body });
  const form = new URLSearchParams(body);

  if (url === TUMBLR_TOKEN_URL) {
    if (form.get('grant_type') === 'refresh_token') {
      if (onRefreshGrant) await onRefreshGrant();
      if (refreshStatus !== 200) return new Response('{}', { status: refreshStatus });
      return new Response(JSON.stringify(tokenOverride ?? {
        access_token: 'akses-token-baru-4aj',
        refresh_token: 'refresh-token-baru-4aj',
        expires_in: 3600,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (tokenStatus !== 200) return new Response('{}', { status: tokenStatus });
    return new Response(JSON.stringify({
      access_token: ACCESS_TOKEN,
      refresh_token: REFRESH_TOKEN,
      expires_in: 3600,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url === TUMBLR_USER_INFO_URL) {
    return new Response(JSON.stringify({
      response: { user: { blogs: [{ name: 'blog-tes', title: 'Blog Tes', avatar: [{ url: 'https://blog-tes.tumblr.com/avatar.png' }] }] } },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (/^https:\/\/api\.tumblr\.com\/v2\/blog\/[a-z0-9-]+\/posts$/.test(url)) {
    if (publishStatus !== 200) return new Response('{}', { status: publishStatus });
    return new Response(JSON.stringify(publishResponse), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response('{}', { status: 404 });
}) as unknown as typeof fetch;

class CapturingDispatcher extends WebhookDispatchService {
  events: Array<{ orgId: string; event: string; data: Record<string, unknown> }> = [];
  override async dispatchEvent(
    orgId: string, event: string, data: Record<string, unknown>,
  ): Promise<DispatchResult[]> {
    this.events.push({ orgId, event, data });
    return [];
  }
}

class SpyCacheStore implements CacheStore {
  readonly ttls: number[] = [];
  constructor(private readonly inner = new InMemoryCacheStore()) {}
  async get<T>(key: string) { return this.inner.get<T>(key); }
  async set<T>(key: string, value: T, ttlSeconds?: number) {
    this.ttls.push(ttlSeconds ?? -1);
    return this.inner.set(key, value, ttlSeconds);
  }
  async delete(key: string) { return this.inner.delete(key); }
}

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;
let cache: SpyCacheStore;
let oauthService: TumblrOAuthService;
let publisher: TumblrPublisher;
let webhooks: CapturingDispatcher;
let runner: JobRunner;
let credentials: ChannelCredentialsService;
let integrationService: IntegrationService;

let orgA: string;
let orgB: string;
let orgC: string;
let orgD: string;
let configA: string;
let configBad: string;
let ownerA: { cookie: string; userId: string };
let peerA: { cookie: string; userId: string };
let ownerB: { cookie: string; userId: string };
let noPerm: { cookie: string; userId: string };
let unpaid: { cookie: string; userId: string };
let superAdmin: { cookie: string; userId: string };

const prevBaseUrl = process.env.PUBLIC_BASE_URL;
const prevFrontendUrl = process.env.FRONTEND_URL;
const prevEncKey = process.env.ENCRYPTION_KEY;

function cookiesFrom(res: Response): string {
  return res.headers.getSetCookie()
    .map((e) => e.split(';')[0])
    .filter((p) => !/=$/.test(p))
    .join('; ');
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
function auth(user: { cookie: string }, orgId: string) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessFromCookie(user.cookie)}`,
    'X-Org-Id': orgId,
  };
}
function bearerAuth(user: { cookie: string }, orgId: string) {
  const { 'Content-Type': _ct, ...rest } = auth(user, orgId);
  return rest;
}
function cookieAuth(user: { cookie: string }, orgId: string, withCsrf = true) {
  return {
    'Content-Type': 'application/json',
    Cookie: user.cookie,
    'X-Org-Id': orgId,
    ...(withCsrf ? { 'x-csrf-token': csrfFromCookie(user.cookie) } : {}),
  };
}
function provisionSubscription(orgId: string) {
  db.insert(subscriptions)
    .values({ id: `sub-4aj-${orgId}`, organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 10 })
    .run();
}
async function authorize(user: { cookie: string }, orgId: string, configId = configA) {
  const res = await app.request(
    `/integrations/social/tumblr/authorize?configId=${encodeURIComponent(configId)}`,
    { headers: bearerAuth(user, orgId) },
  );
  return { res, body: await res.json() };
}
async function callback(user: { cookie: string }, orgId: string, code: string, state: string, useCookie = false) {
  return app.request('/integrations/social/tumblr/callback', {
    method: 'POST',
    headers: useCookie ? cookieAuth(user, orgId) : auth(user, orgId),
    body: JSON.stringify({ code, state }),
  });
}
function insertPost(orgId: string, integrationId: string, extra: Record<string, unknown> = {}): string {
  const id = `post-4aj-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: orgId, integrationId,
    content: 'Halo dari pilot Tumblr', publishDate: new Date(Date.now() - 1000),
    state: 'QUEUE', group: 'g-4aj', ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, orgId)).toBe(true);
  return id;
}
function postRow(id: string) {
  return db.select().from(posts).where(eq(posts.id, id)).get()!;
}
function integrationRow(orgId: string, internalId = 'blog-tes') {
  return db.select().from(integrations)
    .where(and(eq(integrations.organizationId, orgId), eq(integrations.internalId, internalId)))
    .get();
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = 'https://app.contoh.id';
  delete process.env.FRONTEND_URL;
  process.env.ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);

  cache = new SpyCacheStore();
  credentials = new ChannelCredentialsService(db, TEST_ENCRYPTION_KEY);
  integrationService = new IntegrationService(db, TEST_ENCRYPTION_KEY);
  const egress = { env: { ...process.env }, fetchImpl, resolveImpl: RESOLVE };
  oauthService = new TumblrOAuthService({ credentials, integrations: integrationService, cache, ...egress });
  publisher = new TumblrPublisher({ db, encryptionKey: TEST_ENCRYPTION_KEY, credentialsService: credentials, integrationService, ...egress });
  webhooks = new CapturingDispatcher(db, JWT_SECRET);
  const notifications = new NotificationService(db);
  runner = new JobRunner({
    db, notificationService: notifications, credentialsService: credentials,
    webhookDispatcher: webhooks, publisher, enabled: false,
  });
  app = createApp({
    db, jwtSecret: JWT_SECRET, encryptionKey: TEST_ENCRYPTION_KEY,
    cacheStore: cache, tumblrOAuthService: oauthService,
    notificationService: notifications, webhookDispatcher: webhooks,
  });

  ownerA = await register('tumblr-owner-a@contoh.id');
  peerA = await register('tumblr-peer-a@contoh.id');
  ownerB = await register('tumblr-owner-b@contoh.id');
  noPerm = await register('tumblr-noperm@contoh.id');
  unpaid = await register('tumblr-unpaid@contoh.id');
  superAdmin = await register('tumblr-superadmin@contoh.id');
  orgA = await createOrg(ownerA.cookie, 'Org Tumblr A');
  orgB = await createOrg(ownerB.cookie, 'Org Tumblr B');
  orgC = await createOrg(unpaid.cookie, 'Org Tumblr Tanpa Langganan C');
  orgD = await createOrg(superAdmin.cookie, 'Org Tumblr SuperAdmin Tanpa Langganan D');
  provisionSubscription(orgA);
  provisionSubscription(orgB);

  const ownerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'owner'), isNull(appRoles.organizationId))).get()!.id;
  const emptyRole = db.insert(appRoles)
    .values({ key: 'tumblr-no-channels', name: 'Tanpa Izin Channel', isSystem: false })
    .returning({ id: appRoles.id }).get().id;
  db.insert(userOrganizations).values([
    { userId: peerA.userId, organizationId: orgA, roleId: ownerRole, disabled: false },
    { userId: noPerm.userId, organizationId: orgA, roleId: emptyRole, disabled: false },
  ]).run();
  db.update(users)
    .set({ isSuperAdmin: true })
    .where(eq(users.id, superAdmin.userId)).run();

  const encryptedClientId = await encryptSecret(CLIENT_ID, TEST_ENCRYPTION_KEY);
  const encryptedSecret = await encryptSecret(CLIENT_SECRET, TEST_ENCRYPTION_KEY);
  const inserted = db.insert(orgProviderConfigurations).values([
    {
      organizationId: orgA, identifier: 'tumblr', name: 'App Tumblr A', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: `https://app.contoh.id${CALLBACK_PATH}`,
      scopes: 'basic offline_access', version: 'v1',
    },
    {
      organizationId: orgA, identifier: 'tumblr', name: 'App Tumblr Jahat', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: 'https://evil.example/steal', version: 'v1',
    },
    {
      organizationId: orgC, identifier: 'tumblr', name: 'App Tumblr C', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: `https://app.contoh.id${CALLBACK_PATH}`,
      scopes: 'basic offline_access', version: 'v1',
    },
    {
      organizationId: orgD, identifier: 'tumblr', name: 'App Tumblr D', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: `https://app.contoh.id${CALLBACK_PATH}`,
      scopes: 'basic offline_access', version: 'v1',
    },
  ]).returning({ id: orgProviderConfigurations.id }).all();
  configA = inserted[0].id;
  configBad = inserted[1].id;
});

afterAll(() => {
  local.close();
  if (prevBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL; else process.env.PUBLIC_BASE_URL = prevBaseUrl;
  if (prevFrontendUrl === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = prevFrontendUrl;
  if (prevEncKey === undefined) delete process.env.ENCRYPTION_KEY; else process.env.ENCRYPTION_KEY = prevEncKey;
});

describe('Phase 4aj — pilot Tumblr teks-saja (P1-1 … P1-7)', () => {
  test('P1-1/P1-2/P1-6: authorize TTL 3600 + state bind; callback sukses, v2: at-rest, whitelist, replay ditolak', async () => {
    calls.length = 0;
    cache.ttls.length = 0;
    const { res: authRes, body: authBody } = await authorize(ownerA, orgA);
    expect(authRes.status).toBe(200);
    expect(cache.ttls[cache.ttls.length - 1]).toBe(TUMBLR_STATE_TTL_SECONDS);
    const parsed = new URL(authBody.data.url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(TUMBLR_AUTHORIZE_URL);
    expect(parsed.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(parsed.searchParams.get('redirect_uri')).toBe(`https://app.contoh.id${CALLBACK_PATH}`);
    expect(authBody.data.url).not.toContain('&x=1');
    const state = parsed.searchParams.get('state')!;
    expect(state).toMatch(/^[a-f0-9]{32}$/);
    expect(await cache.get(`${TUMBLR_STATE_KEY_PREFIX}${state}`)).toMatchObject({
      orgId: orgA, userId: ownerA.userId, providerConfigId: configA,
    });
    expect(Object.keys(authBody.data)).toEqual(['url']);

    const cb = await callback(ownerA, orgA, 'kode-rahasia-4aj', state);
    expect(cb.status).toBe(201);
    const cbBody = await cb.json();
    const meta = cbBody.data.integration;
    expect(meta.internalId).toBe('blog-tes');
    expect(meta).not.toHaveProperty('token');
    expect(meta).not.toHaveProperty('refreshToken');
    expect(JSON.stringify(cbBody)).not.toContain(CLIENT_SECRET);
    expect(JSON.stringify(cbBody)).not.toContain(ACCESS_TOKEN);
    expect(JSON.stringify(cbBody)).not.toContain(REFRESH_TOKEN);
    expect(JSON.stringify(cbBody)).not.toContain('kode-rahasia-4aj');
    expect(JSON.stringify(cbBody)).not.toContain(state);

    const row = integrationRow(orgA)!;
    expect(row.token.startsWith('v2:')).toBe(true);
    expect(row.refreshToken?.startsWith('v2:')).toBe(true);
    await expect(decryptSecret(row.token, TEST_ENCRYPTION_KEY)).resolves.toBe(ACCESS_TOKEN);
    await expect(decryptSecret(row.refreshToken!, TEST_ENCRYPTION_KEY)).resolves.toBe(REFRESH_TOKEN);
    expect(calls.map((c) => c.url)).toEqual([TUMBLR_TOKEN_URL, TUMBLR_USER_INFO_URL]);
    expect(calls[0].body).toContain('grant_type=authorization_code');
    expect(calls[1].headers.authorization).toBe(`Bearer ${ACCESS_TOKEN}`);

    // Replay sekuensial: state sudah dihapus sebelum exchange → 400 tanpa fetch.
    const before = calls.length;
    expect((await callback(ownerA, orgA, 'kode-rahasia-4aj', state)).status).toBe(400);
    expect(calls.length).toBe(before);

    // Upsert reconnect blog sama → 200, bukan duplikat.
    const again = await authorize(ownerA, orgA);
    const state2 = new URL(again.body.data.url).searchParams.get('state')!;
    expect((await callback(ownerA, orgA, 'kode-2', state2)).status).toBe(200);
    expect(db.select().from(integrations).where(and(
      eq(integrations.organizationId, orgA), eq(integrations.internalId, 'blog-tes'),
    )).all()).toHaveLength(1);
  });

  test('P1-1a/b/c: state lintas-user & lintas-org 403; replay paralel hanya satu exchange; TTL kedaluwarsa', async () => {
    calls.length = 0;
    const { body } = await authorize(ownerA, orgA);
    const state = new URL(body.data.url).searchParams.get('state')!;
    expect((await callback(peerA, orgA, 'code-b', state)).status).toBe(403);
    expect((await callback(ownerB, orgB, 'code-b', state)).status).toBe(403);
    expect(calls).toHaveLength(0);

    // Dua callback paralel dengan state sama: pemenang delete saja exchange.
    const [first, second] = await Promise.all([
      callback(ownerA, orgA, 'code-race', state),
      callback(peerA, orgA, 'code-race', state),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 400]);
    expect(calls.filter((c) => c.url === TUMBLR_TOKEN_URL)).toHaveLength(1);

    // TTL kedaluwarsa: state dengan TTL pendek di store yang sama → 400, exchange 0.
    const expiredState = 'a'.repeat(32);
    await cache.set(`${TUMBLR_STATE_KEY_PREFIX}${expiredState}`, {
      orgId: orgA, userId: ownerA.userId, providerConfigId: configA, createdAt: Date.now(),
    }, 0.01);
    await new Promise((r) => setTimeout(r, 30));
    const before = calls.length;
    expect((await callback(ownerA, orgA, 'code-expired', expiredState)).status).toBe(400);
    expect(calls.length).toBe(before);
  });

  test('gate penuh kedua endpoint: 401 / 403 / 402 / CSRF 403 / super-admin tanpa billing 402', async () => {
    calls.length = 0;
    const { body } = await authorize(ownerA, orgA);
    const state = new URL(body.data.url).searchParams.get('state')!;
    expect((await app.request('/integrations/social/tumblr/authorize?configId=' + configA)).status).toBe(401);
    expect((await app.request('/integrations/social/tumblr/callback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'c', state }),
    })).status).toBe(401);
    expect((await authorize(noPerm, orgA)).res.status).toBe(403);
    expect((await callback(noPerm, orgA, 'c', state)).status).toBe(403);
    expect((await authorize(unpaid, orgC)).res.status).toBe(402);
    expect((await callback(unpaid, orgC, 'c', state)).status).toBe(402);
    // super-admin lolos RBAC namun tetap kena billing 402.
    expect((await callback(superAdmin, orgD, 'c', state)).status).toBe(402);
    expect((await app.request('/integrations/social/tumblr/callback', {
      method: 'POST', headers: cookieAuth(ownerA, orgA, false), body: JSON.stringify({ code: 'c', state }),
    })).status).toBe(403);
    // CSRF lolos via double-submit.
    expect((await app.request('/integrations/social/tumblr/authorize?configId=' + configA, {
      headers: cookieAuth(ownerA, orgA),
    })).status).toBe(200);
    expect(calls).toHaveLength(0);
    expect((await authorize(ownerA, orgA, 'tidak-ada')).res.status).toBe(409);
    expect((await authorize(ownerA, orgA, configBad)).res.status).toBe(409);
    expect((await app.request('/integrations/social/tumblr/authorize?extra=1', {
      headers: bearerAuth(ownerA, orgA),
    })).status).toBe(400);
    expect((await app.request('/integrations/social/tumblr/callback', {
      method: 'POST', headers: auth(ownerA, orgA), body: JSON.stringify({ code: 'c', state, extra: 1 }),
    })).status).toBe(400);
  });

  test('P1-5/P1-7/P1-2: runner bukti wajib, media ditolak tanpa transport, internalId invalid ditolak', async () => {
    const row = integrationRow(orgA)!;
    calls.length = 0;
    webhooks.events.length = 0;

    const emptyContentId = insertPost(orgA, row.id, { content: '' });
    expect(await runner.processClaimed(postRow(emptyContentId))).toBe('failed');
    expect(postRow(emptyContentId)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
    expect(webhooks.events.map((e) => e.event)).toEqual(['post.failed']);

    publishResponse = {}; // tidak ada id nyata
    const noId = insertPost(orgA, row.id);
    expect(await runner.processClaimed(postRow(noId))).toBe('failed');
    expect(postRow(noId).state).toBe('ERROR');

    publishResponse = { response: { id_string: '123456789' } };
    calls.length = 0;
    const badUrlPost = insertPost(orgA, row.id, { image: 'https://evil.example/gambar.png' });
    expect(await runner.processClaimed(postRow(badUrlPost))).toBe('failed');
    const badSettingsPost = insertPost(orgA, row.id, { settings: JSON.stringify({ media: [{ path: 'x' }] }) });
    expect(await runner.processClaimed(postRow(badSettingsPost))).toBe('failed');
    expect(calls.filter((c) => /\/posts$/.test(c.url))).toHaveLength(0);
    expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(false);

    webhooks.events.length = 0;
    const okId = insertPost(orgA, row.id);
    expect(await runner.processClaimed(postRow(okId))).toBe('published');
    expect(postRow(okId)).toMatchObject({
      state: 'PUBLISHED', releaseURL: 'https://blog-tes.tumblr.com/post/123456789', releaseId: '123456789',
    });
    expect(webhooks.events.map((e) => e.event)).toEqual(['post.published']);
    expect(calls.some((c) => c.headers.authorization === `Bearer ${ACCESS_TOKEN}`)).toBe(true);
    expect(calls.every((c) => c.url.startsWith('https://api.tumblr.com/') || c.url === TUMBLR_AUTHORIZE_URL)).toBe(true);

    // internalId berbahaya (path injection) → ERROR tanpa transport.
    db.insert(integrations).values({
      id: 'int-evil-4aj', organizationId: orgA, internalId: 'blog/evil?x=%2f',
      name: 'Evil', providerIdentifier: 'tumblr', type: 'social',
      token: await encryptSecret(ACCESS_TOKEN, TEST_ENCRYPTION_KEY),
    }).run();
    calls.length = 0;
    const evilPost = insertPost(orgA, 'int-evil-4aj');
    expect(await runner.processClaimed(postRow(evilPost))).toBe('failed');
    expect(postRow(evilPost).state).toBe('ERROR');
    expect(calls).toHaveLength(0);
  });

  test('P1-3: tidak ada state/code/token/client_secret/URL provider pada log error', async () => {
    const row = integrationRow(orgA)!;
    const { body } = await authorize(ownerA, orgA);
    const state = new URL(body.data.url).searchParams.get('state')!;
    tokenStatus = 500;
    publishStatus = 500;
    const captured: string[] = [];
    const originalError = console.error;
    console.error = (...args: any[]) => { captured.push(args.join(' ')); };
    try {
      expect((await callback(ownerA, orgA, 'kode-rahasia-log', state)).status).toBe(502);
      const post = insertPost(orgA, row.id);
      expect(await runner.processClaimed(postRow(post))).toBe('failed');
    } finally {
      console.error = originalError;
      tokenStatus = 200;
      publishStatus = 200;
    }
    const joined = captured.join('\n');
    for (const secret of [state, 'kode-rahasia-log', CLIENT_SECRET, ACCESS_TOKEN, REFRESH_TOKEN, TUMBLR_TOKEN_URL]) {
      expect(joined).not.toContain(secret);
    }
  });

  test('P1-5: runner menolak publisher tanpa releaseURL / tanpa externalId', async () => {
    const row = integrationRow(orgA)!;
    const evidenceRunner = (result: any) => new JobRunner({
      db, enabled: false, notificationService: new NotificationService(db),
      credentialsService: credentials, publisher: { async publish() { return result; } },
    });
    const empty = insertPost(orgA, row.id);
    expect(await evidenceRunner({}).processClaimed(postRow(empty))).toBe('failed');
    expect(postRow(empty)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });

    const noExternal = insertPost(orgA, row.id);
    expect(await evidenceRunner({ releaseURL: 'https://blog-tes.tumblr.com/post/1' })
      .processClaimed(postRow(noExternal))).toBe('failed');
    expect(postRow(noExternal)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });

    const badScheme = insertPost(orgA, row.id);
    expect(await evidenceRunner({ releaseURL: 'http://blog-tes.tumblr.com/post/1', externalId: '1' })
      .processClaimed(postRow(badScheme))).toBe('failed');
    expect(postRow(badScheme).state).toBe('ERROR');
  });

  test('P1-3: 3xx dan non-2xx dari provider → ERROR, tanpa PUBLISHED', async () => {
    const row = integrationRow(orgA)!;
    publishStatus = 302;
    const id = insertPost(orgA, row.id);
    expect(await runner.processClaimed(postRow(id))).toBe('failed');
    expect(postRow(id).state).toBe('ERROR');
    publishStatus = 500;
    const id2 = insertPost(orgA, row.id);
    expect(await runner.processClaimed(postRow(id2))).toBe('failed');
    expect(postRow(id2).state).toBe('ERROR');
    publishStatus = 200;
  });

  test('P1-4: refresh race paralel → satu grant, persist v2: sebelum retry; CAS-0 abort; refresh gagal → refreshNeeded', async () => {
    const row = integrationRow(orgA)!;
    // Kembalikan token lama untuk memicu 401 → refresh.
    db.update(integrations)
      .set({
        token: await encryptSecret(ACCESS_TOKEN, TEST_ENCRYPTION_KEY),
        refreshToken: await encryptSecret(REFRESH_TOKEN, TEST_ENCRYPTION_KEY),
        refreshNeeded: false, disabled: false,
      })
      .where(eq(integrations.id, row.id)).run();
    calls.length = 0;
    let refreshes = 0;
    const grantImpl = async () => { refreshes++; };
    onRefreshGrant = grantImpl;
    // Transport fake: 401 untuk access lama, 200 untuk access baru.
    const originalFetch = fetchImpl;
    const racePublisher = new TumblrPublisher({
      db, encryptionKey: TEST_ENCRYPTION_KEY, credentialsService: credentials, integrationService,
      env: { ...process.env }, resolveImpl: RESOLVE,
      fetchImpl: (async (input: any, init?: any) => {
        const url = String(input);
        if (/^https:\/\/api\.tumblr\.com\/v2\/blog\/[a-z0-9-]+\/posts$/.test(url)) {
          const auth = new Headers(init?.headers).get('Authorization');
          if (auth === `Bearer ${ACCESS_TOKEN}`) {
            calls.push({ url, method: 'POST', headers: {}, body: '' });
            return new Response('{}', { status: 401 });
          }
          return originalFetch(input, init);
        }
        return originalFetch(input, init);
      }) as unknown as typeof fetch,
    });
    const raceRunner = new JobRunner({
      db, notificationService: new NotificationService(db), credentialsService: credentials,
      webhookDispatcher: new CapturingDispatcher(db, JWT_SECRET), publisher: racePublisher, enabled: false,
    });
    const p1 = insertPost(orgA, row.id);
    const p2 = insertPost(orgA, row.id);
    await Promise.all([
      raceRunner.processClaimed(postRow(p1)),
      raceRunner.processClaimed(postRow(p2)),
    ]);
    onRefreshGrant = undefined;
    expect(refreshes).toBe(1);
    expect(calls.filter((c) => c.url === TUMBLR_TOKEN_URL)).toHaveLength(1);
    expect(postRow(p1)).toMatchObject({ state: 'PUBLISHED', releaseURL: 'https://blog-tes.tumblr.com/post/123456789', releaseId: '123456789' });
    expect(postRow(p2)).toMatchObject({ state: 'PUBLISHED', releaseURL: 'https://blog-tes.tumblr.com/post/123456789', releaseId: '123456789' });
    const rotated = integrationRow(orgA)!;
    expect(rotated.token.startsWith('v2:')).toBe(true);
    expect(rotated.refreshToken?.startsWith('v2:')).toBe(true);
    await expect(decryptSecret(rotated.token, TEST_ENCRYPTION_KEY)).resolves.toBe('akses-token-baru-4aj');
    await expect(decryptSecret(rotated.refreshToken!, TEST_ENCRYPTION_KEY)).resolves.toBe('refresh-token-baru-4aj');
    expect(rotated.refreshNeeded).toBe(false);

    // CAS-0: PATCH mengubah refreshToken saat grant berlangsung → publisher abort, tidak menimpa.
    const oldCipher = rotated.refreshToken!;
    db.update(integrations)
      .set({
        token: await encryptSecret(ACCESS_TOKEN, TEST_ENCRYPTION_KEY),
        refreshToken: oldCipher,
        refreshNeeded: false,
      })
      .where(eq(integrations.id, row.id)).run();
    let patchedCipher = '';
    onRefreshGrant = async () => {
      patchedCipher = await encryptSecret('refresh-patch-4aj', TEST_ENCRYPTION_KEY);
      db.update(integrations)
        .set({ refreshToken: patchedCipher })
        .where(eq(integrations.id, row.id)).run();
    };
    calls.length = 0;
    const casPublisher = new TumblrPublisher({
      db, encryptionKey: TEST_ENCRYPTION_KEY, credentialsService: credentials, integrationService,
      env: { ...process.env }, resolveImpl: RESOLVE,
      fetchImpl: (async (input: any, init?: any) => {
        const url = String(input);
        if (/^https:\/\/api\.tumblr\.com\/v2\/blog\/[a-z0-9-]+\/posts$/.test(url) &&
            new Headers(init?.headers).get('Authorization') === `Bearer ${ACCESS_TOKEN}`) {
          return new Response('{}', { status: 401 });
        }
        return originalFetch(input, init);
      }) as unknown as typeof fetch,
    });
    const casPost = insertPost(orgA, row.id);
    expect(await new JobRunner({
      db, publisher: casPublisher, enabled: false,
      notificationService: new NotificationService(db), credentialsService: credentials,
    }).processClaimed(postRow(casPost))).toBe('failed');
    expect(integrationRow(orgA)!.refreshToken).toBe(patchedCipher);
    expect(oldCipher).not.toBe(patchedCipher);
    expect(calls.filter((c) => c.url === TUMBLR_TOKEN_URL)).toHaveLength(1);
    onRefreshGrant = undefined;

    // Refresh gagal → refreshNeeded=true + post_failed.
    refreshStatus = 500;
    const failPost = insertPost(orgA, row.id);
    expect(await new JobRunner({
      db, publisher: casPublisher, enabled: false,
      notificationService: new NotificationService(db), credentialsService: credentials,
    }).processClaimed(postRow(failPost))).toBe('failed');
    refreshStatus = 200;
    expect(integrationRow(orgA)!.refreshNeeded).toBe(true);
  });
});
