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
  SLACK_AUTHORIZE_URL,
  SLACK_CALLBACK_PATH,
  SLACK_CONVERSATIONS_JOIN_URL,
  SLACK_GET_PERMALINK_URL_PREFIX,
  SLACK_OAUTH_SPEC,
  SLACK_POST_MESSAGE_URL,
  SLACK_STATE_KEY_PREFIX,
  SLACK_STATE_TTL_SECONDS,
  SLACK_TOKEN_URL,
  SLACK_USER_INFO_URL,
} from './lib/oauth2-providers';
import type { ResolveImpl } from './lib/safe-fetch';
import { ChannelCredentialsService } from './services/channel-credentials-service';
import { IntegrationService } from './services/integration-service';
import { JobRunner } from './services/job-runner';
import { NotificationService } from './services/notification-service';
import { ProviderPublisher } from './services/provider-publisher';
import { SlackOAuthService } from './services/slack-oauth-service';
import { SlackPublisher } from './services/slack-publisher';

const JWT_SECRET = 'pm0001-phase4aq-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const CLIENT_ID = 'slack-client-4aq';
const CLIENT_SECRET = 'slack-secret-4aq';
const ACCESS_TOKEN = 'xoxb-slack-rahasia-4aq';
const TEAM_ID = 'T01234567AB';
const CHANNEL = 'C0123456789';
const TS = '1712345678.000123';
const PERMALINK = `https://tim4aq.slack.com/archives/${CHANNEL}/p1712345678000123`;
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}
const calls: Call[] = [];
let joinResponse: unknown = { ok: true };
let postResponse: unknown = { ok: true, channel: CHANNEL, ts: TS };
let permalinkResponse: unknown = { ok: true, permalink: PERMALINK };
let statusByUrl: Record<string, number> = {};
let redirectByUrl: Record<string, string> = {};
let tokenStatus = 200;

const fetchImpl = (async (input: any, init?: any) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  const body = typeof init?.body === 'string' ? init.body : '';
  calls.push({ url, method, headers, body });
  const status = statusByUrl[url] ?? 200;
  if (redirectByUrl[url]) return new Response('{}', { status, headers: { Location: redirectByUrl[url] } });
  if (status !== 200) return new Response('{}', { status });
  if (url === SLACK_TOKEN_URL) {
    if (tokenStatus !== 200) return new Response('{}', { status: tokenStatus });
    return new Response(JSON.stringify({ access_token: ACCESS_TOKEN, team: { id: TEAM_ID }, bot_user_id: 'U01234567' }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url === SLACK_USER_INFO_URL) {
    return new Response(JSON.stringify({ ok: true, team_id: TEAM_ID, team: 'Tim 4aq', user: 'penglaris' }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url === SLACK_CONVERSATIONS_JOIN_URL) return new Response(JSON.stringify(joinResponse), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
  if (url === SLACK_POST_MESSAGE_URL) return new Response(JSON.stringify(postResponse), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
  if (url.startsWith(SLACK_GET_PERMALINK_URL_PREFIX)) return new Response(JSON.stringify(permalinkResponse), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
  return new Response('{}', { status: 404 });
}) as unknown as typeof fetch;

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
let slackOAuth: SlackOAuthService;
let slackPublisher: SlackPublisher;
let runner: JobRunner;
let orgA: string;
let orgB: string;
let orgC: string;
let configA: string;
let configB: string;
let ownerA: { cookie: string; userId: string };
let peerA: { cookie: string; userId: string };
let ownerB: { cookie: string; userId: string };
let noPerm: { cookie: string; userId: string };
let unpaid: { cookie: string; userId: string };
let integrationId: string;
const egress = { env: { ...process.env }, fetchImpl, resolveImpl: RESOLVE };

const prevBaseUrl = process.env.PUBLIC_BASE_URL;
const prevFrontendUrl = process.env.FRONTEND_URL;
const prevEncKey = process.env.ENCRYPTION_KEY;
const prevSlackId = process.env.SLACK_ID;
const prevSlackSecret = process.env.SLACK_SECRET;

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
function cookieAuth(user: { cookie: string }, orgId: string, withCsrf = true) {
  return {
    'Content-Type': 'application/json',
    Cookie: user.cookie,
    'X-Org-Id': orgId,
    ...(withCsrf ? { 'x-csrf-token': csrfFromCookie(user.cookie) } : {}),
  };
}
async function authorize(user: { cookie: string }, orgId: string, configId = configA) {
  const res = await app.request(
    `${SLACK_CALLBACK_PATH}/authorize?configId=${encodeURIComponent(configId)}`,
    { headers: auth(user, orgId) },
  );
  return { res, body: await res.json() };
}
async function callback(user: { cookie: string }, orgId: string, code: string, state: string, useCookie = false) {
  return app.request(`${SLACK_CALLBACK_PATH}/callback`, {
    method: 'POST',
    headers: useCookie ? cookieAuth(user, orgId) : auth(user, orgId),
    body: JSON.stringify({ code, state }),
  });
}
function integrationRow(id = integrationId, orgId = orgA) {
  return db.select().from(integrations)
    .where(and(eq(integrations.id, id), eq(integrations.organizationId, orgId)))
    .get()!;
}
function insertPost(extra: Record<string, unknown> = {}): string {
  const id = `post-4aq-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: orgA, integrationId,
    content: 'Halo dari Penglaris AI ke Slack',
    publishDate: new Date(Date.now() - 1000), state: 'QUEUE', group: 'g-4aq',
    settings: JSON.stringify({ channel: CHANNEL }),
    ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, orgA)).toBe(true);
  return id;
}
function postRow(id: string) { return db.select().from(posts).where(eq(posts.id, id)).get()!; }
function publishCalls() {
  return calls.filter((c) =>
    [SLACK_CONVERSATIONS_JOIN_URL, SLACK_POST_MESSAGE_URL].includes(c.url) ||
    c.url.startsWith(SLACK_GET_PERMALINK_URL_PREFIX));
}
function resetFixtures() {
  calls.length = 0;
  statusByUrl = {};
  redirectByUrl = {};
  joinResponse = { ok: true };
  postResponse = { ok: true, channel: CHANNEL, ts: TS };
  permalinkResponse = { ok: true, permalink: PERMALINK };
}

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = 'https://app.contoh.id';
  delete process.env.FRONTEND_URL;
  process.env.ENCRYPTION_KEY = ENCRYPTION_KEY;
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);

  cache = new SpyCacheStore();
  const credentials = new ChannelCredentialsService(db, ENCRYPTION_KEY);
  const integrationService = new IntegrationService(db, ENCRYPTION_KEY);
  slackOAuth = new SlackOAuthService({ credentials, integrations: integrationService, cache, ...egress });
  slackPublisher = new SlackPublisher({ db, encryptionKey: ENCRYPTION_KEY, ...egress });
  runner = new JobRunner({
    db, enabled: false, notificationService: new NotificationService(db),
    publisher: new ProviderPublisher({ slack: slackPublisher }),
  });
  app = createApp({
    db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY, cacheStore: cache,
    oauth2Services: [slackOAuth],
  });

  ownerA = await register('slack-owner-a@contoh.id');
  peerA = await register('slack-peer-a@contoh.id');
  ownerB = await register('slack-owner-b@contoh.id');
  noPerm = await register('slack-noperm@contoh.id');
  unpaid = await register('slack-unpaid@contoh.id');
  orgA = await createOrg(ownerA.cookie, 'Org Slack A');
  orgB = await createOrg(ownerB.cookie, 'Org Slack B');
  orgC = await createOrg(unpaid.cookie, 'Org Slack Tanpa Langganan C');
  db.insert(subscriptions).values([
    { id: 'sub-4aq-a', organizationId: orgA, subscriptionTier: 'PRO', totalChannels: 10 },
    { id: 'sub-4aq-b', organizationId: orgB, subscriptionTier: 'PRO', totalChannels: 10 },
  ]).run();

  const ownerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'owner'), isNull(appRoles.organizationId))).get()!.id;
  const emptyRole = db.insert(appRoles)
    .values({ key: 'slack-no-channels', name: 'Tanpa Izin Channel', isSystem: false })
    .returning({ id: appRoles.id }).get().id;
  db.insert(userOrganizations).values([
    { userId: peerA.userId, organizationId: orgA, roleId: ownerRole, disabled: false },
    { userId: noPerm.userId, organizationId: orgA, roleId: emptyRole, disabled: false },
  ]).run();

  const encId = await encryptSecret(CLIENT_ID, ENCRYPTION_KEY);
  const encSecret = await encryptSecret(CLIENT_SECRET, ENCRYPTION_KEY);
  const configs = db.insert(orgProviderConfigurations).values([
    {
      organizationId: orgA, identifier: 'slack', name: 'App Slack A', enabled: true,
      clientId: encId, clientSecret: encSecret,
      redirectUri: `https://app.contoh.id${SLACK_CALLBACK_PATH}`,
      scopes: SLACK_OAUTH_SPEC.scopes.join(','), version: 'v1',
    },
    {
      organizationId: orgB, identifier: 'slack', name: 'App Slack B', enabled: true,
      clientId: encId, clientSecret: encSecret,
      redirectUri: `https://app.contoh.id${SLACK_CALLBACK_PATH}`,
      scopes: SLACK_OAUTH_SPEC.scopes.join(','), version: 'v1',
    },
    {
      organizationId: orgC, identifier: 'slack', name: 'App Slack C', enabled: true,
      clientId: encId, clientSecret: encSecret,
      redirectUri: `https://app.contoh.id${SLACK_CALLBACK_PATH}`,
      scopes: SLACK_OAUTH_SPEC.scopes.join(','), version: 'v1',
    },
  ]).returning({ id: orgProviderConfigurations.id }).all();
  configA = configs[0].id;
  configB = configs[1].id;

  // Env channels-only terisi, namun port memakai BYO eksklusif seperti Kick/Reddit.
  process.env.SLACK_ID = 'env-slack-id-4aq';
  process.env.SLACK_SECRET = 'env-slack-secret-4aq';

  const { res, body } = await authorize(ownerA, orgA);
  expect(res.status).toBe(200);
  const state = new URL(body.data.url).searchParams.get('state')!;
  const cb = await callback(ownerA, orgA, 'kode-slack-4aq', state);
  expect(cb.status).toBe(201);
  const cbBody = await cb.json();
  integrationId = cbBody.data.integration.id as string;
  expect(cbBody.data.integration).toMatchObject({ internalId: TEAM_ID, name: 'Tim 4aq', profile: 'penglaris' });
  expect(cbBody.data.integration).not.toHaveProperty('token');
  expect(integrationRow().token.startsWith('v2:')).toBe(true);
  await expect(decryptSecret(integrationRow().token, ENCRYPTION_KEY)).resolves.toBe(ACCESS_TOKEN);
});

afterAll(() => {
  local.close();
  if (prevBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL; else process.env.PUBLIC_BASE_URL = prevBaseUrl;
  if (prevFrontendUrl === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = prevFrontendUrl;
  if (prevEncKey === undefined) delete process.env.ENCRYPTION_KEY; else process.env.ENCRYPTION_KEY = prevEncKey;
  if (prevSlackId === undefined) delete process.env.SLACK_ID; else process.env.SLACK_ID = prevSlackId;
  if (prevSlackSecret === undefined) delete process.env.SLACK_SECRET; else process.env.SLACK_SECRET = prevSlackSecret;
});

describe('Phase 4aq — Slack satu-langkah (G1b, teks-saja)', async () => {
  test('connect: authorize literal scopes koma, state TTL+bind, form body rahasia, replay, BYO tanpa env', async () => {
    resetFixtures();
    cache.ttls.length = 0;
    const { res, body } = await authorize(ownerA, orgA);
    expect(res.status).toBe(200);
    expect(cache.ttls[cache.ttls.length - 1]).toBe(SLACK_STATE_TTL_SECONDS);
    const parsed = new URL(body.data.url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(SLACK_AUTHORIZE_URL);
    expect(parsed.searchParams.get('scope')).toBe(SLACK_OAUTH_SPEC.scopes.join(','));
    expect(parsed.searchParams.get('redirect_uri')).toBe(`https://app.contoh.id${SLACK_CALLBACK_PATH}`);
    expect(parsed.searchParams.has('code_challenge')).toBe(false);
    const state = parsed.searchParams.get('state')!;
    expect(state).toMatch(/^[a-f0-9]{32}$/);
    expect(await cache.get(`${SLACK_STATE_KEY_PREFIX}${state}`)).toMatchObject({
      orgId: orgA, userId: ownerA.userId, providerConfigId: configA,
    });

    calls.length = 0;
    const cb = await callback(ownerA, orgA, 'kode-2', state);
    expect(cb.status).toBe(200); // upsert integrasi yang sudah dibuat beforeAll
    const tokenCall = calls.find((c) => c.url === SLACK_TOKEN_URL)!;
    const form = new URLSearchParams(tokenCall.body);
    expect(form.get('client_id')).toBe(CLIENT_ID);
    expect(form.get('client_secret')).toBe(CLIENT_SECRET);
    expect(form.get('code')).toBe('kode-2');
    expect(tokenCall.headers.authorization).toBeUndefined();
    expect(calls.find((c) => c.url === SLACK_USER_INFO_URL)!.headers.authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(JSON.stringify(await cb.json())).not.toContain(CLIENT_SECRET);

    expect((await callback(ownerA, orgA, 'kode-3', state)).status).toBe(400);
    expect((await callback(peerA, orgA, 'kode-4', state)).status).toBe(400);
    const { body: other } = await authorize(ownerB, orgB, configB);
    const otherState = new URL(other.data.url).searchParams.get('state')!;
    expect((await callback(ownerA, orgA, 'kode-5', otherState)).status).toBe(403);
  });

  test('gate 401/403/402/CSRF connect tetap utuh', async () => {
    expect((await app.request(`${SLACK_CALLBACK_PATH}/authorize?configId=${configA}`)).status).toBe(401);
    const noPermAuth = await authorize(noPerm, orgA);
    expect(noPermAuth.res.status).toBe(403);
    const unpaidAuth = await authorize(unpaid, orgC);
    expect(unpaidAuth.res.status).toBe(402);
    const noCsrf = await app.request(`${SLACK_CALLBACK_PATH}/callback`, {
      method: 'POST', headers: cookieAuth(ownerA, orgA, false),
      body: JSON.stringify({ code: 'x', state: 'y' }),
    });
    expect([401, 403]).toContain(noCsrf.status);
  });

  test('publish sukses: 3 egress literal, ts + permalink dari respons → PUBLISHED atomik', async () => {
    resetFixtures();
    const p = insertPost();
    expect(await runner.processClaimed(postRow(p))).toBe('published');
    expect(postRow(p)).toMatchObject({ state: 'PUBLISHED', releaseURL: PERMALINK, releaseId: TS });
    const pc = publishCalls();
    expect(pc.map((c) => c.url)).toEqual([
      SLACK_CONVERSATIONS_JOIN_URL,
      SLACK_POST_MESSAGE_URL,
      `${SLACK_GET_PERMALINK_URL_PREFIX}${CHANNEL}&message_ts=${TS}`,
    ]);
    expect(pc.every((c) => c.method === 'POST' || c.url.startsWith(SLACK_GET_PERMALINK_URL_PREFIX))).toBe(true);
    expect(pc.every((c) => c.headers.authorization === `Bearer ${ACCESS_TOKEN}`)).toBe(true);
    expect(JSON.parse(pc[0].body)).toEqual({ channel: CHANNEL });
    expect(JSON.parse(pc[1].body)).toEqual({
      channel: CHANNEL,
      username: 'Tim 4aq',
      blocks: [{ type: 'section', text: { type: 'mrkdwn', text: 'Halo dari Penglaris AI ke Slack' } }],
    });
  });

  test('sukses semu ditolak: ok:false HTTP 200, tanpa ts, permalink root/asing, errors → ERROR', async () => {
    const badResponses: Array<() => void> = [
      () => { joinResponse = { ok: false, error: 'channel_not_found' }; },
      () => { postResponse = { ok: false, error: 'not_in_channel' }; },
      () => { postResponse = { ok: true, channel: CHANNEL }; },
      () => { postResponse = { ok: true, channel: 'https://evil.example', ts: TS }; },
      () => { permalinkResponse = { ok: false, error: 'message_not_found' }; },
      () => { permalinkResponse = { ok: true, permalink: '' }; },
      () => { permalinkResponse = { ok: true, permalink: 'https://manager.line.biz/' }; },
      () => { permalinkResponse = { ok: true, permalink: 'https://evil.example/archives/C0123456789/p1712345678000123' }; },
      () => { permalinkResponse = { ok: true, permalink: PERMALINK.replace(CHANNEL, 'C9999999999') }; },
    ];
    for (const setup of badResponses) {
      resetFixtures();
      setup();
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
    }
    resetFixtures();
  });

  test('media, settings asing, channel tak valid, tanpa isi → ERROR 0 egress', async () => {
    const badExtras: Record<string, unknown>[] = [
      { image: '["foto"]' },
      { settings: JSON.stringify({ channel: CHANNEL, media: [{ path: 'x' }] }) },
      { settings: JSON.stringify({ channel: CHANNEL, thread_ts: TS }) },
      { settings: JSON.stringify({ channel: 'https://evil.example/C0123456789' }) },
      { settings: JSON.stringify({ channel: 'C0123456789?foo=bar' }) },
      { settings: JSON.stringify({ channel: 'c0123456789' }) },
      { settings: JSON.stringify({ channel: 'C123' }) },
      { settings: JSON.stringify({}) },
      { settings: 'json-rusak' },
      { content: '   ' },
      { content: 'x'.repeat(400_001) },
    ];
    for (const extra of badExtras) {
      resetFixtures();
      const p = insertPost(extra);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(publishCalls()).toHaveLength(0);
    }
  });

  test('allowlist host asing 0 hit + 3xx no-follow pada semua egress', async () => {
    const pinned = createPinnedEgress({
      identifier: 'slack',
      allowedUrls: [SLACK_CONVERSATIONS_JOIN_URL, SLACK_POST_MESSAGE_URL],
      allowedPatterns: [/^https:\/\/slack\.com\/api\/chat\.getPermalink\?channel=([CGD][A-Z0-9]{8,31})&message_ts=(\d{10,20}\.\d{1,12})$/],
      authResponseMaxBytes: 64 * 1024, publishResponseMaxBytes: 2 * 1024 * 1024,
    }, { fetchImpl, resolveImpl: RESOLVE });
    calls.length = 0;
    for (const url of [
      'https://evil.example/api/chat.postMessage',
      'https://slack.com/api/chat.postMessage?channel=C0123456789',
      'https://slack.com/api/chat.getPermalink?channel=https://evil.example&message_ts=1.1',
    ]) {
      expect(() => pinned.assertUrl(url, 1024)).toThrow(/invalid slack endpoint/);
    }
    expect(calls).toHaveLength(0);

    for (const target of [SLACK_CONVERSATIONS_JOIN_URL, SLACK_POST_MESSAGE_URL,
      `${SLACK_GET_PERMALINK_URL_PREFIX}${CHANNEL}&message_ts=${TS}`]) {
      for (const status of [301, 302, 303, 307, 308]) {
        resetFixtures();
        redirectByUrl[target] = 'https://slack.com/api/other';
        statusByUrl[target] = status;
        const p = insertPost();
        expect(await runner.processClaimed(postRow(p))).toBe('failed');
        expect(calls.some((c) => c.url === 'https://slack.com/api/other')).toBe(false);
      }
    }
    resetFixtures();
  });

  test('tanpa refresh: 401 → satu egress, token tidak bocor di log/error/URL', async () => {
    resetFixtures();
    statusByUrl[SLACK_CONVERSATIONS_JOIN_URL] = 401;
    const p = insertPost();
    expect(await runner.processClaimed(postRow(p))).toBe('failed');
    expect(publishCalls()).toHaveLength(1);

    resetFixtures();
    statusByUrl[SLACK_POST_MESSAGE_URL] = 401;
    const p2 = insertPost();
    expect(await runner.processClaimed(postRow(p2))).toBe('failed');
    expect(publishCalls()).toHaveLength(2);

    resetFixtures();
    const captured: string[] = [];
    const orig = console.error;
    console.error = (...args: any[]) => { captured.push(args.join(' ')); };
    try {
      statusByUrl[SLACK_POST_MESSAGE_URL] = 500;
      const p3 = insertPost();
      expect(await runner.processClaimed(postRow(p3))).toBe('failed');
    } finally {
      console.error = orig;
      resetFixtures();
    }
    const joined = captured.join('\n');
    for (const secret of [ACCESS_TOKEN, CLIENT_SECRET, SLACK_TOKEN_URL]) {
      expect(joined).not.toContain(secret);
    }
    expect(calls.every((c) => !c.url.includes(ACCESS_TOKEN))).toBe(true);
  });

  test('org isolation: integrasi org lain tidak dipakai publish org A', async () => {
    resetFixtures();
    const other = db.insert(integrations).values({
      id: 'int-4aq-orgb', organizationId: orgB, internalId: TEAM_ID,
      name: 'Slack Org B', providerIdentifier: 'slack', type: 'social',
      token: await encryptSecret('xoxb-orgb-4aq', ENCRYPTION_KEY),
      disabled: false, refreshNeeded: false,
    }).returning({ id: integrations.id }).get();
    expect(() => slackPublisher.publish(
      { id: 'p', organizationId: orgA, integrationId: other.id, content: 'x', settings: JSON.stringify({ channel: CHANNEL }) } as any,
      { id: other.id, providerIdentifier: 'slack' } as any,
    )).toThrow();
  });
});
