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
import { normalizeG2InstanceHost } from './lib/g2-instance-host';
import {
  G2_MISSKEY_PATHS,
  G2_MISSKEY_STATE_KEY_PREFIX,
  G2_MISSKEY_STATE_TTL_SECONDS,
} from './lib/g2-misskey';
import { safeFetch, type ResolveImpl, type SafeFetchError } from './lib/safe-fetch';
import { G2MisskeyConnectService } from './services/g2-misskey-connect-service';
import { IntegrationService } from './services/integration-service';
import { JobRunner } from './services/job-runner';
import { MisskeyFamilyPublisher } from './services/misskey-family-publisher';
import { NotificationService } from './services/notification-service';
import { ProviderPublisher } from './services/provider-publisher';
import type { DispatchResult } from './services/webhook-dispatch-service';
import { WebhookDispatchService } from './services/webhook-dispatch-service';

const JWT_SECRET = 'pm0001-phase4as-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const HOST_A = 'misskey-a.example';
const HOST_B = 'sharkey-b.example';
const TOKEN_A = 'misskey-token-rahasia-4as';
const TOKEN_B = 'sharkey-token-rahasia-4as';
const ACCOUNT_ID = 'A8B9C0D1E2F3G4H5J6K7';
const NOTE_ID = 'N9X8Y7Z6W5V4U3T2S1R0';
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}
const calls: Call[] = [];
let metaResponse: unknown = { version: '2024.10.1', features: { notes: 1 } };
let checkResponse: unknown = {
  ok: true, token: TOKEN_A,
  user: { id: ACCOUNT_ID, name: 'Akun 4as', username: 'akun4as', avatarUrl: 'https://cdn.example/a.png' },
};
let noteResponse: unknown = {
  createdNote: { id: NOTE_ID, url: 'https://evil.example/notes/forged' },
};
let statusCodeByPath: Record<string, number> = {};
let redirectByPath: Record<string, string> = {};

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
  if (parsed.pathname === G2_MISSKEY_PATHS.meta) {
    return new Response(JSON.stringify(metaResponse), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (/\/api\/miauth\/[a-f0-9]{32}\/check$/.test(parsed.pathname)) {
    const resp = parsed.hostname === HOST_B
      ? { ...(checkResponse as any), token: TOKEN_B }
      : checkResponse;
    return new Response(JSON.stringify(resp), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (parsed.pathname === G2_MISSKEY_PATHS.notesCreate) {
    return new Response(JSON.stringify(noteResponse), { status: 200, headers: { 'Content-Type': 'application/json' } });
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
let connectService: G2MisskeyConnectService;
let publisher: MisskeyFamilyPublisher;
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
const prevMisskeyToken = process.env.MISSKEY_ACCESS_TOKEN;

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
async function postAuthorize(user: { cookie: string }, orgId: string, instance: string, identifier = 'misskey', extra: Record<string, unknown> = {}) {
  return app.request(`/integrations/social/${identifier}/authorize`, {
    method: 'POST', headers: auth(user, orgId),
    body: JSON.stringify({ instance, ...extra }),
  });
}
async function postCallback(user: { cookie: string }, orgId: string, code: string, state: string, identifier = 'misskey', extra: Record<string, unknown> = {}) {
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
  const id = `post-4as-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: orgA, integrationId,
    content: 'Halo Misskey dari Penglaris AI',
    publishDate: new Date(Date.now() - 1000), state: 'QUEUE', group: 'g-4as',
    ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, orgA)).toBe(true);
  return id;
}
function postRow(id: string) { return db.select().from(posts).where(eq(posts.id, id)).get()!; }
function noteCalls() { return calls.filter((c) => c.url.endsWith(G2_MISSKEY_PATHS.notesCreate)); }
function resetFixtures() {
  calls.length = 0;
  statusCodeByPath = {};
  redirectByPath = {};
  metaResponse = { version: '2024.10.1', features: { notes: 1 } };
  checkResponse = {
    ok: true, token: TOKEN_A,
    user: { id: ACCOUNT_ID, name: 'Akun 4as', username: 'akun4as', avatarUrl: 'https://cdn.example/a.png' },
  };
  noteResponse = { createdNote: { id: NOTE_ID, url: 'https://evil.example/notes/forged' } };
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
  connectService = new G2MisskeyConnectService({ ...egress, cache, integrations: integrationService });
  publisher = new MisskeyFamilyPublisher({ db, encryptionKey: ENCRYPTION_KEY, ...egress });
  webhooks = new CapturingDispatcher(db, JWT_SECRET);
  runner = new JobRunner({
    db, enabled: false, notificationService: new NotificationService(db), webhookDispatcher: webhooks,
    publisher: new ProviderPublisher({ misskey: publisher, sharkey: publisher }),
  });
  app = createApp({
    db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY, cacheStore: cache,
    g2MisskeyConnectService: connectService, webhookDispatcher: webhooks,
  });

  ownerA = await register('g2b-owner@contoh.id');
  peerA = await register('g2b-peer@contoh.id');
  noPerm = await register('g2b-noperm@contoh.id');
  unpaid = await register('g2b-unpaid@contoh.id');
  orgA = await createOrg(ownerA.cookie, 'Org Misskey G2b');
  orgUnpaid = await createOrg(unpaid.cookie, 'Org Misskey Tanpa Langganan');
  db.insert(subscriptions)
    .values({ id: 'sub-4as-a', organizationId: orgA, subscriptionTier: 'PRO', totalChannels: 10 })
    .run();

  const ownerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'owner'), isNull(appRoles.organizationId))).get()!.id;
  const emptyRole = db.insert(appRoles)
    .values({ key: 'g2b-no-channels', name: 'Tanpa Izin Channel', isSystem: false })
    .returning({ id: appRoles.id }).get().id;
  db.insert(userOrganizations).values([
    { userId: peerA.userId, organizationId: orgA, roleId: ownerRole, disabled: false },
    { userId: noPerm.userId, organizationId: orgA, roleId: emptyRole, disabled: false },
  ]).run();

  process.env.MISSKEY_ACCESS_TOKEN = 'env-misskey-token-4as';

  const a = await postAuthorize(ownerA, orgA, HOST_A);
  expect(a.status).toBe(200);
  const stateA = new URL((await a.json()).data.url).pathname.split('/').pop()!;
  const ca = await postCallback(ownerA, orgA, stateA, stateA);
  expect(ca.status).toBe(201);
  integrationA = (await ca.json()).data.integration.id as string;
});

afterAll(() => {
  local.close();
  if (prevBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL; else process.env.PUBLIC_BASE_URL = prevBaseUrl;
  if (prevFrontendUrl === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = prevFrontendUrl;
  if (prevEncKey === undefined) delete process.env.ENCRYPTION_KEY; else process.env.ENCRYPTION_KEY = prevEncKey;
  if (prevMisskeyToken === undefined) delete process.env.MISSKEY_ACCESS_TOKEN; else process.env.MISSKEY_ACCESS_TOKEN = prevMisskeyToken;
});

describe('Phase 4as — G2b Misskey-API teks-saja', () => {
  test('A1: tabel validator G2-H (reuse tanpa regresi)', () => {
    for (const [input, expected] of [
      ['misskey.io', 'misskey.io'], ['https://misskey.io', 'misskey.io'],
      ['https://misskey.io:443', 'misskey.io'], ['https://MISSKEY.IO/', 'misskey.io'],
      ['misskey.io.', 'misskey.io'], ['münchen.example', 'xn--mnchen-3ya.example'],
    ] as const) expect(normalizeG2InstanceHost(input)).toBe(expected);
    for (const input of [
      'http://misskey.io', 'https://misskey.io:8443', 'https://1.2.3.4', 'https://[::1]',
      'localhost', 'x.localhost', 'host.docker.internal', 'intranet',
      'https://u:p@misskey.io', 'https://misskey.io/path', 'https://misskey.io?x=1',
      'bad_host.example', 'a..example', 'https://misskey.io..',
    ]) expect(() => normalizeG2InstanceHost(input)).toThrow();
  });

  test('A4/A6/A7/A9/A13: probe meta, MiAuth ter-encode, code===state, check, blob {instanceUrl}', async () => {
    resetFixtures();
    cache.ttls.length = 0;
    const res = await postAuthorize(ownerA, orgA, HOST_A);
    expect(res.status).toBe(200);
    expect(cache.ttls[cache.ttls.length - 1]).toBe(G2_MISSKEY_STATE_TTL_SECONDS);
    const authBody = await res.json();
    const url = new URL(authBody.data.url);
    expect(url.origin).toBe(`https://${HOST_A}`);
    expect(url.pathname).toMatch(/^\/miauth\/[a-f0-9]{32}$/);
    expect(url.searchParams.get('name')).toBe('Penglaris AI');
    expect(url.searchParams.get('callback')).toBe('https://app.contoh.id/integrations/social/misskey');
    expect(url.searchParams.get('permission')).toBe('write:notes,read:account');
    const state = url.pathname.split('/').pop()!;
    expect(await cache.get(`${G2_MISSKEY_STATE_KEY_PREFIX}${state}`)).toMatchObject({
      orgId: orgA, userId: ownerA.userId, identifier: 'misskey', hostnameKanonis: HOST_A,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://${HOST_A}${G2_MISSKEY_PATHS.meta}`);
    expect(calls[0].method).toBe('POST');
    expect(JSON.parse(calls[0].body)).toEqual({ detail: false });

    expect((await postCallback(ownerA, orgA, 'kode-lain', state)).status).toBe(400);
    expect((await postCallback(ownerA, orgA, state, 'z'.repeat(32))).status).toBe(400);
    const cb = await postCallback(ownerA, orgA, state, state);
    expect(cb.status).toBe(200);
    const check = calls.find((c) => c.url === `https://${HOST_A}/api/miauth/${state}/check`)!;
    expect(check.method).toBe('POST');
    expect(check.body).toBe('{}');
    expect(check.headers.authorization).toBeUndefined();
    const body = await cb.json();
    expect(body.data.integration.internalId).toBe(`${ACCOUNT_ID}@${HOST_A}`);
    expect(body.data.integration).not.toHaveProperty('token');
    expect(JSON.stringify(body)).not.toContain(TOKEN_A);
    const row = integrationRow(integrationA);
    expect(row.token.startsWith('v2:')).toBe(true);
    expect(row.customInstanceDetails?.startsWith('v2:')).toBe(true);
    expect(row.providerConfigId).toBeNull();
    expect(row.tokenExpiration).toBeNull();
    expect(row.refreshToken).toBeNull();
    expect(JSON.parse(await decryptSecret(row.customInstanceDetails!, ENCRYPTION_KEY))).toEqual({ instanceUrl: HOST_A });
    await expect(decryptSecret(row.token, ENCRYPTION_KEY)).resolves.toBe(TOKEN_A);
  });

  test('A7/A13: probe meta tervalidasi, host asing ditolak 0 hit, version >64 / ok:false ditolak', async () => {
    resetFixtures();
    expect((await postAuthorize(ownerA, orgA, 'localhost')).status).toBe(400);
    expect((await postAuthorize(ownerA, orgA, 'https://127.0.0.1')).status).toBe(400);
    expect(calls).toHaveLength(0);
    metaResponse = { version: 'x'.repeat(65) };
    expect((await postAuthorize(ownerA, orgA, HOST_A)).status).toBe(502);
    metaResponse = { features: {} };
    expect((await postAuthorize(ownerA, orgA, HOST_A)).status).toBe(502);
    metaResponse = { version: '2024.10.1' };
    const a = await postAuthorize(ownerA, orgA, HOST_A);
    const state = new URL((await a.json()).data.url).pathname.split('/').pop()!;
    checkResponse = { ok: false, error: { code: 'DENIED' } };
    expect((await postCallback(ownerA, orgA, state, state)).status).toBe(502);
    resetFixtures();
  });

  test('A4: gate 401/403/402/CSRF + body strict authorize/callback', async () => {
    resetFixtures();
    expect((await app.request('/integrations/social/misskey/authorize', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instance: HOST_A }),
    })).status).toBe(401);
    expect((await postAuthorize(noPerm, orgA, HOST_A)).status).toBe(403);
    expect((await postAuthorize(unpaid, orgUnpaid, HOST_A)).status).toBe(402);
    expect((await postCallback(unpaid, orgUnpaid, 'a'.repeat(32), 'a'.repeat(32))).status).toBe(402);
    const noCsrf = await app.request('/integrations/social/misskey/authorize', {
      method: 'POST', headers: cookieAuth(ownerA, orgA, false),
      body: JSON.stringify({ instance: HOST_A }),
    });
    expect([401, 403]).toContain(noCsrf.status);
    expect((await postAuthorize(ownerA, orgA, HOST_A, 'misskey', { host: 'x' })).status).toBe(400);
    expect((await postCallback(ownerA, orgA, 'x', 'y', 'misskey', { extra: true })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  test('A6: state mismatch lintas-user/replay/paralel/kedaluwarsa', async () => {
    resetFixtures();
    const a = await postAuthorize(ownerA, orgA, HOST_A);
    const state = new URL((await a.json()).data.url).pathname.split('/').pop()!;
    expect((await postCallback(peerA, orgA, state, state)).status).toBe(403);
    const [r1, r2] = await Promise.all([
      postCallback(ownerA, orgA, state, state),
      postCallback(ownerA, orgA, state, state),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 400]);
    expect((await postCallback(ownerA, orgA, state, state)).status).toBe(400);

    const before = calls.length;
    const exp = await postAuthorize(ownerA, orgA, HOST_A);
    const expState = new URL((await exp.json()).data.url).pathname.split('/').pop()!;
    const stored = await cache.get<any>(`${G2_MISSKEY_STATE_KEY_PREFIX}${expState}`);
    await cache.set(`${G2_MISSKEY_STATE_KEY_PREFIX}${expState}`, { ...stored, createdAt: Date.now() - 3_600_001 }, 0.001);
    await new Promise((r) => setTimeout(r, 10));
    expect((await postCallback(ownerA, orgA, expState, expState)).status).toBe(400);
    expect(calls.length).toBe(before + 1); // hanya probe authorize; 0 check
  });

  test('A5: read-model tanpa ciphertext + DB v2:', async () => {
    const got = await app.request(`/integrations/${integrationA}`, { headers: auth(ownerA, orgA) });
    const body = JSON.stringify(await got.json());
    const row = integrationRow(integrationA);
    expect(body).not.toContain(row.customInstanceDetails!);
    expect(body).not.toContain(TOKEN_A);
    expect(body).toContain('"hasCustomInstanceDetails":true');
    const list = JSON.stringify(await (await app.request('/integrations', { headers: auth(ownerA, orgA) })).json());
    expect(list).not.toContain(row.customInstanceDetails!);
  });

  test('A9: dua instance accountId sama (misskey + sharkey) tak tertukar; reconnect satu baris', async () => {
    resetFixtures();
    const b = await postAuthorize(ownerA, orgA, HOST_B, 'sharkey');
    expect(b.status).toBe(200);
    const stateB = new URL((await b.json()).data.url).pathname.split('/').pop()!;
    const cb = await postCallback(ownerA, orgA, stateB, stateB, 'sharkey');
    expect(cb.status).toBe(201);
    integrationB = (await cb.json()).data.integration.id as string;
    expect(integrationRow(integrationA).internalId).toBe(`${ACCOUNT_ID}@${HOST_A}`);
    expect(integrationRow(integrationB).internalId).toBe(`${ACCOUNT_ID}@${HOST_B}`);

    const pA = insertPost(integrationA);
    expect(await runner.processClaimed(postRow(pA))).toBe('published');
    expect(JSON.parse(noteCalls()[0].body).i).toBe(TOKEN_A);
    expect(noteCalls()[0].url.startsWith(`https://${HOST_A}`)).toBe(true);
    resetFixtures();
    const pB = insertPost(integrationB);
    expect(await runner.processClaimed(postRow(pB))).toBe('published');
    expect(JSON.parse(noteCalls()[0].body).i).toBe(TOKEN_B);
    expect(noteCalls()[0].url.startsWith(`https://${HOST_B}`)).toBe(true);

    const again = await postAuthorize(ownerA, orgA, HOST_A);
    const stateAgain = new URL((await again.json()).data.url).pathname.split('/').pop()!;
    const rCb = await postCallback(ownerA, orgA, stateAgain, stateAgain);
    expect(rCb.status).toBe(200);
    expect((await rCb.json()).data.integration.id).toBe(integrationA);
  });

  test('A10/A11/A12/A13: publish sukses id+URL dari origin tersimpan, media/host/batas 0 hit', async () => {
    resetFixtures();
    webhooks.events.length = 0;
    const p = insertPost(integrationA);
    expect(await runner.processClaimed(postRow(p))).toBe('published');
    expect(postRow(p)).toMatchObject({
      state: 'PUBLISHED', releaseURL: `https://${HOST_A}/notes/${NOTE_ID}`, releaseId: NOTE_ID,
    });
    expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(true);
    expect(noteCalls()).toHaveLength(1);
    expect(noteCalls()[0].method).toBe('POST');
    expect(noteCalls()[0].headers.authorization).toBeUndefined();
    expect(JSON.parse(noteCalls()[0].body)).toEqual({
      i: TOKEN_A, text: 'Halo Misskey dari Penglaris AI', visibility: 'public',
    });
    expect(noteCalls()[0].url).not.toContain(TOKEN_A);

    const badExtras: Record<string, unknown>[] = [
      { image: '["foto"]' },
      { settings: JSON.stringify({ fileIds: ['1'] }) },
      { settings: JSON.stringify({ media: [{ path: 'x' }] }) },
      { settings: JSON.stringify({ instanceUrl: HOST_B }) },
      { settings: JSON.stringify({ host: HOST_B }) },
      { content: 'x'.repeat(3001) },
      { content: '   ' },
    ];
    for (const extra of badExtras) {
      resetFixtures();
      const bad = insertPost(integrationA, extra);
      expect(await runner.processClaimed(postRow(bad))).toBe('failed');
      expect(noteCalls()).toHaveLength(0);
    }
  });

  test('A10/A13: createdNote.id tak valid / tanpa id / 3xx → ERROR, 3xx tepat 1 hit', async () => {
    const badIds: unknown[] = [
      undefined, '', 'x/../y', 'a/b', 'a?b', '١٢٣', 'bad id', 'a'.repeat(65), null, 123,
    ];
    for (const id of badIds) {
      resetFixtures();
      webhooks.events.length = 0;
      noteResponse = id === undefined
        ? { url: 'https://evil.example/notes/1' }
        : { createdNote: { id, url: 'https://evil.example/notes/1' } };
      const p = insertPost(integrationA);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
      expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(false);
    }
    for (const code of [301, 302, 303, 307, 308]) {
      resetFixtures();
      redirectByPath[G2_MISSKEY_PATHS.notesCreate] = `https://${HOST_A}/api/notes/other`;
      statusCodeByPath[G2_MISSKEY_PATHS.notesCreate] = code;
      const p = insertPost(integrationA);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(noteCalls()).toHaveLength(1);
      expect(calls.some((c) => c.url.endsWith('/other'))).toBe(false);
    }
    resetFixtures();
  });

  test('A2/A3/A8: allowlist parse, flip DNS POST notes BLOCKED_URL 0 hit, env-set-blob-deleted 0 hit', async () => {
    const { buildUrl } = (publisher as any).pinned;
    expect(buildUrl(HOST_A, G2_MISSKEY_PATHS.notesCreate).origin).toBe(`https://${HOST_A}`);
    for (const path of ['/api/notes/create?x=1', '/api/meta', '/api/drive/files/create']) {
      expect(() => buildUrl(HOST_A, path)).toThrow(/invalid g2-misskey path/);
    }
    expect(() => buildUrl('localhost', G2_MISSKEY_PATHS.notesCreate)).toThrow();

    let resolves = 0;
    const flip: ResolveImpl = async () => {
      resolves++;
      return [{ address: resolves === 1 ? '93.184.215.14' : '127.0.0.1', family: 4 }];
    };
    let transportHits = 0;
    const flipTransport = (async (input: any, init?: any) => {
      const rec = (await flip(String(input), { all: true }))[0];
      if (rec.address === '127.0.0.1') throw Object.assign(new Error('blocked'), { code: 'BLOCKED_URL' });
      transportHits++;
      return fetchImpl(input, init);
    }) as unknown as typeof fetch;
    const flipPublisher = new MisskeyFamilyPublisher({
      db, encryptionKey: ENCRYPTION_KEY, env: {}, fetchImpl: flipTransport, resolveImpl: flip,
    });
    let caught: unknown;
    try {
      await flipPublisher.publish(
        { id: 'p-flip', organizationId: orgA, integrationId: integrationA, content: 'tes flip', settings: null } as any,
        integrationRow(integrationA) as any, null,
      );
    } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(Error);
    expect(transportHits).toBe(0);
    expect(resolves).toBeGreaterThanOrEqual(2);

    const savedBlob = integrationRow(integrationA).customInstanceDetails;
    db.update(integrations).set({ customInstanceDetails: null }).where(eq(integrations.id, integrationA)).run();
    resetFixtures();
    const p = insertPost(integrationA);
    expect(await runner.processClaimed(postRow(p))).toBe('failed');
    expect(calls).toHaveLength(0);
    db.update(integrations).set({ customInstanceDetails: savedBlob }).where(eq(integrations.id, integrationA)).run();
  });

  test('A3/A12: 401 → satu egress, token field i tidak bocor di log/error/URL', async () => {
    resetFixtures();
    statusCodeByPath[G2_MISSKEY_PATHS.notesCreate] = 401;
    const p = insertPost(integrationA);
    expect(await runner.processClaimed(postRow(p))).toBe('failed');
    expect(noteCalls()).toHaveLength(1);
    const captured: string[] = [];
    const orig = console.error;
    console.error = (...args: any[]) => { captured.push(args.join(' ')); };
    try {
      statusCodeByPath[G2_MISSKEY_PATHS.notesCreate] = 500;
      const p2 = insertPost(integrationA);
      expect(await runner.processClaimed(postRow(p2))).toBe('failed');
    } finally {
      console.error = orig;
      resetFixtures();
    }
    const joined = captured.join('\n');
    for (const secret of [TOKEN_A, HOST_A]) expect(joined).not.toContain(secret);
  });

  test('A3: server tangkap lokal — 307 no-follow tepat 1 hit, flip DNS BLOCKED_URL 0 hit', async () => {
    let hits = 0;
    const server: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: async (req) => {
        hits++;
        if (new URL(req.url).pathname === '/redirect') {
          return new Response('{}', { status: 307, headers: { Location: `http://localhost:${server.port}/second` } });
        }
        return new Response('{"createdNote":{"id":"1"}}', { status: 200 });
      },
    });
    const env = { SSRF_ALLOWED_PRIVATE_CIDRS: '127.0.0.1/32' };
    const consistent: ResolveImpl = async () => [{ address: '127.0.0.1', family: 4 }];
    const init = {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ i: TOKEN_A, text: 'x', visibility: 'public' }),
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
        await safeFetch(`http://localhost:${server.port}/notes`, init, { env: {}, resolveImpl: flip });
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
