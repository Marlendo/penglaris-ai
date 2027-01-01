import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { InMemoryCacheStore, type CacheStore } from '@penglaris/domain';
import {
  applyMigrations,
  appRoles,
  createLocalDb,
  integrations,
  orgProviderConfigurations,
  organizations,
  posts,
  seedRbacCatalog,
  subscriptions,
  userOrganizations,
  users,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { decryptSecret, encryptSecret } from './lib/encryption';
import {
  FACEBOOK_ACCOUNTS_URL,
  FACEBOOK_ACCOUNTS_URL_PATTERN,
  FACEBOOK_CALLBACK_PATH,
  FACEBOOK_CONFIG_ID_PARAM,
  FACEBOOK_FEED_URL_PATTERN,
  FACEBOOK_INTERMEDIATE_KEY_PREFIX,
  FACEBOOK_MAX_LIST_DEPTH,
  FACEBOOK_MAX_MESSAGE_CHARS,
  FACEBOOK_PAGE_ID_PATTERN,
  FACEBOOK_SCOPES,
  FACEBOOK_TOKEN_URL,
  FACEBOOK_TWO_STEP_SPEC,
  createFacebookAssetEgress,
} from './lib/facebook-two-step';
import { safeFetch, type ResolveImpl, type SafeFetchError } from './lib/safe-fetch';
import { ChannelCredentialsService } from './services/channel-credentials-service';
import { IntegrationService } from './services/integration-service';
import { FacebookPublisher } from './services/facebook-publisher';
import { JobRunner } from './services/job-runner';
import { NotificationService } from './services/notification-service';
import { ProviderPublisher } from './services/provider-publisher';
import { TwoStepOAuth2Service } from './services/two-step-connect-service';
import type { DispatchResult } from './services/webhook-dispatch-service';
import { WebhookDispatchService } from './services/webhook-dispatch-service';

const JWT_SECRET = 'pm0001-phase4au-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const CLIENT_ID = 'fb-app-id-4au';
const CLIENT_SECRET = 'fb-app-secret-4au';
const CONFIG_ID = 'fb-bfb-config-4au';
const USER_TOKEN = 'fb-long-lived-user-token-4au';
const SHORT_TOKEN = 'fb-short-lived-user-token-4au';
const PAGE_A = '123456789012345';
const PAGE_B = '987654321098765';
const PAGE_OTHER = '555555555555555';
const PAGE_TOKEN_A = 'fb-page-token-A-4au';
const PAGE_TOKEN_B = 'fb-page-token-B-4au';
const POST_NUMERIC = '101599999999999';
const GRAPH_POST_ID = `${PAGE_A}_${POST_NUMERIC}`;
const RELEASE_URL = `https://www.facebook.com/${PAGE_A}/posts/${POST_NUMERIC}`;
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}
const calls: Call[] = [];
let accountsResponses: unknown[] = [];
let shortTokenResponse: unknown = { access_token: SHORT_TOKEN };
let longTokenResponse: unknown = { access_token: USER_TOKEN, expires_in: 5_100_000 };
let feedStatus = 200;
let feedRedirect: string | undefined;
let feedResponse: unknown = { id: GRAPH_POST_ID, permalink_url: 'https://evil.example/forged' };

const fetchImpl = (async (input: any, init?: any) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  const body = typeof init?.body === 'string' ? init.body : '';
  calls.push({ url, method, headers, body });
  if (url === FACEBOOK_TOKEN_URL && method === 'POST') {
    const form = new URLSearchParams(body);
    const json = form.get('grant_type') === 'fb_exchange_token'
      ? longTokenResponse
      : shortTokenResponse;
    return new Response(JSON.stringify(json), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url.startsWith(FACEBOOK_ACCOUNTS_URL)) {
    // Grafik nyata mengembalikan daftar yang sama pada tiap sesi; harness
    // mengulang halaman terakhir bila antrean habis (cursor sama → stop).
    const response = accountsResponses.length > 1
      ? accountsResponses.shift()
      : accountsResponses[0] ?? { data: [] };
    return new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (FACEBOOK_FEED_URL_PATTERN.test(url)) {
    if (feedRedirect) return new Response('{}', { status: feedStatus, headers: { Location: feedRedirect } });
    if (feedStatus !== 200) return new Response('{}', { status: feedStatus });
    return new Response(JSON.stringify(feedResponse), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return new Response('{}', { status: 404 });
}) as unknown as typeof fetch;

function accountsPage(pages: unknown[], cursor?: string, next?: string) {
  return {
    data: pages,
    ...(cursor || next ? {
      paging: {
        ...(cursor ? { cursors: { after: cursor } } : {}),
        ...(next ? { next } : {}),
      },
    } : {}),
  };
}
function standardPage(id: string, name: string, token: string, picture = 'https://cdn.example/p.png') {
  return {
    id, name, access_token: token, username: `page${id.slice(-3)}`,
    picture: { data: { url: picture } },
    extraneous_secret: 'jangan-dibaca',
  };
}
function resetFixtures() {
  calls.length = 0;
  shortTokenResponse = { access_token: SHORT_TOKEN };
  longTokenResponse = { access_token: USER_TOKEN, expires_in: 5_100_000 };
  accountsResponses = [accountsPage([
    standardPage(PAGE_A, 'Halaman A', PAGE_TOKEN_A),
    standardPage('999999999999999', 'Tanpa Token', undefined as any),
    { id: PAGE_B, name: 'Halaman B', access_token: PAGE_TOKEN_B, picture: { data: { url: 'http://insecure.example/p.png' } } },
  ])];
  feedStatus = 200;
  feedRedirect = undefined;
  feedResponse = { id: GRAPH_POST_ID, permalink_url: 'https://evil.example/forged' };
}

class SpyCacheStore implements CacheStore {
  readonly ttls: number[] = [];
  readonly entries = new Map<string, unknown>();
  constructor(private readonly inner = new InMemoryCacheStore()) {}
  async get<T>(key: string): Promise<T | null> {
    return (await this.inner.get<T>(key)) ?? (this.entries.get(key) as T | null) ?? null;
  }
  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    this.ttls.push(ttlSeconds ?? -1);
    this.entries.set(key, value);
    await this.inner.set(key, value, ttlSeconds);
  }
  async delete(key: string): Promise<boolean> {
    this.entries.delete(key);
    return this.inner.delete(key);
  }
}
class CapturingDispatcher extends WebhookDispatchService {
  events: Array<{ orgId: string; event: string }> = [];
  override async dispatchEvent(
    orgId: string, event: string, _data: Record<string, unknown>,
  ): Promise<DispatchResult[]> {
    this.events.push({ orgId, event });
    return [];
  }
}

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;
let cache: SpyCacheStore;
let service: TwoStepOAuth2Service;
let publisher: FacebookPublisher;
let runner: JobRunner;
let webhooks: CapturingDispatcher;
let orgA: string;
let orgUnpaid: string;
let configA: string;
let ownerA: { cookie: string; userId: string };
let peerA: { cookie: string; userId: string };
let noPerm: { cookie: string; userId: string };
let unpaid: { cookie: string; userId: string };
const egress = { env: { ...process.env }, fetchImpl, resolveImpl: RESOLVE };

const prevBaseUrl = process.env.PUBLIC_BASE_URL;
const prevFrontendUrl = process.env.FRONTEND_URL;
const prevEncKey = process.env.ENCRYPTION_KEY;
const prevAppId = process.env.FACEBOOK_APP_ID;
const prevAppSecret = process.env.FACEBOOK_APP_SECRET;
const prevFbConfig = process.env.FACEBOOK_CONFIG_ID;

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
function auth(user: { cookie: string }, orgId: string, withCsrf = true) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessFromCookie(user.cookie)}`,
    'X-Org-Id': orgId,
    ...(withCsrf ? { 'x-csrf-token': csrfFromCookie(user.cookie) } : {}),
  };
}
function cookieAuth(user: { cookie: string }, orgId: string, withCsrf = true) {
  return {
    'Content-Type': 'application/json',
    Cookie: user.cookie, 'X-Org-Id': orgId,
    ...(withCsrf ? { 'x-csrf-token': csrfFromCookie(user.cookie) } : {}),
  };
}
function getAuthorize(user: { cookie: string }, orgId: string, configId = configA) {
  return app.request(`${FACEBOOK_CALLBACK_PATH}/authorize?configId=${configId}`, {
    headers: auth(user, orgId, false),
  });
}
function postCallback(user: { cookie: string }, orgId: string, body: Record<string, unknown>) {
  return app.request(`${FACEBOOK_CALLBACK_PATH}/callback`, {
    method: 'POST', headers: auth(user, orgId), body: JSON.stringify(body),
  });
}
function postSelect(user: { cookie: string }, orgId: string, body: Record<string, unknown>) {
  return app.request(`${FACEBOOK_CALLBACK_PATH}/select`, {
    method: 'POST', headers: auth(user, orgId), body: JSON.stringify(body),
  });
}
async function connectFlow(user: { cookie: string }, orgId: string, pageId = PAGE_A) {
  const a = await getAuthorize(user, orgId);
  expect(a.status).toBe(200);
  const state = new URL((await a.json()).data.url).searchParams.get('state')!;
  const cb = await postCallback(user, orgId, { code: 'fb-oauth-code-4au', state });
  expect(cb.status).toBe(200);
  const { intermediateState } = (await cb.json()).data;
  const sel = await postSelect(user, orgId, { state: intermediateState, pageId });
  const body = await sel.json();
  return { state, cb, intermediateState, sel, body, integrationId: body.data?.integration?.id as string | undefined };
}
function integrationRows() {
  return db.select().from(integrations)
    .where(and(eq(integrations.organizationId, orgA), eq(integrations.providerIdentifier, 'facebook')))
    .all();
}
function insertPost(integrationId: string, extra: Record<string, unknown> = {}): string {
  const id = `post-4au-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: orgA, integrationId,
    content: 'Halo dari halaman Facebook Penglaris AI',
    publishDate: new Date(Date.now() - 1000), state: 'QUEUE', group: 'g-4au',
    ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, orgA)).toBe(true);
  return id;
}
function postRow(id: string) { return db.select().from(posts).where(eq(posts.id, id)).get()!; }
function feedCalls() { return calls.filter((c) => FACEBOOK_FEED_URL_PATTERN.test(c.url)); }

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = 'https://app.contoh.id';
  delete process.env.FRONTEND_URL;
  process.env.ENCRYPTION_KEY = ENCRYPTION_KEY;
  process.env.FACEBOOK_APP_ID = 'env-fb-app-id-4au';
  process.env.FACEBOOK_APP_SECRET = 'env-fb-app-secret-4au';

  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);

  cache = new SpyCacheStore();
  const integrationService = new IntegrationService(db, ENCRYPTION_KEY);
  const credentialsService = new ChannelCredentialsService(db, ENCRYPTION_KEY);
  service = new TwoStepOAuth2Service({
    spec: FACEBOOK_TWO_STEP_SPEC,
    credentials: credentialsService, integrations: integrationService,
    cache, egress: createFacebookAssetEgress(egress), encryptionKey: ENCRYPTION_KEY,
  });
  publisher = new FacebookPublisher({ db, encryptionKey: ENCRYPTION_KEY, ...egress });
  webhooks = new CapturingDispatcher(db, JWT_SECRET);
  runner = new JobRunner({
    db, enabled: false, notificationService: new NotificationService(db),
    webhookDispatcher: webhooks, publisher: new ProviderPublisher({ facebook: publisher }),
  });
  app = createApp({
    db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY,
    cacheStore: cache, facebookConnectService: service, webhookDispatcher: webhooks,
  });

  ownerA = await register('fb-owner-a@contoh.id');
  peerA = await register('fb-peer-a@contoh.id');
  noPerm = await register('fb-noperm-a@contoh.id');
  unpaid = await register('fb-unpaid-a@contoh.id');
  orgA = await createOrg(ownerA.cookie, 'Org Facebook 4au');
  orgUnpaid = await createOrg(unpaid.cookie, 'Org Facebook Tanpa Langganan');
  db.insert(subscriptions)
    .values({ id: 'sub-4au-a', organizationId: orgA, subscriptionTier: 'PRO', totalChannels: 10 })
    .run();

  const ownerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'owner'), isNull(appRoles.organizationId))).get()!.id;
  const emptyRole = db.insert(appRoles)
    .values({ key: 'fb-no-channels', name: 'Tanpa Izin Channel', isSystem: false })
    .returning({ id: appRoles.id }).get().id;
  db.insert(userOrganizations).values([
    { userId: peerA.userId, organizationId: orgA, roleId: ownerRole, disabled: false },
    { userId: noPerm.userId, organizationId: orgA, roleId: emptyRole, disabled: false },
  ]).run();
  // Super-admin tanpa subscription tetap kena 402 di ketiga endpoint (T1).
  db.update(users).set({ isSuperAdmin: true }).where(eq(users.id, unpaid.userId)).run();

  configA = db.insert(orgProviderConfigurations).values({
    organizationId: orgA, identifier: 'facebook', name: 'Meta App BYO 4au', enabled: true,
    clientId: await encryptSecret(CLIENT_ID, ENCRYPTION_KEY),
    clientSecret: await encryptSecret(CLIENT_SECRET, ENCRYPTION_KEY),
    additionalConfig: await encryptSecret(JSON.stringify({ configId: CONFIG_ID }), ENCRYPTION_KEY),
    redirectUri: `https://app.contoh.id${FACEBOOK_CALLBACK_PATH}`,
    scopes: FACEBOOK_SCOPES.join(','), version: 'v1',
  }).returning({ id: orgProviderConfigurations.id }).get().id;

  resetFixtures();
});

afterAll(() => {
  local.close();
  if (prevBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL; else process.env.PUBLIC_BASE_URL = prevBaseUrl;
  if (prevFrontendUrl === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = prevFrontendUrl;
  if (prevEncKey === undefined) delete process.env.ENCRYPTION_KEY; else process.env.ENCRYPTION_KEY = prevEncKey;
  if (prevAppId === undefined) delete process.env.FACEBOOK_APP_ID; else process.env.FACEBOOK_APP_ID = prevAppId;
  if (prevAppSecret === undefined) delete process.env.FACEBOOK_APP_SECRET; else process.env.FACEBOOK_APP_SECRET = prevAppSecret;
  if (prevFbConfig === undefined) delete process.env.FACEBOOK_CONFIG_ID; else process.env.FACEBOOK_CONFIG_ID = prevFbConfig;
});

describe('Phase 4au — Facebook dua-langkah cache-only (T1–T14)', () => {
  test('T1: matriks gate 401/403/402/CSRF di authorize, callback, dan select', async () => {
    resetFixtures();
    expect((await getAuthorize(ownerA, orgA)).status).toBe(200);
    expect((await app.request(`${FACEBOOK_CALLBACK_PATH}/authorize?configId=${configA}`)).status).toBe(401);
    expect((await app.request(`${FACEBOOK_CALLBACK_PATH}/callback`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'x', state: 'a'.repeat(32) }),
    })).status).toBe(401);
    expect((await app.request(`${FACEBOOK_CALLBACK_PATH}/select`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: 'a'.repeat(32), pageId: PAGE_A }),
    })).status).toBe(401);
    expect((await getAuthorize(noPerm, orgA)).status).toBe(403);
    expect((await getAuthorize(noPerm, orgUnpaid)).status).toBe(403); // RBAC mendahului billing
    expect((await getAuthorize(unpaid, orgUnpaid)).status).toBe(402); // super-admin tanpa subscription
    expect((await postCallback(unpaid, orgUnpaid, { code: 'x', state: 'a'.repeat(32) })).status).toBe(402);
    expect((await postSelect(unpaid, orgUnpaid, { state: 'a'.repeat(32), pageId: PAGE_A })).status).toBe(402);
    const noCsrfCb = await app.request(`${FACEBOOK_CALLBACK_PATH}/callback`, {
      method: 'POST', headers: cookieAuth(ownerA, orgA, false),
      body: JSON.stringify({ code: 'x', state: 'a'.repeat(32) }),
    });
    const noCsrfSel = await app.request(`${FACEBOOK_CALLBACK_PATH}/select`, {
      method: 'POST', headers: cookieAuth(ownerA, orgA, false),
      body: JSON.stringify({ state: 'a'.repeat(32), pageId: PAGE_A }),
    });
    expect([401, 403]).toContain(noCsrfCb.status);
    expect([401, 403]).toContain(noCsrfSel.status);
    expect(calls).toHaveLength(0);
  });

  test('T2/T3/T5/T6/T7/T8/T9/T11: alur penuh, cache ciphertext v2:, nol baris sebelum select, callback tanpa token, FBfB config_id, BYO', async () => {
    resetFixtures();
    cache.entries.clear();
    cache.ttls.length = 0;
    expect(db.select({ n: sql<number>`count(*)` }).from(integrations).where(
      and(eq(integrations.organizationId, orgA), eq(integrations.providerIdentifier, 'facebook')),
    ).get()!.n).toBe(0);

    const a = await getAuthorize(ownerA, orgA);
    expect(a.status).toBe(200);
    const authUrl = new URL((await a.json()).data.url);
    expect(authUrl.origin + authUrl.pathname).toBe('https://www.facebook.com/v20.0/dialog/oauth');
    expect(authUrl.searchParams.get(FACEBOOK_CONFIG_ID_PARAM)).toBe(CONFIG_ID);
    expect(authUrl.searchParams.get('scope')).toBeNull();
    expect(authUrl.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(authUrl.searchParams.get('redirect_uri')).toBe(`https://app.contoh.id${FACEBOOK_CALLBACK_PATH}`);
    expect(cache.ttls[cache.ttls.length - 1]).toBe(3600);

    const oauthState = authUrl.searchParams.get('state')!;
    const cb = await postCallback(ownerA, orgA, { code: 'fb-kode-4au', state: oauthState });
    expect(cb.status).toBe(200);
    const cbBody = await cb.json();
    expect(Object.keys(cbBody.data).sort()).toEqual(['intermediateState', 'pages']);
    expect(cbBody.data.pages).toEqual([
      { id: PAGE_A, name: 'Halaman A', picture: 'https://cdn.example/p.png' },
      { id: PAGE_B, name: 'Halaman B' },
    ]);
    const cbText = JSON.stringify(cbBody);
    for (const secret of [USER_TOKEN, SHORT_TOKEN, PAGE_TOKEN_A, PAGE_TOKEN_B, CLIENT_SECRET]) {
      expect(cbText).not.toContain(secret);
    }
    const intermediate = cbBody.data.intermediateState as string;
    expect(intermediate).toMatch(/^[a-f0-9]{32}$/);
    expect(intermediate).not.toBe(oauthState);
    expect(cache.ttls[cache.ttls.length - 1]).toBe(3600);
    const stored = cache.entries.get(`${FACEBOOK_INTERMEDIATE_KEY_PREFIX}${intermediate}`) as any;
    expect(stored).toMatchObject({
      orgId: orgA, userId: ownerA.userId, providerConfigId: configA, identifier: 'facebook',
    });
    expect(stored.tokenCiphertext.startsWith('v2:')).toBe(true);
    expect(stored.tokenCiphertext).not.toContain(USER_TOKEN);
    await expect(decryptSecret(stored.tokenCiphertext, ENCRYPTION_KEY)).resolves.toBe(USER_TOKEN);
    expect(Object.keys(stored).sort()).toEqual([
      'createdAt', 'identifier', 'orgId', 'providerConfigId', 'tokenCiphertext', 'userId',
    ]);

    // T2/T8: antara callback dan /select TIDAK ada baris facebook baru di DB.
    expect(db.select({ n: sql<number>`count(*)` }).from(integrations).where(
      and(eq(integrations.organizationId, orgA), eq(integrations.providerIdentifier, 'facebook')),
    ).get()!.n).toBe(0);

    // T9: exchange dua tahap POST form + satu me/accounts; tanpa secret/token di query.
    expect(calls).toHaveLength(3);
    expect(calls[0].url).toBe(FACEBOOK_TOKEN_URL);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).not.toContain(CLIENT_SECRET);
    expect(calls[0].url).not.toContain('fb-kode-4au');
    expect(new URLSearchParams(calls[0].body).get('client_secret')).toBe(CLIENT_SECRET);
    expect(new URLSearchParams(calls[0].body).get('code')).toBe('fb-kode-4au');
    expect(new URLSearchParams(calls[1].body).get('grant_type')).toBe('fb_exchange_token');
    expect(new URLSearchParams(calls[1].body).get('fb_exchange_token')).toBe(SHORT_TOKEN);
    expect(calls[2].url.startsWith(FACEBOOK_ACCOUNTS_URL)).toBe(true);
    expect(calls[2].headers.authorization).toBe(`Bearer ${USER_TOKEN}`);
    expect(calls[2].url).not.toContain('evil.example');

    const sel = await postSelect(ownerA, orgA, { state: intermediate, pageId: PAGE_A });
    expect(sel.status).toBe(201);
    const selBody = await sel.json();
    expect(selBody.data.integration.internalId).toBe(PAGE_A);
    expect(selBody.data.integration).not.toHaveProperty('token');
    expect(JSON.stringify(selBody)).not.toContain(PAGE_TOKEN_A);
    expect(JSON.stringify(selBody)).not.toContain(USER_TOKEN);
    const row = db.select().from(integrations).where(eq(integrations.id, selBody.data.integration.id)).get()!;
    expect(row.token.startsWith('v2:')).toBe(true);
    await expect(decryptSecret(row.token, ENCRYPTION_KEY)).resolves.toBe(PAGE_TOKEN_A);
    expect(row.inBetweenSteps).toBe(false);
    expect(row.disabled).toBe(false);
    expect(row.refreshToken).toBeNull();
    expect(row.tokenExpiration).toBeNull();
    expect(row.providerConfigId).toBe(configA);
    expect(cache.entries.has(`${FACEBOOK_INTERMEDIATE_KEY_PREFIX}${intermediate}`)).toBe(false);

    // T5: /select mengambil me/accounts segar lagi, dengan Bearer user token.
    const fresh = calls.filter((c) => c.url.startsWith(FACEBOOK_ACCOUNTS_URL));
    expect(fresh.length).toBeGreaterThanOrEqual(2);
    expect(fresh[fresh.length - 1].headers.authorization).toBe(`Bearer ${USER_TOKEN}`);

    const got = await app.request(`/integrations/${row.id}`, { headers: auth(ownerA, orgA) });
    expect(JSON.stringify(await got.json())).not.toContain(PAGE_TOKEN_A);
    expect(FACEBOOK_PAGE_ID_PATTERN.test(PAGE_A)).toBe(true);
    expect(FACEBOOK_ACCOUNTS_URL_PATTERN.test(FACEBOOK_ACCOUNTS_URL)).toBe(true);
  });

  test('T3: delete-gate dua sisi — callback replay 400, select paralel 200/400, kedaluwarsa TTL 0 hit', async () => {
    resetFixtures();
    const a = await getAuthorize(ownerA, orgA);
    const oauthState = new URL((await a.json()).data.url).searchParams.get('state')!;
    expect((await postCallback(peerA, orgA, { code: 'x', state: oauthState })).status).toBe(403);
    const [c1, c2] = await Promise.all([
      postCallback(ownerA, orgA, { code: 'x', state: oauthState }),
      postCallback(ownerA, orgA, { code: 'x', state: oauthState }),
    ]);
    expect([c1.status, c2.status].sort()).toEqual([200, 400]);
    const intermediate = (c1.status === 200 ? await c1.json() : await c2.json()).data.intermediateState as string;

    const [s1, s2] = await Promise.all([
      postSelect(ownerA, orgA, { state: intermediate, pageId: PAGE_A }),
      postSelect(ownerA, orgA, { state: intermediate, pageId: PAGE_B }),
    ]);
    expect([s1.status, s2.status].sort()).toEqual([200, 400]);
    expect((await postSelect(ownerA, orgA, { state: intermediate, pageId: PAGE_A })).status).toBe(400);

    // Kedaluwarsa intermediate: TTL pendek di test → 400 dengan 0 panggilan Graph tambahan.
    const a2 = await getAuthorize(ownerA, orgA);
    const st2 = new URL((await a2.json()).data.url).searchParams.get('state')!;
    const cb2 = await postCallback(ownerA, orgA, { code: 'x', state: st2 });
    const inter2 = (await cb2.json()).data.intermediateState as string;
    const key = `${FACEBOOK_INTERMEDIATE_KEY_PREFIX}${inter2}`;
    const payload = cache.entries.get(key);
    await cache.set(key, payload, 0.001);
    await new Promise((r) => setTimeout(r, 10));
    const before = calls.length;
    expect((await postSelect(ownerA, orgA, { state: inter2, pageId: PAGE_A })).status).toBe(400);
    expect(calls.length).toBe(before);
  });

  test('T4: body /select strict — field token/integration/org → 400, 0 Graph, 0 baris DB', async () => {
    resetFixtures();
    const { intermediateState } = await connectFlow(ownerA, orgA, PAGE_A);
    const before = calls.length;
    const beforeRows = integrationRows().length;
    const badBodies: Record<string, unknown>[] = [
      { state: intermediateState, pageId: PAGE_B, accessToken: PAGE_TOKEN_B },
      { state: intermediateState, pageId: PAGE_B, pageAccessToken: PAGE_TOKEN_B },
      { state: intermediateState, pageId: PAGE_B, token: PAGE_TOKEN_B },
      { state: intermediateState, pageId: PAGE_B, integrationId: 'x' },
      { state: intermediateState, pageId: PAGE_B, orgId: orgA },
      { state: intermediateState, pageId: 'abc', extra: true },
      { state: intermediateState, pageId: `${PAGE_B}/admin` },
    ];
    for (const body of badBodies) {
      expect((await postSelect(ownerA, orgA, body)).status).toBe(400);
    }
    expect(calls.length).toBe(before);
    expect(integrationRows().length).toBe(beforeRows);
    expect((await postCallback(ownerA, orgA, { code: 'x', state: 'a'.repeat(32), accessToken: 'x' })).status).toBe(400);
  });

  test('T5: pageId asing (lintas-user & karangan) ditolak generik walau format sah', async () => {
    resetFixtures();
    const a = await getAuthorize(ownerA, orgA);
    const oauthState = new URL((await a.json()).data.url).searchParams.get('state')!;
    const cb = await postCallback(ownerA, orgA, { code: 'x', state: oauthState });
    const inter = (await cb.json()).data.intermediateState as string;
    const r1 = await postSelect(ownerA, orgA, { state: inter, pageId: PAGE_OTHER });
    const before = calls.length;
    const a2 = await getAuthorize(ownerA, orgA);
    const st2 = new URL((await a2.json()).data.url).searchParams.get('state')!;
    const cb2 = await postCallback(ownerA, orgA, { code: 'x', state: st2 });
    const inter2 = (await cb2.json()).data.intermediateState as string;
    const r2 = await postSelect(ownerA, orgA, { state: inter2, pageId: '111111111111111' });
    expect(r1.status).toBe(400);
    expect(r2.status).toBe(400);
    const e1 = await r1.json();
    const e2 = await r2.json();
    expect({ code: e1.code, message: e1.message }).toEqual({ code: e2.code, message: e2.message });
    expect(calls.length).toBeGreaterThan(before);
  });

  test('T3: intermediate lintas-user / lintas-org 403', async () => {
    resetFixtures();
    const a = await getAuthorize(ownerA, orgA);
    const st = new URL((await a.json()).data.url).searchParams.get('state')!;
    const cb = await postCallback(ownerA, orgA, { code: 'x', state: st });
    const inter = (await cb.json()).data.intermediateState as string;
    expect((await postSelect(peerA, orgA, { state: inter, pageId: PAGE_A })).status).toBe(403);
    expect((await postSelect(ownerA, orgUnpaid, { state: inter, pageId: PAGE_A })).status).toBe(403);
  });

  test('T10: paging.next jahat tidak pernah di-fetch, cursor after rebuild, cap kedalaman', async () => {
    resetFixtures();
    accountsResponses = [accountsPage(
      [standardPage(PAGE_A, 'Halaman A', PAGE_TOKEN_A)],
      'cursor_satu',
      `https://evil.example/steal?access_token=${USER_TOKEN}`,
    ), accountsPage(
      [standardPage(PAGE_B, 'Halaman B', PAGE_TOKEN_B)],
      'cursor_dua',
    )];
    const a = await getAuthorize(ownerA, orgA);
    const st = new URL((await a.json()).data.url).searchParams.get('state')!;
    const cb = await postCallback(ownerA, orgA, { code: 'x', state: st });
    expect(cb.status).toBe(200);
    expect((await cb.json()).data.pages.map((p: any) => p.id)).toEqual([PAGE_A, PAGE_B]);
    expect(calls.some((c) => c.url.includes('evil.example'))).toBe(false);
    const accountCalls = calls.filter((c) => c.url.startsWith(FACEBOOK_ACCOUNTS_URL));
    expect(accountCalls).toHaveLength(3);
    expect(accountCalls[1].url).toContain('after=cursor_satu');
    expect(accountCalls[2].url).toContain('after=cursor_dua');
    expect(FACEBOOK_MAX_LIST_DEPTH).toBe(10);
    expect(() => (service as any).spec.listAssets).not.toThrow();

    // Cap kedalaman: 30 halaman cursor unik namun loop berhenti di 10 (FACEBOOK_MAX_LIST_DEPTH).
    resetFixtures();
    accountsResponses = Array.from({ length: 30 }, (_, i) => accountsPage([], `cursor_${i}`));
    const a2 = await getAuthorize(ownerA, orgA);
    const st2 = new URL((await a2.json()).data.url).searchParams.get('state')!;
    const cb2 = await postCallback(ownerA, orgA, { code: 'x', state: st2 });
    expect(cb2.status).toBe(502); // daftar kosong → gagal jujur, tanpa state
    const cappedCalls = calls.filter((c) => c.url.startsWith(FACEBOOK_ACCOUNTS_URL));
    expect(cappedCalls.length).toBe(FACEBOOK_MAX_LIST_DEPTH);
  });

  test('T11: env FACEBOOK_APP_ID/SECRET ter-set tanpa config org → 409 dan 0 Graph hit', async () => {
    resetFixtures();
    expect(process.env.FACEBOOK_APP_ID).toBeTruthy();
    expect(process.env.FACEBOOK_APP_SECRET).toBeTruthy();
    const invalidConfig = db.insert(orgProviderConfigurations).values({
      organizationId: orgUnpaid, identifier: 'facebook', name: 'Yang Tidak Aktif', enabled: false,
      clientId: await encryptSecret('x', ENCRYPTION_KEY),
      clientSecret: await encryptSecret('y', ENCRYPTION_KEY),
      redirectUri: `https://app.contoh.id${FACEBOOK_CALLBACK_PATH}`,
      version: 'v1',
    }).returning({ id: orgProviderConfigurations.id }).get().id;
    expect((await getAuthorize(unpaid, orgUnpaid, invalidConfig)).status).toBe(402); // billing lebih dulu
    const noConfigRes = await app.request(`${FACEBOOK_CALLBACK_PATH}/authorize`, {
      headers: { ...auth(ownerA, orgA, false), 'X-Org-Id': orgA },
    });
    expect(noConfigRes.status).toBe(409);
    expect(calls).toHaveLength(0);
  });

  test('T12/T8: publish sukses → PUBLISHED atomik dari id Graph; media & baris inBetweenSteps ditolak 0 hit', async () => {
    resetFixtures();
    webhooks.events.length = 0;
    const { sel, integrationId } = await connectFlow(ownerA, orgA, PAGE_A);
    expect([200, 201]).toContain(sel.status); // reconnect page sama → satu baris ter-update
    expect(integrationId).toBeTruthy();
    const rowId = integrationId!;
    const row = db.select().from(integrations).where(eq(integrations.id, rowId)).get()!;

    const p = insertPost(rowId);
    expect(await runner.processClaimed(postRow(p))).toBe('published');
    expect(postRow(p)).toMatchObject({ state: 'PUBLISHED', releaseURL: RELEASE_URL, releaseId: GRAPH_POST_ID });
    expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(true);
    expect(feedCalls()).toHaveLength(1);
    expect(feedCalls()[0].url).toBe(`https://graph.facebook.com/v20.0/${PAGE_A}/feed`);
    expect(feedCalls()[0].url).not.toContain(PAGE_TOKEN_A);
    expect(feedCalls()[0].headers.authorization).toBe(`Bearer ${PAGE_TOKEN_A}`);
    expect(JSON.parse(feedCalls()[0].body)).toEqual({
      message: 'Halo dari halaman Facebook Penglaris AI', published: true,
    });

    for (const extra of [
      { image: '["foto"]' },
      { settings: JSON.stringify({ media: [{ path: 'x' }] }) },
      { settings: JSON.stringify({ attached_media: [{ media_fbid: '1' }] }) },
      { content: 'x'.repeat(FACEBOOK_MAX_MESSAGE_CHARS + 1) },
      { content: '   ' },
    ]) {
      resetFixtures();
      const bad = insertPost(rowId, extra);
      expect(await runner.processClaimed(postRow(bad))).toBe('failed');
      expect(feedCalls()).toHaveLength(0);
    }

    // Defense-in-depth T8: baris inBetweenSteps/disabled/internalId tak berpola.
    db.update(integrations).set({ inBetweenSteps: true }).where(eq(integrations.id, rowId)).run();
    let caught: unknown;
    try {
      await publisher.publish(postRow(p), db.select().from(integrations).where(eq(integrations.id, rowId)).get()!, null);
    } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(Error);
    expect(feedCalls()).toHaveLength(0);
    db.update(integrations).set({ inBetweenSteps: false }).where(eq(integrations.id, rowId)).run();
  });

  test('T12: id tak valid / error Graph / permalink template → ERROR tanpa PUBLISHED/webhook', async () => {
    resetFixtures();
    const { integrationId } = await connectFlow(ownerA, orgA, PAGE_A);
    expect(integrationId).toBeTruthy();
    const rowId = integrationId!;
    const badResponses: unknown[] = [
      {},
      { error: { message: 'rahasia', code: 190 } },
      { id: '../evil' },
      { id: '123?x=1' },
      { id: `${PAGE_B}_${POST_NUMERIC}` },
    ];
    for (const response of badResponses) {
      resetFixtures();
      webhooks.events.length = 0;
      feedResponse = response;
      const p = insertPost(rowId);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
      expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(false);
    }
    resetFixtures();
  });

  test('T9/T12: 3xx no-follow tepat 1 hit; token tidak bocor di log/error/URL', async () => {
    resetFixtures();
    const { integrationId } = await connectFlow(ownerA, orgA, PAGE_A);
    expect(integrationId).toBeTruthy();
    const rowId = integrationId!;
    for (const status of [301, 302, 303, 307, 308]) {
      resetFixtures();
      feedStatus = status;
      feedRedirect = `https://graph.facebook.com/v20.0/${PAGE_B}/feed`;
      const p = insertPost(rowId);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(feedCalls()).toHaveLength(1);
      expect(calls.some((c) => c.url.endsWith(`/${PAGE_B}/feed`))).toBe(false);
    }
    resetFixtures();
    feedStatus = 500;
    const captured: string[] = [];
    const orig = console.error;
    console.error = (...args: any[]) => { captured.push(args.join(' ')); };
    try {
      const p = insertPost(rowId);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
    } finally {
      console.error = orig;
      resetFixtures();
    }
    const joined = captured.join('\n');
    for (const secret of [PAGE_TOKEN_A, USER_TOKEN, CLIENT_SECRET]) expect(joined).not.toContain(secret);
    expect(calls.every((c) => !c.url.includes(PAGE_TOKEN_A))).toBe(true);
  });

  test('T9: server tangkap lokal — 307 no-follow tepat 1 hit, flip DNS BLOCKED_URL 0 hit', async () => {
    let hits = 0;
    const server: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: async (req) => {
        hits++;
        if (new URL(req.url).pathname === '/redirect') {
          return new Response('{}', { status: 307, headers: { Location: `http://localhost:${server.port}/second` } });
        }
        return new Response('{}', { status: 200 });
      },
    });
    const init = { method: 'POST', body: '{}', timeoutMs: 10_000, maxBytes: 1024, allowLoopbackHttp: true, followRedirects: false };
    try {
      const r = await safeFetch(`http://localhost:${server.port}/redirect`, init,
        { env: { SSRF_ALLOWED_PRIVATE_CIDRS: '127.0.0.1/32' }, resolveImpl: async () => [{ address: '127.0.0.1', family: 4 }] });
      expect(r.status).toBe(307);
      expect(hits).toBe(1);
      let resolves = 0;
      const flip: ResolveImpl = async () => {
        resolves++;
        return [{ address: resolves === 1 ? '93.184.215.14' : '127.0.0.1', family: 4 }];
      };
      let blocked: unknown;
      try {
        await safeFetch(`http://localhost:${server.port}/feed`, init, { env: {}, resolveImpl: flip });
      } catch (e) { blocked = e; }
      expect((blocked as SafeFetchError).code).toBe('BLOCKED_URL');
      expect(hits).toBe(1);
    } finally {
      server.stop(true);
    }
  });
});
