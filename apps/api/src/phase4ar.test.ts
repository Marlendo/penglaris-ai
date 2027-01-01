import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import { InMemoryCacheStore, type CacheStore } from '@penglaris/domain';
import {
  applyMigrations,
  appRoles,
  createLocalDb,
  integrations,
  posts,
  seedRbacCatalog,
  subscriptions,
  userOrganizations,
  users,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { decryptSecret, encryptSecret } from './lib/encryption';
import { G2InstanceError } from './lib/g2-egress';
import { G2_HOSTNAME_MAX_CHARS, assertG2CanonicalHost, normalizeG2InstanceHost } from './lib/g2-instance-host';
import {
  G2_MASTODON_PATHS,
  G2_MASTODON_SCOPE_FORM,
  G2_MASTODON_STATE_KEY_PREFIX,
  G2_MASTODON_STATE_TTL_SECONDS,
} from './lib/g2-mastodon';
import { safeFetch, type ResolveImpl, type SafeFetchError } from './lib/safe-fetch';
import { G2MastodonConnectService } from './services/g2-mastodon-connect-service';
import { IntegrationService } from './services/integration-service';
import { JobRunner } from './services/job-runner';
import { MastodonFamilyPublisher } from './services/mastodon-family-publisher';
import { NotificationService } from './services/notification-service';
import { ProviderPublisher } from './services/provider-publisher';
import type { DispatchResult } from './services/webhook-dispatch-service';
import { WebhookDispatchService } from './services/webhook-dispatch-service';

const JWT_SECRET = 'pm0001-phase4ar-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const HOST_A = 'instance-a.example';
const HOST_B = 'instance-b.example';
const CLIENT_ID = 'client+id&4a';
const CLIENT_SECRET = 'client-secret-4ar';
const TOKEN_A = 'token-instance-a-4ar';
const TOKEN_B = 'token-instance-b-4ar';
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}
const calls: Call[] = [];
let statusesResponse: unknown = { id: '9001', url: 'https://evil.example/statuses/9001' };
let statusCodeByPath: Record<string, number> = {};
let redirectByPath: Record<string, string> = {};
let verifyId = '42';
let registrationExtra = { vending_url: 'https://evil.example/vending' };
let exchangeExtra = { refresh_token: 'ignored-refresh', expires_in: 3600 };

const fetchImpl = (async (input: any, init?: any) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  const body = typeof init?.body === 'string' ? init.body : '';
  calls.push({ url, method, headers, body });
  const parsed = new URL(url);
  const code = statusCodeByPath[parsed.pathname] ?? 200;
  if (redirectByPath[parsed.pathname]) {
    return new Response('{}', { status: code, headers: { Location: redirectByPath[parsed.pathname] } });
  }
  if (code !== 200) return new Response('{}', { status: code });
  if (parsed.pathname === G2_MASTODON_PATHS.apps) {
    return new Response(JSON.stringify({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...registrationExtra }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
  if (parsed.pathname === G2_MASTODON_PATHS.token) {
    const token = parsed.hostname === HOST_B ? TOKEN_B : TOKEN_A;
    return new Response(JSON.stringify({ access_token: token, ...exchangeExtra }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
  if (parsed.pathname === G2_MASTODON_PATHS.verify) {
    return new Response(JSON.stringify({
      id: verifyId, display_name: 'Akun 4ar', acct: 'akun4ar', username: 'akun4ar',
      avatar: 'https://cdn.example/avatar.png',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (parsed.pathname === G2_MASTODON_PATHS.statuses) {
    return new Response(JSON.stringify(statusesResponse), {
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
let connectService: G2MastodonConnectService;
let publisher: MastodonFamilyPublisher;
let runner: JobRunner;
let webhooks: CapturingDispatcher;
let orgA: string;
let orgUnpaid: string;
let ownerA: { cookie: string; userId: string };
let peerA: { cookie: string; userId: string };
let noPerm: { cookie: string; userId: string };
let unpaid: { cookie: string; userId: string };
let integrationA: string;
let integrationB: string;
const egress = { env: { ...process.env }, fetchImpl, resolveImpl: RESOLVE };

const prevBaseUrl = process.env.PUBLIC_BASE_URL;
const prevFrontendUrl = process.env.FRONTEND_URL;
const prevEncKey = process.env.ENCRYPTION_KEY;
const prevMastodonId = process.env.MASTODON_CLIENT_ID;
const prevMastodonSecret = process.env.MASTODON_CLIENT_SECRET;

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
async function postAuthorize(user: { cookie: string }, orgId: string, instance: string, identifier = 'mastodon', extra: Record<string, unknown> = {}) {
  return app.request(`/integrations/social/${identifier}/authorize`, {
    method: 'POST', headers: auth(user, orgId),
    body: JSON.stringify({ instance, ...extra }),
  });
}
async function postCallback(user: { cookie: string }, orgId: string, code: string, state: string, identifier = 'mastodon', extra: Record<string, unknown> = {}) {
  return app.request(`/integrations/social/${identifier}/callback`, {
    method: 'POST', headers: auth(user, orgId),
    body: JSON.stringify({ code, state, ...extra }),
  });
}
function integrationRow(id: string) {
  return db.select().from(integrations)
    .where(and(eq(integrations.id, id), eq(integrations.organizationId, orgA))).get()!;
}
function insertPost(integrationId: string, extra: Record<string, unknown> = {}): string {
  const id = `post-4ar-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: orgA, integrationId,
    content: 'Halo Mastodon dari Penglaris AI',
    publishDate: new Date(Date.now() - 1000), state: 'QUEUE', group: 'g-4ar',
    ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, orgA)).toBe(true);
  return id;
}
function postRow(id: string) { return db.select().from(posts).where(eq(posts.id, id)).get()!; }
function statusCalls() { return calls.filter((c) => c.url.endsWith(G2_MASTODON_PATHS.statuses)); }
function resetFixtures() {
  calls.length = 0;
  statusCodeByPath = {};
  redirectByPath = {};
  statusesResponse = { id: '9001', url: 'https://evil.example/statuses/9001' };
  verifyId = '42';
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
  const integrationService = new IntegrationService(db, ENCRYPTION_KEY);
  connectService = new G2MastodonConnectService({
    ...egress, cache, integrations: integrationService,
  });
  publisher = new MastodonFamilyPublisher({ db, encryptionKey: ENCRYPTION_KEY, ...egress });
  webhooks = new CapturingDispatcher(db, JWT_SECRET);
  runner = new JobRunner({
    db, enabled: false, notificationService: new NotificationService(db), webhookDispatcher: webhooks,
    publisher: new ProviderPublisher({
      mastodon: publisher, akkoma: publisher, friendica: publisher, gotosocial: publisher,
    }),
  });
  app = createApp({
    db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY, cacheStore: cache,
    g2MastodonConnectService: connectService, webhookDispatcher: webhooks,
  });

  ownerA = await register('g2a-owner@contoh.id');
  peerA = await register('g2a-peer@contoh.id');
  noPerm = await register('g2a-noperm@contoh.id');
  unpaid = await register('g2a-unpaid@contoh.id');
  orgA = await createOrg(ownerA.cookie, 'Org Mastodon G2a');
  orgUnpaid = await createOrg(unpaid.cookie, 'Org Mastodon Tanpa Langganan');
  db.insert(subscriptions)
    .values({ id: 'sub-4ar-a', organizationId: orgA, subscriptionTier: 'PRO', totalChannels: 10 })
    .run();

  const ownerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'owner'), isNull(appRoles.organizationId))).get()!.id;
  const emptyRole = db.insert(appRoles)
    .values({ key: 'g2a-no-channels', name: 'Tanpa Izin Channel', isSystem: false })
    .returning({ id: appRoles.id }).get().id;
  db.insert(userOrganizations).values([
    { userId: peerA.userId, organizationId: orgA, roleId: ownerRole, disabled: false },
    { userId: noPerm.userId, organizationId: orgA, roleId: emptyRole, disabled: false },
  ]).run();

  // Env channels-only diset sengaja untuk membuktikan A8 (tidak pernah dipakai).
  process.env.MASTODON_CLIENT_ID = 'env-mastodon-id-4ar';
  process.env.MASTODON_CLIENT_SECRET = 'env-mastodon-secret-4ar';

  const a = await postAuthorize(ownerA, orgA, HOST_A);
  expect(a.status).toBe(200);
  const stateA = new URL((await a.json()).data.url).searchParams.get('state')!;
  const ca = await postCallback(ownerA, orgA, 'code-a', stateA);
  expect(ca.status).toBe(201);
  integrationA = (await ca.json()).data.integration.id as string;
});

afterAll(() => {
  local.close();
  if (prevBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL; else process.env.PUBLIC_BASE_URL = prevBaseUrl;
  if (prevFrontendUrl === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = prevFrontendUrl;
  if (prevEncKey === undefined) delete process.env.ENCRYPTION_KEY; else process.env.ENCRYPTION_KEY = prevEncKey;
  if (prevMastodonId === undefined) delete process.env.MASTODON_CLIENT_ID; else process.env.MASTODON_CLIENT_ID = prevMastodonId;
  if (prevMastodonSecret === undefined) delete process.env.MASTODON_CLIENT_SECRET; else process.env.MASTODON_CLIENT_SECRET = prevMastodonSecret;
});

describe('Phase 4ar — G2a Mastodon-API teks-saja', () => {
  test('A1: tabel validator G2-H (kanonis, punycode, port 443, tolak IP/lokal/ukuran)', () => {
    const valid: Array<[string, string]> = [
      ['mastodon.social', 'mastodon.social'],
      ['https://mastodon.social', 'mastodon.social'],
      ['https://mastodon.social:443', 'mastodon.social'],
      ['https://Mastodon.Social/', 'mastodon.social'],
      ['mastodon.social.', 'mastodon.social'],
      ['https://mastodon.social.', 'mastodon.social'],
      ['münchen.example', 'xn--mnchen-3ya.example'],
      ['https://münchen.example:443/', 'xn--mnchen-3ya.example'],
    ];
    for (const [input, expected] of valid) expect(normalizeG2InstanceHost(input)).toBe(expected);
    const invalid = [
      'http://mastodon.social', 'ftp://mastodon.social',
      'https://mastodon.social:8443', 'mastodon.social:8443',
      'https://1.2.3.4', 'https://8.8.8.8', 'https://[::1]', 'https://[2606:4700:4700::1111]',
      'localhost', 'x.localhost', 'host.docker.internal', 'intranet', 'https://intranet',
      'https://user:pass@mastodon.social', 'https://mastodon.social/path',
      'https://mastodon.social?x=1', 'https://mastodon.social#frag',
      'mastodon.social/path', 'bad_host.example', 'a..example', 'https://mastodon.social..',
      `https://${'a'.repeat(64)}.example`, 'https://mastodon.social%2f',
    ];
    for (const input of invalid) expect(() => normalizeG2InstanceHost(input)).toThrow();
    expect(normalizeG2InstanceHost(`${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.example`).length)
      .toBeLessThanOrEqual(G2_HOSTNAME_MAX_CHARS);
    expect(() => assertG2CanonicalHost('mastodon.social.')).toThrow();
  });

  test('A4/A6/A7/A9: registrasi POST, state bind/TTL, whitelist respons, internalId komposit', async () => {
    resetFixtures();
    cache.ttls.length = 0;
    const res = await postAuthorize(ownerA, orgA, HOST_A);
    expect(res.status).toBe(200);
    expect(cache.ttls[cache.ttls.length - 1]).toBe(G2_MASTODON_STATE_TTL_SECONDS);
    const authBody = await res.json();
    const url = new URL(authBody.data.url);
    expect(url.origin).toBe(`https://${HOST_A}`);
    expect(url.pathname).toBe(G2_MASTODON_PATHS.authorize);
    expect(url.searchParams.get('scope')).toBe(G2_MASTODON_SCOPE_FORM.replace(/ /g, '+'));
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    const state = url.searchParams.get('state')!;
    expect(state).toMatch(/^[a-f0-9]{32}$/);
    expect(await cache.get(`${G2_MASTODON_STATE_KEY_PREFIX}${state}`)).toMatchObject({
      orgId: orgA, userId: ownerA.userId, identifier: 'mastodon', hostnameKanonis: HOST_A,
    });

    const reg = calls.find((c) => c.url === `https://${HOST_A}${G2_MASTODON_PATHS.apps}`)!;
    expect(reg.method).toBe('POST');
    expect(JSON.parse(reg.body)).toEqual({
      client_name: 'Penglaris AI',
      redirect_uris: `https://app.contoh.id/integrations/social/mastodon`,
      scopes: G2_MASTODON_SCOPE_FORM,
      website: 'https://app.contoh.id',
    });
    expect(authBody.data).not.toHaveProperty('client_secret');

    const cb = await postCallback(ownerA, orgA, 'kode-a2', state);
    expect(cb.status).toBe(200); // upsert baris yang sama
    const tokenCall = calls.find((c) => c.url.endsWith(G2_MASTODON_PATHS.token))!;
    const form = new URLSearchParams(tokenCall.body);
    expect(form.get('client_id')).toBe(CLIENT_ID);
    expect(form.get('client_secret')).toBe(CLIENT_SECRET);
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('redirect_uri')).toBe('https://app.contoh.id/integrations/social/mastodon');
    expect(form.get('scope')).toBe(G2_MASTODON_SCOPE_FORM);
    expect(calls.find((c) => c.url.endsWith(G2_MASTODON_PATHS.verify))!.headers.authorization)
      .toBe(`Bearer ${TOKEN_A}`);
    const body = await cb.json();
    expect(body.data.integration.internalId).toBe(`42@${HOST_A}`);
    expect(body.data.integration).not.toHaveProperty('token');
    expect(JSON.stringify(body)).not.toContain(CLIENT_SECRET);
    expect(integrationRow(integrationA).internalId).toBe(`42@${HOST_A}`);
  });

  test('A4: gate 401/403/402/CSRF + body strict pada authorize & callback', async () => {
    resetFixtures();
    expect((await app.request('/integrations/social/mastodon/authorize', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instance: HOST_A }),
    })).status).toBe(401);
    expect((await postAuthorize(noPerm, orgA, HOST_A)).status).toBe(403);
    expect((await postAuthorize(unpaid, orgUnpaid, HOST_A)).status).toBe(402);
    expect((await postCallback(unpaid, orgUnpaid, 'code', 'deadbeef'.repeat(4))).status).toBe(402);
    const noCsrfAuth = await app.request('/integrations/social/mastodon/authorize', {
      method: 'POST', headers: cookieAuth(ownerA, orgA, false),
      body: JSON.stringify({ instance: HOST_A }),
    });
    expect([401, 403]).toContain(noCsrfAuth.status);
    expect((await postAuthorize(ownerA, orgA, HOST_A, 'mastodon', { host: 'x' })).status).toBe(400);
    expect((await postCallback(ownerA, orgA, 'code', 'state', 'mastodon', { extra: true })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  test('A6: callback paralel satu sukses/satu 400, lintas-user 403, replay 400, kedaluwarsa 0 hit', async () => {
    resetFixtures();
    const a = await postAuthorize(ownerA, orgA, HOST_A);
    const state = new URL((await a.json()).data.url).searchParams.get('state')!;
    expect((await postCallback(peerA, orgA, 'x', state)).status).toBe(403);
    const [r1, r2] = await Promise.all([
      postCallback(ownerA, orgA, 'code-race', state),
      postCallback(ownerA, orgA, 'code-race', state),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 400]);
    expect((await postCallback(ownerA, orgA, 'code-replay', state)).status).toBe(400);
    const before = calls.length;
    // State kedaluwarsa: TTL sudah lewat di store → 400 tanpa exchange (0 hit tambahan).
    const expired = await postAuthorize(ownerA, orgA, HOST_A);
    const expiredState = new URL((await expired.json()).data.url).searchParams.get('state')!;
    const stored = await cache.get<any>(`${G2_MASTODON_STATE_KEY_PREFIX}${expiredState}`);
    await cache.set(`${G2_MASTODON_STATE_KEY_PREFIX}${expiredState}`, { ...stored, createdAt: Date.now() - 3_600_001 }, 0.001);
    await new Promise((r) => setTimeout(r, 10));
    expect((await postCallback(ownerA, orgA, 'code-expired', expiredState)).status).toBe(400);
    expect(calls.length).toBe(before + 1); // hanya registrasi authorize terakhir, 0 exchange
  });

  test('A5/A7/A9: read-model tanpa ciphertext, DB v2:, verify id tak valid ditolak', async () => {
    const row = integrationRow(integrationA);
    expect(row.token.startsWith('v2:')).toBe(true);
    expect(row.customInstanceDetails?.startsWith('v2:')).toBe(true);
    expect(row.providerConfigId).toBeNull();
    expect(row.tokenExpiration).toBeNull();
    expect(row.refreshToken).toBeNull();
    const blob = JSON.parse(await decryptSecret(row.customInstanceDetails!, ENCRYPTION_KEY));
    expect(Object.keys(blob).sort()).toEqual(['client_id', 'client_secret', 'instanceUrl']);
    expect(blob).toMatchObject({ instanceUrl: HOST_A, client_id: CLIENT_ID, client_secret: CLIENT_SECRET });

    const got = await app.request(`/integrations/${integrationA}`, { headers: auth(ownerA, orgA) });
    expect(got.status).toBe(200);
    const gotBody = JSON.stringify(await got.json());
    expect(gotBody).not.toContain(row.customInstanceDetails!);
    expect(gotBody).not.toContain(row.token);
    expect(gotBody).not.toContain(CLIENT_SECRET);
    const list = await app.request('/integrations', { headers: auth(ownerA, orgA) });
    const listBody = JSON.stringify(await list.json());
    expect(listBody).not.toContain(row.customInstanceDetails!);
    expect(listBody).not.toContain(CLIENT_SECRET);
    expect(JSON.parse(listBody).data.integrations.some((i: any) => i.hasCustomInstanceDetails === true)).toBe(true);

    // Provider lain juga tidak boleh mengekspos customInstanceDetails mentah.
    const otherBlob = await encryptSecret('{"nonG2":"rahasia-4ar"}', ENCRYPTION_KEY);
    const other = db.insert(integrations).values({
      id: 'int-4ar-nong2', organizationId: orgA, providerIdentifier: 'slack',
      internalId: 'T99999999ZZ', name: 'Slack Lain', type: 'social',
      token: await encryptSecret('xoxb-4ar', ENCRYPTION_KEY),
      customInstanceDetails: otherBlob, disabled: false, refreshNeeded: false,
    }).returning({ id: integrations.id }).get();
    const gotOther = await app.request(`/integrations/${other.id}`, { headers: auth(ownerA, orgA) });
    const otherBody = JSON.stringify(await gotOther.json());
    expect(otherBody).not.toContain(otherBlob);
    expect(otherBody).toContain('"hasCustomInstanceDetails":true');

    const a = await postAuthorize(ownerA, orgA, HOST_A);
    const state = new URL((await a.json()).data.url).searchParams.get('state')!;
    verifyId = 'bukan-digit';
    expect((await postCallback(ownerA, orgA, 'code-bad-verify', state)).status).toBe(502);
    verifyId = '42';
  });

  test('A9: dua instance accountId sama → dua baris tak tertukar; reconnect → satu baris', async () => {
    resetFixtures();
    const a = await postAuthorize(ownerA, orgA, HOST_B);
    const state = new URL((await a.json()).data.url).searchParams.get('state')!;
    const cb = await postCallback(ownerA, orgA, 'code-b', state);
    expect(cb.status).toBe(201);
    integrationB = (await cb.json()).data.integration.id as string;
    expect(integrationB).not.toBe(integrationA);
    expect(integrationRow(integrationA).internalId).toBe(`42@${HOST_A}`);
    expect(integrationRow(integrationB).internalId).toBe(`42@${HOST_B}`);

    const pA = insertPost(integrationA);
    expect(await runner.processClaimed(postRow(pA))).toBe('published');
    expect(statusCalls().every((c) => c.url === `https://${HOST_A}${G2_MASTODON_PATHS.statuses}`)).toBe(true);
    expect(statusCalls()[0].headers.authorization).toBe(`Bearer ${TOKEN_A}`);

    resetFixtures();
    const pB = insertPost(integrationB);
    expect(await runner.processClaimed(postRow(pB))).toBe('published');
    expect(statusCalls().every((c) => c.url === `https://${HOST_B}${G2_MASTODON_PATHS.statuses}`)).toBe(true);
    expect(statusCalls()[0].headers.authorization).toBe(`Bearer ${TOKEN_B}`);

    const reconnect = await postAuthorize(ownerA, orgA, HOST_A);
    const rState = new URL((await reconnect.json()).data.url).searchParams.get('state')!;
    const rCb = await postCallback(ownerA, orgA, 'code-reconnect', rState);
    expect(rCb.status).toBe(200);
    expect((await rCb.json()).data.integration.id).toBe(integrationA);
    const count = db.select().from(integrations)
      .where(and(eq(integrations.organizationId, orgA), eq(integrations.providerIdentifier, 'mastodon'), isNull(integrations.deletedAt)))
      .all();
    expect(count).toHaveLength(2);
  });

  test('A10/A11/A12: publish sukses bukti id, URL dari origin tersimpan, media/host/batas ditolak 0 hit', async () => {
    resetFixtures();
    webhooks.events.length = 0;
    const p = insertPost(integrationA);
    expect(await runner.processClaimed(postRow(p))).toBe('published');
    expect(postRow(p)).toMatchObject({
      state: 'PUBLISHED', releaseURL: `https://${HOST_A}/statuses/9001`, releaseId: '9001',
    });
    expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(true);
    expect(statusCalls()).toHaveLength(1);
    expect(statusCalls()[0].method).toBe('POST');
    expect(statusCalls()[0].headers.authorization).toBe(`Bearer ${TOKEN_A}`);
    expect(new URLSearchParams(statusCalls()[0].body).toString()).toBe('status=Halo+Mastodon+dari+Penglaris+AI&visibility=public');
    expect(statusCalls()[0].url).not.toContain(TOKEN_A);

    const badPayloads: Record<string, unknown>[] = [
      { image: '["foto"]' },
      { settings: JSON.stringify({ media: [{ path: 'x' }] }) },
      { settings: JSON.stringify({ media_ids: ['1'] }) },
      { settings: JSON.stringify({ instanceUrl: HOST_B }) },
      { settings: JSON.stringify({ host: HOST_B }) },
      { settings: JSON.stringify({ url: `https://${HOST_B}` }) },
      { content: 'x'.repeat(501) },
      { content: '   ' },
    ];
    for (const extra of badPayloads) {
      resetFixtures();
      const bad = insertPost(integrationA, extra);
      expect(await runner.processClaimed(postRow(bad))).toBe('failed');
      expect(statusCalls()).toHaveLength(0);
    }
  });

  test('A10: id tak valid / tanpa id / 3xx → ERROR tanpa PUBLISHED/webhook, 3xx tepat 1 hit', async () => {
    const badIds: unknown[] = [
      undefined, '', 'abc', '1/../2', '1/2', '1?x=2', '١٢٣', '9001.5', null, 12345,
    ];
    for (const id of badIds) {
      resetFixtures();
      webhooks.events.length = 0;
      statusesResponse = id === undefined ? { url: 'https://x.example' } : { id, url: 'https://x.example/1' };
      const p = insertPost(integrationA);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
      expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(false);
    }
    for (const code of [301, 302, 303, 307, 308]) {
      resetFixtures();
      redirectByPath[G2_MASTODON_PATHS.statuses] = `https://${HOST_A}/other`;
      statusCodeByPath[G2_MASTODON_PATHS.statuses] = code;
      const p = insertPost(integrationA);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(statusCalls()).toHaveLength(1);
      expect(calls.some((c) => c.url.endsWith('/other'))).toBe(false);
    }
    resetFixtures();
  });

  test('A2/A3/A8: allowlist parse, flip DNS POST publish 0 hit, blob dihapus + env ter-set → ERROR 0 hit', async () => {
    const { buildUrl } = (publisher as any).pinned;
    expect(() => buildUrl(HOST_A, '/api/v1/statuses')).not.toThrow();
    for (const path of ['/api/v1/statuses?x=1', '/api/v1/statuses/../apps', '/api/v1/media']) {
      expect(() => buildUrl(HOST_A, path)).toThrow(/invalid g2-mastodon path/);
    }
    expect(() => buildUrl('localhost', G2_MASTODON_PATHS.statuses)).toThrow();
    expect(() => buildUrl('https://evil.example/path', G2_MASTODON_PATHS.statuses)).toThrow();
    expect(buildUrl(HOST_A, G2_MASTODON_PATHS.statuses).origin).toBe(`https://${HOST_A}`);

    // Flip DNS publik → privat antara checker dan connect pada POST publish:
    // resolver connect-time menolak, server transport 0 hit (pola S1a/phase4ak M4).
    let resolves = 0;
    const flip: ResolveImpl = async () => {
      resolves++;
      return [{ address: resolves === 1 ? '93.184.215.14' : '127.0.0.1', family: 4 }];
    };
    let transportHits = 0;
    const flipTransport = (async (input: any, init?: any) => {
      const connectRecords = await flip(String(input), { all: true });
      if (connectRecords[0].address === '127.0.0.1') {
        const err = new Error('BLOCKED_URL') as SafeFetchError;
        throw err;
      }
      transportHits++;
      return fetchImpl(input, init);
    }) as unknown as typeof fetch;
    const flipPublisher = new MastodonFamilyPublisher({
      db, encryptionKey: ENCRYPTION_KEY,
      env: {}, fetchImpl: flipTransport, resolveImpl: flip,
    });
    const row = integrationRow(integrationA);
    let caught: unknown;
    try {
      await flipPublisher.publish(
        { id: 'p-flip', organizationId: orgA, integrationId: integrationA, content: 'tes flip', settings: null } as any,
        row as any, null,
      );
    } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(Error);
    expect(transportHits).toBe(0);
    expect(resolves).toBeGreaterThanOrEqual(2);

    // Env MASTODON_CLIENT_* ter-set + blob dihapus → ERROR jujur, 0 egress.
    const rowBefore = integrationRow(integrationA);
    const savedBlob = rowBefore.customInstanceDetails;
    db.update(integrations).set({ customInstanceDetails: null }).where(eq(integrations.id, integrationA)).run();
    resetFixtures();
    const p = insertPost(integrationA);
    expect(await runner.processClaimed(postRow(p))).toBe('failed');
    expect(calls).toHaveLength(0);
    db.update(integrations).set({ customInstanceDetails: savedBlob }).where(eq(integrations.id, integrationA)).run();
  });

  test('A7 per-identifier: batas teks 500 vs 5000 untuk keempat identifier', async () => {
    resetFixtures();
    let accountNo = 77;
    for (const [identifier, limit] of [['mastodon', 500], ['akkoma', 5000], ['friendica', 5000], ['gotosocial', 5000]] as const) {
      const row = db.insert(integrations).values({
        id: `int-4ar-${identifier}`, organizationId: orgA, providerIdentifier: identifier,
        internalId: `${accountNo++}@${HOST_A}`, name: identifier, type: 'social',
        token: await encryptSecret(TOKEN_A, ENCRYPTION_KEY),
        customInstanceDetails: await encryptSecret(
          JSON.stringify({ instanceUrl: HOST_A, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }),
          ENCRYPTION_KEY,
        ),
        disabled: false, refreshNeeded: false,
      }).returning({ id: integrations.id }).get();
      const ok = insertPost(row.id, { content: 'x'.repeat(limit) });
      expect(await runner.processClaimed(postRow(ok))).toBe('published');
      resetFixtures();
      const tooLong = insertPost(row.id, { content: 'x'.repeat(limit + 1) });
      expect(await runner.processClaimed(postRow(tooLong))).toBe('failed');
      expect(statusCalls()).toHaveLength(0);
      resetFixtures();
    }
  });

  test('A3/A12: 401 → satu egress ERROR, error generik tanpa token/body', async () => {
    resetFixtures();
    statusCodeByPath[G2_MASTODON_PATHS.statuses] = 401;
    const p = insertPost(integrationA);
    expect(await runner.processClaimed(postRow(p))).toBe('failed');
    expect(statusCalls()).toHaveLength(1);
    const captured: string[] = [];
    const orig = console.error;
    console.error = (...args: any[]) => { captured.push(args.join(' ')); };
    try {
      statusCodeByPath[G2_MASTODON_PATHS.statuses] = 500;
      const p2 = insertPost(integrationA);
      expect(await runner.processClaimed(postRow(p2))).toBe('failed');
    } finally {
      console.error = orig;
      resetFixtures();
    }
    const joined = captured.join('\n');
    for (const secret of [TOKEN_A, CLIENT_SECRET, HOST_A]) expect(joined).not.toContain(secret);
    expect(new G2InstanceError().message).not.toContain(TOKEN_A);
  });

  test('A3/A14: server tangkap lokal — 307 no-follow tepat 1 hit, flip DNS BLOCKED_URL 0 hit', async () => {
    // Harness transport saja: allowLoopbackHttp TRUE HANYA di sini, tidak pernah di G2 produksi.
    let hits = 0;
    const server: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: async (req) => {
        hits++;
        if (new URL(req.url).pathname === '/redirect') {
          return new Response('{}', { status: 307, headers: { Location: `http://localhost:${server.port}/second` } });
        }
        return new Response('{"id":"1"}', { status: 200 });
      },
    });
    const env = { SSRF_ALLOWED_PRIVATE_CIDRS: '127.0.0.1/32' };
    const consistent: ResolveImpl = async () => [{ address: '127.0.0.1', family: 4 }];
    const init = {
      method: 'POST', headers: { Authorization: `Bearer ${TOKEN_A}` },
      body: 'status=x&visibility=public',
      timeoutMs: 10_000, maxBytes: 1024, allowLoopbackHttp: true, followRedirects: false,
    };
    try {
      const noFollow = await safeFetch(`http://localhost:${server.port}/redirect`, init,
        { env, resolveImpl: consistent });
      expect(noFollow.status).toBe(307);
      expect(hits).toBe(1);
      let resolves = 0;
      const flip: ResolveImpl = async () => {
        resolves++;
        return [{ address: resolves === 1 ? '93.184.215.14' : '127.0.0.1', family: 4 }];
      };
      let blocked: unknown;
      try {
        await safeFetch(`http://localhost:${server.port}/posts`, init, { env: {}, resolveImpl: flip });
      } catch (e) { blocked = e; }
      expect(blocked).toBeInstanceOf(Error);
      expect((blocked as SafeFetchError).code).toBe('BLOCKED_URL');
      expect(hits).toBe(1);
      expect(resolves).toBeGreaterThanOrEqual(2);
    } finally {
      server.stop(true);
    }
  });
});
