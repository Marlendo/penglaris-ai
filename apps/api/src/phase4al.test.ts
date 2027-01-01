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
import {
  createPinnedEgress,
  ProviderHttpError,
  type ProviderEgressDeps,
} from './lib/oauth2-egress';
import {
  buildOAuth2AuthorizeUrl,
  buildOAuth2TokenRequest,
  type HostPinnedOAuthProviderSpec,
} from './lib/oauth2-provider-spec';
import {
  KICK_AUTHORIZE_URL,
  KICK_CALLBACK_PATH,
  KICK_CHAT_URL,
  KICK_OAUTH_SPEC,
  KICK_STATE_KEY_PREFIX,
  KICK_STATE_TTL_SECONDS,
  KICK_TOKEN_URL,
  KICK_USER_INFO_URL,
  TUMBLR_OAUTH_SPEC,
} from './lib/oauth2-providers';
import type { ResolveImpl } from './lib/safe-fetch';
import { ChannelCredentialsService } from './services/channel-credentials-service';
import { IntegrationService } from './services/integration-service';
import { JobRunner } from './services/job-runner';
import { KickOAuthService } from './services/kick-oauth-service';
import { KickPublisher } from './services/kick-publisher';
import { NotificationService } from './services/notification-service';
import { ProviderPublisher } from './services/provider-publisher';
import { TumblrPublisher } from './services/tumblr-publisher';
import type { DispatchResult } from './services/webhook-dispatch-service';
import { WebhookDispatchService } from './services/webhook-dispatch-service';

const JWT_SECRET = 'pm0001-phase4al-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const CLIENT_ID = 'kick-client-4al';
const CLIENT_SECRET = 'kick-secret-4al';
const ACCESS_TOKEN = 'kick-access-4al';
const REFRESH_TOKEN = 'kick-refresh-4al';
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];

const SYNTHETIC_TOKEN = 'https://oauth.synthetic.test/token';
const SYNTHETIC_USERINFO = 'https://oauth.synthetic.test/userinfo';
const SYNTHETIC_PUBLISH = 'https://oauth.synthetic.test/publish';
const SYNTHETIC_SPEC: HostPinnedOAuthProviderSpec = {
  identifier: 'synthetic',
  displayName: 'Synthetic',
  authorizeUrl: 'https://oauth.synthetic.test/authorize',
  tokenUrl: SYNTHETIC_TOKEN,
  userInfoUrl: SYNTHETIC_USERINFO,
  callbackPath: '/integrations/social/synthetic',
  scopes: ['read', 'write'],
  scopeSeparator: ',',
  stateTtlSeconds: 3600,
  stateKeyPrefix: 'oauth:state:synthetic:',
  authResponseMaxBytes: 64 * 1024,
  publishResponseMaxBytes: 2 * 1024 * 1024,
  tokenAuth: 'basic',
  tokenContentType: 'json',
  tokenScopeOnRefresh: true,
  pkce: true,
  authorizeParams: { duration: 'permanent' },
  parseUserInfo: (info) => ({
    internalId: (info as any)?.user?.id,
    name: (info as any)?.user?.name,
    picture: (info as any)?.user?.picture,
    profile: (info as any)?.user?.handle,
  }),
  assertInternalId: (id) => {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('invalid id');
    return id;
  },
  errorText: 'Autentikasi Synthetic tidak berhasil.',
};

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}
const calls: Call[] = [];
let chatStatus = 200;
let chatRedirect: string | undefined;
let chatResponse: unknown = { data: { message_id: 'msg-4al-1' } };
let tokenStatus = 200;
let refreshStatus = 200;
let onRefreshGrant: (() => Promise<void>) | undefined;
let syntheticTokenStatus = 200;

const fetchImpl = (async (input: any, init?: any) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  const body = typeof init?.body === 'string' ? init.body : '';
  calls.push({ url, method, headers, body });
  const form = new URLSearchParams(body);

  if (url === KICK_TOKEN_URL) {
    if (tokenStatus !== 200) return new Response('{}', { status: tokenStatus });
    if (form.get('grant_type') === 'refresh_token') {
      if (onRefreshGrant) await onRefreshGrant();
      if (refreshStatus !== 200) return new Response('{}', { status: refreshStatus });
      return new Response(JSON.stringify({
        access_token: 'kick-access-baru-4al', refresh_token: 'kick-refresh-baru-4al', expires_in: 3600,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN, expires_in: 3600,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url === KICK_USER_INFO_URL) {
    return new Response(JSON.stringify({
      data: [{ user_id: 424242, name: 'streamer4al', profile_picture: 'https://kick.com/a.png' }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url === KICK_CHAT_URL) {
    if (chatRedirect) return new Response('{}', { status: chatStatus, headers: { Location: chatRedirect } });
    if (chatStatus !== 200) return new Response('{}', { status: chatStatus });
    return new Response(JSON.stringify(chatResponse), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url === SYNTHETIC_TOKEN) {
    if (syntheticTokenStatus !== 200) return new Response('{}', { status: syntheticTokenStatus });
    return new Response(JSON.stringify({ access_token: 'synth-access', expires_in: 3600 }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url === SYNTHETIC_USERINFO) {
    return new Response(JSON.stringify({ user: { id: 'synth-user', name: 'Synth', handle: 'synth4al' } }), {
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
let kickOAuth: KickOAuthService;
let kickPublisher: KickPublisher;
let runner: JobRunner;
let webhooks: CapturingDispatcher;
const egress: ProviderEgressDeps = { env: { ...process.env }, fetchImpl, resolveImpl: RESOLVE };

let orgA: string;
let orgB: string;
let orgC: string;
let orgD: string;
let configA: string;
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
    .values({ id: `sub-4al-${orgId}`, organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 10 })
    .run();
}
async function authorize(user: { cookie: string }, orgId: string, configId = configA) {
  const res = await app.request(
    `${KICK_CALLBACK_PATH}/authorize?configId=${encodeURIComponent(configId)}`,
    { headers: bearerAuth(user, orgId) },
  );
  return { res, body: await res.json() };
}
async function callback(user: { cookie: string }, orgId: string, code: string, state: string, useCookie = false) {
  return app.request(`${KICK_CALLBACK_PATH}/callback`, {
    method: 'POST',
    headers: useCookie ? cookieAuth(user, orgId) : auth(user, orgId),
    body: JSON.stringify({ code, state }),
  });
}
function kickIntegrationRow(orgId = orgA) {
  return db.select().from(integrations)
    .where(and(eq(integrations.organizationId, orgId), eq(integrations.providerIdentifier, 'kick')))
    .get();
}
function insertPost(integrationId: string, extra: Record<string, unknown> = {}): string {
  const id = `post-4al-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: orgA, integrationId,
    content: 'Halo dari Kick', publishDate: new Date(Date.now() - 1000),
    state: 'QUEUE', group: 'g-4al', ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, orgA)).toBe(true);
  return id;
}
function postRow(id: string) { return db.select().from(posts).where(eq(posts.id, id)).get()!; }
function chatCalls() { return calls.filter((c) => c.url === KICK_CHAT_URL); }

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
  kickOAuth = new KickOAuthService({ credentials, integrations: integrationService, cache, ...egress });
  kickPublisher = new KickPublisher({ db, encryptionKey: ENCRYPTION_KEY, credentialsService: credentials, integrationService, ...egress });
  webhooks = new CapturingDispatcher(db, JWT_SECRET);
  const notifications = new NotificationService(db);
  runner = new JobRunner({
    db, enabled: false, notificationService: notifications, credentialsService: credentials,
    webhookDispatcher: webhooks,
    publisher: new ProviderPublisher({
      tumblr: new TumblrPublisher({ db, encryptionKey: ENCRYPTION_KEY, credentialsService: credentials, ...egress }),
      kick: kickPublisher,
    }),
  });
  app = createApp({
    db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY, cacheStore: cache,
    oauth2Services: [kickOAuth], notificationService: notifications, webhookDispatcher: webhooks,
  });

  ownerA = await register('kick-owner-a@contoh.id');
  peerA = await register('kick-peer-a@contoh.id');
  ownerB = await register('kick-owner-b@contoh.id');
  noPerm = await register('kick-noperm@contoh.id');
  unpaid = await register('kick-unpaid@contoh.id');
  superAdmin = await register('kick-superadmin@contoh.id');
  orgA = await createOrg(ownerA.cookie, 'Org Kick A');
  orgB = await createOrg(ownerB.cookie, 'Org Kick B');
  orgC = await createOrg(unpaid.cookie, 'Org Kick Tanpa Langganan C');
  orgD = await createOrg(superAdmin.cookie, 'Org Kick SuperAdmin D');
  provisionSubscription(orgA);
  provisionSubscription(orgB);

  const ownerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'owner'), isNull(appRoles.organizationId))).get()!.id;
  const emptyRole = db.insert(appRoles)
    .values({ key: 'kick-no-channels', name: 'Tanpa Izin Channel', isSystem: false })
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
      organizationId: orgA, identifier: 'kick', name: 'App Kick A', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: `https://app.contoh.id${KICK_CALLBACK_PATH}`,
      scopes: 'chat:write user:read channel:read', version: 'v1',
    },
    {
      organizationId: orgA, identifier: 'kick', name: 'App Kick Jahat', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: 'https://evil.example/steal', version: 'v1',
    },
    {
      organizationId: orgC, identifier: 'kick', name: 'App Kick C', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: `https://app.contoh.id${KICK_CALLBACK_PATH}`, version: 'v1',
    },
    {
      organizationId: orgD, identifier: 'kick', name: 'App Kick D', enabled: true,
      clientId: encryptedClientId, clientSecret: encryptedSecret,
      redirectUri: `https://app.contoh.id${KICK_CALLBACK_PATH}`, version: 'v1',
    },
  ]).returning({ id: orgProviderConfigurations.id }).all();
  configA = inserted[0].id;
});

afterAll(() => {
  local.close();
  if (prevBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL; else process.env.PUBLIC_BASE_URL = prevBaseUrl;
  if (prevFrontendUrl === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = prevFrontendUrl;
  if (prevEncKey === undefined) delete process.env.ENCRYPTION_KEY; else process.env.ENCRYPTION_KEY = prevEncKey;
});

describe('Phase 4al — framework OAuth2 host-tetap & channel bukti Kick', () => {
  test('parameterisasi spec: form/body, basic/json, PKCE, scopeSeparator, callbackPath', async () => {
    const kickUrl = await buildOAuth2AuthorizeUrl(KICK_OAUTH_SPEC, {
      clientId: CLIENT_ID, redirectUri: `https://app.contoh.id${KICK_CALLBACK_PATH}`, state: 'a'.repeat(32),
      codeVerifier: 'v'.repeat(64),
    });
    const kickParsed = new URL(kickUrl);
    expect(`${kickParsed.origin}${kickParsed.pathname}`).toBe(KICK_AUTHORIZE_URL);
    expect(kickParsed.searchParams.get('scope')).toBe('chat:write user:read channel:read');
    expect(kickParsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(kickParsed.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const kickToken = buildOAuth2TokenRequest(KICK_OAUTH_SPEC, {
      grantType: 'authorization_code', clientId: CLIENT_ID, clientSecret: CLIENT_SECRET,
      code: 'c', redirectUri: `https://app.contoh.id${KICK_CALLBACK_PATH}`, codeVerifier: 'v'.repeat(64),
    });
    expect(kickToken.contentType).toBe('application/x-www-form-urlencoded');
    expect(kickToken.body).toContain('code_verifier=');
    expect(kickToken.body).toContain('client_secret=');

    const synthUrl = await buildOAuth2AuthorizeUrl(SYNTHETIC_SPEC, {
      clientId: 'sid', redirectUri: 'https://app.contoh.id/integrations/social/synthetic',
      state: 'b'.repeat(32), codeVerifier: 'w'.repeat(64),
    });
    const synthParsed = new URL(synthUrl);
    expect(synthParsed.searchParams.get('scope')).toBe('read,write');
    expect(synthParsed.searchParams.get('duration')).toBe('permanent');
    const synthToken = buildOAuth2TokenRequest(SYNTHETIC_SPEC, {
      grantType: 'refresh_token', clientId: 'sid', clientSecret: 'ssecret', refreshToken: 'r',
      scope: 'read,write',
    });
    expect(synthToken.contentType).toBe('application/json');
    expect(synthToken.headers.Authorization).toMatch(/^Basic /);
    expect(JSON.parse(synthToken.body)).toEqual({
      grant_type: 'refresh_token', refresh_token: 'r', scope: 'read,write',
    });
  });

  test('allowlist host per provider: host asing ditolak sebelum fetch (0 hit)', async () => {
    calls.length = 0;
    const kickEgress = createPinnedEgress(
      {
        identifier: 'kick', allowedUrls: [KICK_CHAT_URL, KICK_TOKEN_URL, KICK_USER_INFO_URL],
        authResponseMaxBytes: 64 * 1024, publishResponseMaxBytes: 2 * 1024 * 1024,
      },
      egress,
    );
    const tumblrEgress = createPinnedEgress(
      {
        identifier: 'tumblr', allowedUrls: [TUMBLR_OAUTH_SPEC.tokenUrl],
        allowedPatterns: [/^https:\/\/api\.tumblr\.com\/v2\/blog\/[a-z0-9][a-z0-9-]{0,127}\/posts$/],
        authResponseMaxBytes: 64 * 1024, publishResponseMaxBytes: 2 * 1024 * 1024,
      },
      egress,
    );
    for (const e of [kickEgress, tumblrEgress]) {
      expect(() => e.assertUrl('https://evil.example/posts', 1024)).toThrow();
      await expect(e.jsonFetch('https://evil.example/token', { method: 'POST', body: 'x' }))
        .rejects.toThrow(/invalid .* endpoint/);
      await expect(e.multipartFetch('https://evil.example/posts', {
        body: new Uint8Array([1]), contentType: 'multipart/form-data; boundary=x',
        headers: {}, timeoutMs: 30_000,
      })).rejects.toThrow(/invalid .* endpoint/);
    }
    expect(() => kickEgress.assertUrl(KICK_CHAT_URL, 1024)).not.toThrow();
    expect(() => tumblrEgress.assertUrl('https://api.tumblr.com/v2/blog/ok-blog/posts', 1024)).not.toThrow();
    expect(() => tumblrEgress.assertUrl('https://api.tumblr.com/v2/blog/-bad/posts', 1024)).toThrow();
    expect(calls).toHaveLength(0);
  });

  test('Kick connect sukses: PKCE S256, state TTL/bind org+user, v2:, replay/gate 401/403/402/CSRF', async () => {
    calls.length = 0;
    cache.ttls.length = 0;
    const { res, body } = await authorize(ownerA, orgA);
    expect(res.status).toBe(200);
    expect(cache.ttls[cache.ttls.length - 1]).toBe(KICK_STATE_TTL_SECONDS);
    const parsed = new URL(body.data.url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(KICK_AUTHORIZE_URL);
    expect(parsed.searchParams.get('redirect_uri')).toBe(`https://app.contoh.id${KICK_CALLBACK_PATH}`);
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    const state = parsed.searchParams.get('state')!;
    expect(state).toMatch(/^[a-f0-9]{32}$/);
    const stored = await cache.get<any>(`${KICK_STATE_KEY_PREFIX}${state}`);
    expect(stored).toMatchObject({ orgId: orgA, userId: ownerA.userId, providerConfigId: configA });
    expect(stored.codeVerifier).toBeTruthy();

    const cb = await callback(ownerA, orgA, 'kode-kick-4al', state);
    expect(cb.status).toBe(201);
    const cbBody = await cb.json();
    expect(cbBody.data.integration).toMatchObject({ internalId: '424242', name: 'streamer4al', profile: 'streamer4al' });
    expect(cbBody.data.integration).not.toHaveProperty('token');
    expect(JSON.stringify(cbBody)).not.toContain(CLIENT_SECRET);
    expect(JSON.stringify(cbBody)).not.toContain(ACCESS_TOKEN);
    expect(JSON.stringify(cbBody)).not.toContain(state);
    const row = kickIntegrationRow()!;
    expect(row.token.startsWith('v2:')).toBe(true);
    expect(row.refreshToken?.startsWith('v2:')).toBe(true);
    await expect(decryptSecret(row.token, ENCRYPTION_KEY)).resolves.toBe(ACCESS_TOKEN);
    expect(calls.map((c) => c.url)).toEqual([KICK_TOKEN_URL, KICK_USER_INFO_URL]);
    expect(new URLSearchParams(calls[0].body).get('code_verifier')).toBe(stored.codeVerifier);

    // Replay & lintas-user/org
    const before = calls.length;
    expect((await callback(ownerA, orgA, 'kode', state)).status).toBe(400);
    expect((await callback(peerA, orgA, 'kode', state)).status).toBe(400);
    expect(calls.length).toBe(before);
    const { body: auth2 } = await authorize(ownerA, orgA);
    const state2 = new URL(auth2.data.url).searchParams.get('state')!;
    expect((await callback(peerA, orgA, 'kode', state2)).status).toBe(403);
    expect((await callback(ownerB, orgB, 'kode', state2)).status).toBe(403);
    expect(calls.length).toBe(before);

    // Gate 401/403/402/CSRF di KEDUA endpoint
    expect((await app.request('/integrations/social/kick/authorize?configId=' + configA)).status).toBe(401);
    expect((await app.request('/integrations/social/kick/callback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'c', state: state2 }),
    })).status).toBe(401);
    expect((await authorize(noPerm, orgA)).res.status).toBe(403);
    expect((await callback(noPerm, orgA, 'c', state2)).status).toBe(403);
    expect((await authorize(unpaid, orgC)).res.status).toBe(402);
    expect((await callback(unpaid, orgC, 'c', state2)).status).toBe(402);
    expect((await callback(superAdmin, orgD, 'c', state2)).status).toBe(402);
    expect((await app.request('/integrations/social/kick/callback', {
      method: 'POST', headers: cookieAuth(ownerA, orgA, false),
      body: JSON.stringify({ code: 'c', state: state2 }),
    })).status).toBe(403);
    expect((await app.request('/integrations/social/kick/authorize?configId=' + configA, {
      headers: cookieAuth(ownerA, orgA),
    })).status).toBe(200);
    expect((await authorize(ownerA, orgA, 'tidak-ada')).res.status).toBe(409);
    expect((await app.request('/integrations/social/kick/authorize?extra=1', {
      headers: bearerAuth(ownerA, orgA),
    })).status).toBe(400);
    expect(calls.length).toBe(before);
  });

  test('Kick publish teks: body paritas legacy, bukti nyata, media ditolak 0 hit', async () => {
    const row = kickIntegrationRow()!;
    calls.length = 0;
    webhooks.events.length = 0;
    const id = insertPost(row.id, { content: '  Pesan Kick  ' });
    expect(await runner.processClaimed(postRow(id))).toBe('published');
    expect(postRow(id)).toMatchObject({
      state: 'PUBLISHED', releaseURL: 'https://kick.com/streamer4al', releaseId: 'msg-4al-1',
    });
    expect(webhooks.events.map((e) => e.event)).toEqual(['post.published']);
    expect(chatCalls()).toHaveLength(1);
    expect(chatCalls()[0].headers.authorization).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(JSON.parse(chatCalls()[0].body)).toEqual({
      type: 'user', content: 'Pesan Kick', broadcaster_user_id: 424242,
    });
    expect(calls.every((c) => c.url.startsWith('https://api.kick.com/') || c.url === KICK_TOKEN_URL)).toBe(true);

    // Media & caption over-limit → ERROR 0 egress
    calls.length = 0;
    for (const extra of [
      { image: '["foto"]' },
      { settings: JSON.stringify({ media: [{ path: 'x' }] }) },
      { content: 'x'.repeat(501) },
      { content: '' },
    ]) {
      const p = insertPost(row.id, extra);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
    }
    expect(calls).toHaveLength(0);
  });

  test('Kick no-follow publish semua 3xx + tanpa id / 5xx → ERROR, tanpa leg kedua', async () => {
    const row = kickIntegrationRow()!;
    for (const status of [301, 302, 303, 307, 308]) {
      calls.length = 0;
      chatStatus = status;
      chatRedirect = 'https://api.kick.com/public/v1/chat-second';
      const p = insertPost(row.id, { content: 'Redirect test' });
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(chatCalls()).toHaveLength(1);
      expect(calls.some((c) => c.url.includes('chat-second'))).toBe(false);
      expect(postRow(p).state).toBe('ERROR');
    }
    chatStatus = 500;
    chatRedirect = undefined;
    calls.length = 0;
    const failed = insertPost(row.id);
    expect(await runner.processClaimed(postRow(failed))).toBe('failed');
    expect(chatCalls()).toHaveLength(1); // tanpa retry 5xx
    chatStatus = 200;
    chatResponse = {};
    const noId = insertPost(row.id);
    expect(await runner.processClaimed(postRow(noId))).toBe('failed');
    expect(postRow(noId)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
    chatResponse = { data: { message_id: 'msg-4al-1' } };
  });

  test('Kick refresh race paralel → satu grant, CAS ciphertext, persist-sebelum-retry', async () => {
    const row = kickIntegrationRow()!;
    db.update(integrations).set({
      token: await encryptSecret(ACCESS_TOKEN, ENCRYPTION_KEY),
      refreshToken: await encryptSecret(REFRESH_TOKEN, ENCRYPTION_KEY),
      refreshNeeded: false, disabled: false,
    }).where(eq(integrations.id, row.id)).run();
    calls.length = 0;
    let refreshes = 0;
    onRefreshGrant = async () => { refreshes++; };
    const chatImpl = (async (input: any, init?: any) => {
      const auth = new Headers(init?.headers).get('Authorization');
      if (String(input) === KICK_CHAT_URL && auth === `Bearer ${ACCESS_TOKEN}`) {
        calls.push({ url: String(input), method: 'POST', headers: {}, body: String(init?.body ?? '') });
        return new Response('{}', { status: 401 });
      }
      return fetchImpl(input, init);
    }) as unknown as typeof fetch;
    const racePublisher = new KickPublisher({
      db, encryptionKey: ENCRYPTION_KEY, credentialsService: credentials, integrationService,
      env: egress.env, resolveImpl: RESOLVE, fetchImpl: chatImpl,
    });
    const raceRunner = new JobRunner({ db, enabled: false, publisher: racePublisher });
    const p1 = insertPost(row.id);
    const p2 = insertPost(row.id);
    await Promise.all([raceRunner.processClaimed(postRow(p1)), raceRunner.processClaimed(postRow(p2))]);
    onRefreshGrant = undefined;
    expect(refreshes).toBe(1);
    expect(calls.filter((c) => c.url === KICK_TOKEN_URL)).toHaveLength(1);
    expect(postRow(p1).state).toBe('PUBLISHED');
    expect(postRow(p2).state).toBe('PUBLISHED');
    expect(chatCalls().filter((c) => c.headers.authorization === 'Bearer kick-access-baru-4al')).toHaveLength(2);
    const rotated = kickIntegrationRow()!;
    await expect(decryptSecret(rotated.token, ENCRYPTION_KEY)).resolves.toBe('kick-access-baru-4al');
    await expect(decryptSecret(rotated.refreshToken!, ENCRYPTION_KEY)).resolves.toBe('kick-refresh-baru-4al');
    expect(rotated.refreshNeeded).toBe(false);
  });

  test('tanpa env fallback untuk connect Kick + log bebas secret/code/token', async () => {
    const prev = process.env.KICK_CLIENT_ID;
    delete process.env.KICK_CLIENT_ID;
    try {
      const { res } = await authorize(ownerA, orgA, 'tidak-ada');
      expect(res.status).toBe(409);
    } finally {
      if (prev !== undefined) process.env.KICK_CLIENT_ID = prev;
    }
    const row = kickIntegrationRow()!;
    chatStatus = 500;
    const captured: string[] = [];
    const original = console.error;
    console.error = (...args: any[]) => { captured.push(args.join(' ')); };
    try {
      expect((await callback(ownerA, orgA, 'kode-log-4al', 'a'.repeat(32))).status).toBe(400);
      const p = insertPost(row.id);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
    } finally {
      console.error = original;
      chatStatus = 200;
    }
    const joined = captured.join('\n');
    for (const secret of [CLIENT_SECRET, ACCESS_TOKEN, REFRESH_TOKEN, 'kode-log-4al', 'a'.repeat(32), KICK_TOKEN_URL]) {
      expect(joined).not.toContain(secret);
    }
  });
});
