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
import { decryptSecret, encryptSecret } from './lib/encryption';
import { createPinnedEgress } from './lib/oauth2-egress';
import {
  REDDIT_AUTHORIZE_URL,
  REDDIT_CALLBACK_PATH,
  REDDIT_OAUTH_SPEC,
  REDDIT_STATE_KEY_PREFIX,
  REDDIT_STATE_TTL_SECONDS,
  REDDIT_SUBMIT_URL,
  REDDIT_TOKEN_URL,
  REDDIT_USER_INFO_URL,
} from './lib/oauth2-providers';
import type { ResolveImpl } from './lib/safe-fetch';
import { ChannelCredentialsService } from './services/channel-credentials-service';
import { IntegrationService } from './services/integration-service';
import { JobRunner } from './services/job-runner';
import { ProviderPublisher } from './services/provider-publisher';
import { RedditOAuthService } from './services/reddit-oauth-service';
import { RedditPublisher } from './services/reddit-publisher';
import type { DispatchResult } from './services/webhook-dispatch-service';
import { WebhookDispatchService } from './services/webhook-dispatch-service';

const JWT_SECRET = 'pm0001-phase4an-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const CLIENT_ID = 'reddit-client-4an';
const CLIENT_SECRET = 'reddit-secret-4an';
const BASIC_HEADER = `Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}`;
const ACCESS_TOKEN = 'reddit-access-4an';
const REFRESH_TOKEN = 'reddit-refresh-4an';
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
  json: {
    errors: [],
    data: {
      id: 'abc123',
      name: 't3_abc123',
      url: 'https://www.reddit.com/r/penglaris/comments/abc123/judul_test/',
    },
  },
};
let tokenStatus = 200;
let refreshStatus = 200;
let onRefreshGrant: (() => Promise<void>) | undefined;

const fetchImpl = (async (input: any, init?: any) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  const body = typeof init?.body === 'string' ? init.body : '';
  calls.push({ url, method, headers, body });
  const form = new URLSearchParams(body);

  if (url === REDDIT_TOKEN_URL) {
    if (tokenStatus !== 200) return new Response('{}', { status: tokenStatus });
    if (form.get('grant_type') === 'refresh_token') {
      if (onRefreshGrant) await onRefreshGrant();
      if (refreshStatus !== 200) return new Response('{}', { status: refreshStatus });
      return new Response(JSON.stringify({
        access_token: 'reddit-access-baru-4an',
        expires_in: 3600,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN, expires_in: 3600,
      scope: 'read identity submit flair',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url === REDDIT_USER_INFO_URL) {
    return new Response(JSON.stringify({
      id: 't2_user4an', name: 'user4an', icon_img: 'https://reddit.com/avatar.png?width=64',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url === REDDIT_SUBMIT_URL) {
    if (submitRedirect) return new Response('{}', { status: submitStatus, headers: { Location: submitRedirect } });
    if (submitStatus !== 200) return new Response('{}', { status: submitStatus });
    return new Response(JSON.stringify(submitResponse), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response('{}', { status: 404 });
}) as unknown as typeof fetch;

class CapturingDispatcher extends WebhookDispatchService {
  events: Array<{ orgId: string; event: string }> = [];
  override async dispatchEvent(
    orgId: string, event: string, _data: Record<string, unknown>,
  ): Promise<DispatchResult[]> {
    this.events.push({ orgId, event });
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
let credentials: ChannelCredentialsService;
let integrationService: IntegrationService;
let redditOAuth: RedditOAuthService;
let redditPublisher: RedditPublisher;
let runner: JobRunner;
let webhooks: CapturingDispatcher;
const egress = { env: { ...process.env }, fetchImpl, resolveImpl: RESOLVE };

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
    .values({ id: `sub-4an-${orgId}`, organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 10 })
    .run();
}
async function authorize(user: { cookie: string }, orgId: string, configId = configA) {
  const res = await app.request(
    `${REDDIT_CALLBACK_PATH}/authorize?configId=${encodeURIComponent(configId)}`,
    { headers: bearerAuth(user, orgId) },
  );
  return { res, body: await res.json() };
}
async function callback(user: { cookie: string }, orgId: string, code: string, state: string, useCookie = false) {
  return app.request(`${REDDIT_CALLBACK_PATH}/callback`, {
    method: 'POST',
    headers: useCookie ? cookieAuth(user, orgId) : auth(user, orgId),
    body: JSON.stringify({ code, state }),
  });
}
function redditIntegrationRow(orgId = orgA) {
  return db.select().from(integrations)
    .where(and(eq(integrations.organizationId, orgId), eq(integrations.providerIdentifier, 'reddit')))
    .get();
}
function insertPost(integrationId: string, extra: Record<string, unknown> = {}): string {
  const id = `post-4an-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: orgA, integrationId,
    content: 'Isi self-post Reddit', publishDate: new Date(Date.now() - 1000),
    state: 'QUEUE', group: 'g-4an',
    settings: JSON.stringify({ subreddit: 'r/Penglaris', title: 'Judul Test' }),
    ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, orgA)).toBe(true);
  return id;
}
function postRow(id: string) { return db.select().from(posts).where(eq(posts.id, id)).get()!; }
function submitCalls() { return calls.filter((c) => c.url === REDDIT_SUBMIT_URL); }

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = 'https://app.contoh.id';
  delete process.env.FRONTEND_URL;
  process.env.ENCRYPTION_KEY = ENCRYPTION_KEY;
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);

  cache = new SpyCacheStore();
  credentials = new ChannelCredentialsService(db, ENCRYPTION_KEY);
  integrationService = new IntegrationService(db, ENCRYPTION_KEY);
  redditOAuth = new RedditOAuthService({ credentials, integrations: integrationService, cache, ...egress });
  redditPublisher = new RedditPublisher({ db, encryptionKey: ENCRYPTION_KEY, credentialsService: credentials, integrationService, ...egress });
  webhooks = new CapturingDispatcher(db, JWT_SECRET);
  runner = new JobRunner({
    db, enabled: false, notificationService: new (await import('./services/notification-service')).NotificationService(db),
    credentialsService: credentials, webhookDispatcher: webhooks,
    publisher: new ProviderPublisher({ reddit: redditPublisher }),
  });
  app = createApp({
    db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY, cacheStore: cache,
    oauth2Services: [redditOAuth], webhookDispatcher: webhooks,
  });

  ownerA = await register('reddit-owner-a@contoh.id');
  peerA = await register('reddit-peer-a@contoh.id');
  ownerB = await register('reddit-owner-b@contoh.id');
  noPerm = await register('reddit-noperm@contoh.id');
  unpaid = await register('reddit-unpaid@contoh.id');
  superAdmin = await register('reddit-superadmin@contoh.id');
  orgA = await createOrg(ownerA.cookie, 'Org Reddit A');
  orgB = await createOrg(ownerB.cookie, 'Org Reddit B');
  orgC = await createOrg(unpaid.cookie, 'Org Reddit Tanpa Langganan C');
  orgD = await createOrg(superAdmin.cookie, 'Org Reddit SuperAdmin D');
  provisionSubscription(orgA);
  provisionSubscription(orgB);

  const ownerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'owner'), isNull(appRoles.organizationId))).get()!.id;
  const emptyRole = db.insert(appRoles)
    .values({ key: 'reddit-no-channels', name: 'Tanpa Izin Channel', isSystem: false })
    .returning({ id: appRoles.id }).get().id;
  db.insert(userOrganizations).values([
    { userId: peerA.userId, organizationId: orgA, roleId: ownerRole, disabled: false },
    { userId: noPerm.userId, organizationId: orgA, roleId: emptyRole, disabled: false },
  ]).run();
  db.update(users).set({ isSuperAdmin: true }).where(eq(users.id, superAdmin.userId)).run();

  const encryptedClientId = await encryptSecret(CLIENT_ID, ENCRYPTION_KEY);
  const encryptedSecret = await encryptSecret(CLIENT_SECRET, ENCRYPTION_KEY);
  const inserted = db.insert(orgProviderConfigurations).values([
    {
      organizationId: orgA, identifier: 'reddit', name: 'App Reddit A', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: `https://app.contoh.id${REDDIT_CALLBACK_PATH}`,
      scopes: 'read identity submit flair', version: 'v1',
    },
    {
      organizationId: orgA, identifier: 'reddit', name: 'App Reddit Jahat', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: 'https://evil.example/steal', version: 'v1',
    },
    {
      organizationId: orgC, identifier: 'reddit', name: 'App Reddit C', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: `https://app.contoh.id${REDDIT_CALLBACK_PATH}`, version: 'v1',
    },
    {
      organizationId: orgD, identifier: 'reddit', name: 'App Reddit D', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: `https://app.contoh.id${REDDIT_CALLBACK_PATH}`, version: 'v1',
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

describe('Phase 4an — Reddit self-post teks (G1a)', () => {
  test('connect: authorize literal duration=permanent, Basic exchange, state TTL/bind, v2:, replay', async () => {
    calls.length = 0;
    cache.ttls.length = 0;
    const { res, body } = await authorize(ownerA, orgA);
    expect(res.status).toBe(200);
    expect(cache.ttls[cache.ttls.length - 1]).toBe(REDDIT_STATE_TTL_SECONDS);
    const parsed = new URL(body.data.url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(REDDIT_AUTHORIZE_URL);
    expect(parsed.searchParams.get('duration')).toBe('permanent');
    expect(parsed.searchParams.get('scope')).toBe('read identity submit flair');
    expect(parsed.searchParams.get('redirect_uri')).toBe(`https://app.contoh.id${REDDIT_CALLBACK_PATH}`);
    expect(parsed.searchParams.has('code_challenge')).toBe(false);
    const state = parsed.searchParams.get('state')!;
    expect(state).toMatch(/^[a-f0-9]{32}$/);
    expect(await cache.get(`${REDDIT_STATE_KEY_PREFIX}${state}`)).toMatchObject({
      orgId: orgA, userId: ownerA.userId, providerConfigId: configA,
    });

    const cb = await callback(ownerA, orgA, 'kode-reddit-4an', state);
    expect(cb.status).toBe(201);
    const cbBody = await cb.json();
    expect(cbBody.data.integration).toMatchObject({ internalId: 't2_user4an', name: 'user4an', profile: 'user4an' });
    expect(cbBody.data.integration).not.toHaveProperty('token');
    expect(JSON.stringify(cbBody)).not.toContain(CLIENT_SECRET);
    expect(JSON.stringify(cbBody)).not.toContain(BASIC_HEADER);
    expect(JSON.stringify(cbBody)).not.toContain(ACCESS_TOKEN);
    expect(JSON.stringify(cbBody)).not.toContain(state);
    const row = redditIntegrationRow()!;
    expect(row.token.startsWith('v2:')).toBe(true);
    expect(row.refreshToken?.startsWith('v2:')).toBe(true);
    await expect(decryptSecret(row.token, ENCRYPTION_KEY)).resolves.toBe(ACCESS_TOKEN);
    expect(calls.map((c) => c.url)).toEqual([REDDIT_TOKEN_URL, REDDIT_USER_INFO_URL]);
    expect(calls[0].headers.authorization).toBe(BASIC_HEADER);
    expect(calls[0].body).not.toContain('client_secret');
    expect(new URLSearchParams(calls[0].body).get('grant_type')).toBe('authorization_code');
    expect(calls[1].headers.authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(calls[1].headers['user-agent']).toBeUndefined();

    const before = calls.length;
    expect((await callback(ownerA, orgA, 'kode', state)).status).toBe(400);
    expect((await callback(peerA, orgA, 'kode', state)).status).toBe(400);
    const { body: auth2 } = await authorize(ownerA, orgA);
    const state2 = new URL(auth2.data.url).searchParams.get('state')!;
    expect((await callback(peerA, orgA, 'kode', state2)).status).toBe(403);
    expect((await callback(ownerB, orgB, 'kode', state2)).status).toBe(403);
    expect(calls.length).toBe(before);
  });

  test('gate penuh authorize+callback: 401/403/402/CSRF/409/400', async () => {
    calls.length = 0;
    const { body } = await authorize(ownerA, orgA);
    const state = new URL(body.data.url).searchParams.get('state')!;
    expect((await app.request(`${REDDIT_CALLBACK_PATH}/authorize?configId=${configA}`)).status).toBe(401);
    expect((await app.request(`${REDDIT_CALLBACK_PATH}/callback`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'c', state }),
    })).status).toBe(401);
    expect((await authorize(noPerm, orgA)).res.status).toBe(403);
    expect((await callback(noPerm, orgA, 'c', state)).status).toBe(403);
    expect((await authorize(unpaid, orgC)).res.status).toBe(402);
    expect((await callback(unpaid, orgC, 'c', state)).status).toBe(402);
    expect((await callback(superAdmin, orgD, 'c', state)).status).toBe(402);
    expect((await app.request(`${REDDIT_CALLBACK_PATH}/callback`, {
      method: 'POST', headers: cookieAuth(ownerA, orgA, false),
      body: JSON.stringify({ code: 'c', state }),
    })).status).toBe(403);
    expect((await app.request(`${REDDIT_CALLBACK_PATH}/authorize?configId=${configA}`, {
      headers: cookieAuth(ownerA, orgA),
    })).status).toBe(200);
    expect((await authorize(ownerA, orgA, 'tidak-ada')).res.status).toBe(409);
    expect((await authorize(ownerA, orgA, configBad)).res.status).toBe(409);
    expect((await app.request(`${REDDIT_CALLBACK_PATH}/authorize?extra=1`, {
      headers: bearerAuth(ownerA, orgA),
    })).status).toBe(400);
    expect((await app.request(`${REDDIT_CALLBACK_PATH}/callback`, {
      method: 'POST', headers: auth(ownerA, orgA),
      body: JSON.stringify({ code: 'c', state, extra: 1 }),
    })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  test('submit self-post sukses: id+URL nyata dari respons → PUBLISHED atomik', async () => {
    const row = redditIntegrationRow()!;
    calls.length = 0;
    webhooks.events.length = 0;
    const id = insertPost(row.id, {
      content: '  Isi self post  ',
      settings: JSON.stringify({ subreddit: '/r/Penglaris', title: 'Judul Asli' }),
    });
    expect(await runner.processClaimed(postRow(id))).toBe('published');
    expect(postRow(id)).toMatchObject({
      state: 'PUBLISHED',
      releaseURL: 'https://www.reddit.com/r/penglaris/comments/abc123/judul_test/',
      releaseId: 'abc123',
    });
    expect(webhooks.events.map((e) => e.event)).toEqual(['post.published']);
    expect(submitCalls()).toHaveLength(1);
    expect(submitCalls()[0].headers.authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(new URLSearchParams(submitCalls()[0].body).get('api_type')).toBe('json');
    expect(new URLSearchParams(submitCalls()[0].body).get('kind')).toBe('self');
    expect(new URLSearchParams(submitCalls()[0].body).get('sr')).toBe('penglaris');
    expect(new URLSearchParams(submitCalls()[0].body).get('title')).toBe('Judul Asli');
    expect(new URLSearchParams(submitCalls()[0].body).get('text')).toBe('Isi self post');
    expect(calls.every((c) => c.url.startsWith('https://www.reddit.com/') || c.url.startsWith('https://oauth.reddit.com/'))).toBe(true);
  });

  test('bukti-id: tanpa id / errors array / URL bukan dari id → ERROR, tidak pernah PUBLISHED', async () => {
    const row = redditIntegrationRow()!;
    const fixtures: unknown[] = [
      { json: { errors: [], data: { url: 'https://www.reddit.com/r/penglaris/comments/abc123/x/' } } },
      { json: { errors: [['SUBREDDIT_NOTALLOWED', 'field', 'no']], data: { id: 'abc123', url: 'https://www.reddit.com/r/penglaris/comments/abc123/x/' } } },
      { json: { errors: [], data: { id: 'abc123', url: 'https://evil.example/r/penglaris/comments/abc123/x/' } } },
      { json: { errors: [], data: { id: 'abc123', url: 'https://www.reddit.com/r/penglaris/' } } },
      { json: { errors: [], data: { id: '', url: 'https://www.reddit.com/r/penglaris/comments/abc123/x/' } } },
      { json: { errors: [] } },
    ];
    for (const fixture of fixtures) {
      submitResponse = fixture;
      const p = insertPost(row.id);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
    }
    submitResponse = {
      json: { errors: [], data: { id: 'abc123', url: 'https://www.reddit.com/r/penglaris/comments/abc123/judul_test/' } },
    };
    // WebSocket fallback (legacy :324-345) tidak diport: tanpa json.data.id = ERROR.
    submitStatus = 500;
    calls.length = 0;
    const serverError = insertPost(row.id);
    expect(await runner.processClaimed(postRow(serverError))).toBe('failed');
    expect(submitCalls()).toHaveLength(1); // tanpa retry 5xx
    submitStatus = 200;
  });

  test('sr tak valid / media / link / settings asing → ERROR 0 egress', async () => {
    const row = redditIntegrationRow()!;
    calls.length = 0;
    const badExtras: Record<string, unknown>[] = [
      { settings: JSON.stringify({ subreddit: 'bad/sr', title: 'Judul' }) },
      { settings: JSON.stringify({ subreddit: 'ab', title: 'Judul' }) },
      { settings: JSON.stringify({ subreddit: ['a', 'b'], title: 'Judul' }) },
      { settings: JSON.stringify({ subreddit: 'penglaris' }) },
      { settings: JSON.stringify({ subreddit: 'penglaris', title: 'Judul', kind: 'link' }) },
      { settings: JSON.stringify({ subreddit: 'penglaris', title: 'Judul', media: [{ path: 'x' }] }) },
      { settings: JSON.stringify({ subreddit: 'penglaris', title: 'Judul', url: 'https://evil.example' }) },
      { image: '["foto"]' },
      { content: 'x'.repeat(10_001) },
    ];
    for (const extra of badExtras) {
      const p = insertPost(row.id, extra);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
    }
    expect(calls).toHaveLength(0);
  });

  test('allowlist host asing 0 hit + 3xx no-follow publish', async () => {
    const row = redditIntegrationRow()!;
    const pinned = createPinnedEgress({
      identifier: 'reddit',
      allowedUrls: [REDDIT_TOKEN_URL, REDDIT_SUBMIT_URL, REDDIT_USER_INFO_URL],
      authResponseMaxBytes: 64 * 1024, publishResponseMaxBytes: 2 * 1024 * 1024,
    }, egress);
    calls.length = 0;
    await expect(pinned.jsonFetch('https://api.reddit.com/api/submit', { method: 'POST', body: 'x' }))
      .rejects.toThrow(/invalid reddit endpoint/);
    expect(calls).toHaveLength(0);

    for (const status of [301, 302, 303, 307, 308]) {
      calls.length = 0;
      submitStatus = status;
      submitRedirect = 'https://oauth.reddit.com/api/submit-second';
      const p = insertPost(row.id);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(submitCalls()).toHaveLength(1);
      expect(calls.some((c) => c.url.includes('submit-second'))).toBe(false);
    }
    submitStatus = 200;
    submitRedirect = undefined;
  });

  test('refresh race paralel → satu grant, Basic header, CAS ciphertext', async () => {
    const row = redditIntegrationRow()!;
    db.update(integrations).set({
      token: await encryptSecret(ACCESS_TOKEN, ENCRYPTION_KEY),
      refreshToken: await encryptSecret(REFRESH_TOKEN, ENCRYPTION_KEY),
      refreshNeeded: false, disabled: false,
    }).where(eq(integrations.id, row.id)).run();
    calls.length = 0;
    let refreshes = 0;
    onRefreshGrant = async () => { refreshes++; };
    const submitImpl = (async (input: any, init?: any) => {
      const auth = new Headers(init?.headers).get('Authorization');
      if (String(input) === REDDIT_SUBMIT_URL && auth === `Bearer ${ACCESS_TOKEN}`) {
        calls.push({ url: String(input), method: 'POST', headers: {}, body: String(init?.body ?? '') });
        return new Response('{}', { status: 401 });
      }
      return fetchImpl(input, init);
    }) as unknown as typeof fetch;
    const racePublisher = new RedditPublisher({
      db, encryptionKey: ENCRYPTION_KEY, credentialsService: credentials, integrationService,
      env: egress.env, resolveImpl: RESOLVE, fetchImpl: submitImpl,
    });
    const raceRunner = new JobRunner({ db, enabled: false, publisher: racePublisher });
    const p1 = insertPost(row.id);
    const p2 = insertPost(row.id);
    await Promise.all([raceRunner.processClaimed(postRow(p1)), raceRunner.processClaimed(postRow(p2))]);
    onRefreshGrant = undefined;
    expect(refreshes).toBe(1);
    const tokenCalls = calls.filter((c) => c.url === REDDIT_TOKEN_URL);
    expect(tokenCalls).toHaveLength(1);
    expect(tokenCalls[0].headers.authorization).toBe(BASIC_HEADER);
    expect(new URLSearchParams(tokenCalls[0].body).get('grant_type')).toBe('refresh_token');
    expect(postRow(p1).state).toBe('PUBLISHED');
    expect(postRow(p2).state).toBe('PUBLISHED');
    expect(submitCalls().filter((c) => c.headers.authorization === 'Bearer reddit-access-baru-4an')).toHaveLength(2);
    const rotated = redditIntegrationRow()!;
    await expect(decryptSecret(rotated.token, ENCRYPTION_KEY)).resolves.toBe('reddit-access-baru-4an');
    expect(rotated.refreshNeeded).toBe(false);
  });

  test('BYO tanpa env fallback + Basic header/errors tidak bocor ke log', async () => {
    const prev = process.env.REDDIT_CLIENT_ID;
    process.env.REDDIT_CLIENT_ID = CLIENT_ID;
    try {
      expect((await authorize(ownerA, orgA, 'tidak-ada')).res.status).toBe(409);
    } finally {
      if (prev === undefined) delete process.env.REDDIT_CLIENT_ID;
      else process.env.REDDIT_CLIENT_ID = prev;
    }
    const row = redditIntegrationRow()!;
    tokenStatus = 500;
    submitStatus = 500;
    const captured: string[] = [];
    const original = console.error;
    console.error = (...args: any[]) => { captured.push(args.join(' ')); };
    try {
      const { body } = await authorize(ownerA, orgA);
      const state = new URL(body.data.url).searchParams.get('state')!;
      expect((await callback(ownerA, orgA, 'kode-log-4an', state)).status).toBe(502);
      const p = insertPost(row.id);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
    } finally {
      console.error = original;
      tokenStatus = 200;
      submitStatus = 200;
    }
    const joined = captured.join('\n');
    for (const secret of [CLIENT_SECRET, BASIC_HEADER, ACCESS_TOKEN, REFRESH_TOKEN, 'kode-log-4an', REDDIT_TOKEN_URL]) {
      expect(joined).not.toContain(secret);
    }
  });
});
