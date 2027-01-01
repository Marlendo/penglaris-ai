import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  integrations,
  organizations,
  posts,
  seedRbacCatalog,
  subscriptions,
  type LocalDbClient,
} from '@penglaris/db';
import { decryptSecret, encryptSecret } from './lib/encryption';
import {
  BLUESKY_AUTH_HEADER,
  BLUESKY_CREATE_RECORD_URL,
  BLUESKY_CREATE_SESSION_URL,
  BLUESKY_MAX_GRAPHEMES,
  buildBlueskyReleaseUrl,
  countBlueskyGraphemes,
} from './lib/bluesky';
import { safeFetch, type ResolveImpl, type SafeFetchError } from './lib/safe-fetch';
import { BlueskyPublisher } from './services/bluesky-publisher';
import { JobRunner } from './services/job-runner';
import { NotificationService } from './services/notification-service';
import { ProviderPublisher } from './services/provider-publisher';
import type { DispatchResult } from './services/webhook-dispatch-service';
import { WebhookDispatchService } from './services/webhook-dispatch-service';

const ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const JWT_SECRET = 'pm0001-phase4aw-test-jwt-secret-at-least-32-chars-long';
const IDENTIFIER = 'akun.bsky.social';
const APP_PASSWORD = 'abcd-efgh-ijkl-mnop';
const SECRET_JSON = JSON.stringify({ identifier: IDENTIFIER, password: APP_PASSWORD });
const ACCESS_JWT = 'eyJhbGciOiJFUzI1NiJ9.accessJwt-4aw';
const REFRESH_JWT = 'eyJhbGciOiJFUzI1NiJ9.refreshJwt-4aw';
const DID = 'did:plc:z72i7hdynmk6r22z27h6tvur';
const RKEY = '3lbxyzabcdef';
const URI = `at://${DID}/app.bsky.feed.post/${RKEY}`;
const CID = 'bafyreig7v3qz5k2m4n6p8r0t2v4x6z8a0c2e4g6i8k0m2o4q6s8u0w2y4';
const RELEASE_URL = `https://bsky.app/profile/${DID}/post/${RKEY}`;
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}
const calls: Call[] = [];
let sessionResponse: unknown = { accessJwt: ACCESS_JWT, refreshJwt: REFRESH_JWT, did: DID, handle: IDENTIFIER };
let sessionStatus = 200;
let recordStatus = 200;
let recordRedirect: string | undefined;
let recordResponse: unknown = { uri: URI, cid: CID };

const fetchImpl = (async (input: any, init?: any) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  const body = typeof init?.body === 'string' ? init.body : '';
  calls.push({ url, method, headers, body });
  if (url === BLUESKY_CREATE_SESSION_URL) {
    if (sessionStatus !== 200) return new Response('{}', { status: sessionStatus });
    return new Response(JSON.stringify(sessionResponse), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url === BLUESKY_CREATE_RECORD_URL) {
    if (recordRedirect) return new Response('{}', { status: recordStatus, headers: { Location: recordRedirect } });
    if (recordStatus !== 200) return new Response('{}', { status: recordStatus });
    return new Response(JSON.stringify(recordResponse), { status: 200, headers: { 'Content-Type': 'application/json' } });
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

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let publisher: BlueskyPublisher;
let runner: JobRunner;
let webhooks: CapturingDispatcher;
const ORG = 'org-4aw';
const INTEGRATION = 'int-4aw';
const egress = { env: { ...process.env }, fetchImpl, resolveImpl: RESOLVE };
const prevPassword = process.env.BLUESKY_APP_PASSWORD;

function insertPost(extra: Record<string, unknown> = {}): string {
  const id = `post-4aw-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: ORG, integrationId: INTEGRATION,
    content: 'Postingan teks Bluesky dari Penglaris AI',
    publishDate: new Date(Date.now() - 1000), state: 'QUEUE', group: 'g-4aw',
    ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, ORG)).toBe(true);
  return id;
}
function postRow(id: string) { return db.select().from(posts).where(eq(posts.id, id)).get()!; }
function sessionCalls() { return calls.filter((c) => c.url === BLUESKY_CREATE_SESSION_URL); }
function recordCalls() { return calls.filter((c) => c.url === BLUESKY_CREATE_RECORD_URL); }
function resetFixtures() {
  calls.length = 0;
  sessionResponse = { accessJwt: ACCESS_JWT, refreshJwt: REFRESH_JWT, did: DID, handle: IDENTIFIER };
  sessionStatus = 200;
  recordStatus = 200;
  recordRedirect = undefined;
  recordResponse = { uri: URI, cid: CID };
}

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  db.insert(organizations).values({ id: ORG, name: 'Org Bluesky 4aw' }).run();
  db.insert(subscriptions)
    .values({ id: 'sub-4aw', organizationId: ORG, subscriptionTier: 'PRO', totalChannels: 10 })
    .run();
  db.insert(integrations).values({
    id: INTEGRATION, organizationId: ORG, internalId: DID,
    name: 'Akun Bluesky 4aw', providerIdentifier: 'bluesky', type: 'social',
    token: await encryptSecret(SECRET_JSON, ENCRYPTION_KEY),
    customInstanceDetails: null, disabled: false, refreshNeeded: false,
  }).run();

  publisher = new BlueskyPublisher({ db, encryptionKey: ENCRYPTION_KEY, ...egress });
  webhooks = new CapturingDispatcher(db, JWT_SECRET);
  runner = new JobRunner({
    db, enabled: false, notificationService: new NotificationService(db),
    webhookDispatcher: webhooks, publisher: new ProviderPublisher({ bluesky: publisher }),
  });
  resetFixtures();
});

afterAll(() => {
  local.close();
  if (prevPassword === undefined) delete process.env.BLUESKY_APP_PASSWORD;
  else process.env.BLUESKY_APP_PASSWORD = prevPassword;
});

describe('Phase 4aw — Bluesky teks-saja (G5 pilot)', () => {
  test('kredensial v2: + createSession/createRecord literal → PUBLISHED atomik uri→releaseURL', async () => {
    resetFixtures();
    webhooks.events.length = 0;
    const row = db.select().from(integrations).where(eq(integrations.id, INTEGRATION)).get()!;
    expect(row.token.startsWith('v2:')).toBe(true);
    expect(JSON.parse(await decryptSecret(row.token, ENCRYPTION_KEY))).toEqual({
      identifier: IDENTIFIER, password: APP_PASSWORD,
    });
    expect(row.refreshToken).toBeNull();
    expect(row.customInstanceDetails).toBeNull();

    const p = insertPost();
    expect(await runner.processClaimed(postRow(p))).toBe('published');
    expect(postRow(p)).toMatchObject({ state: 'PUBLISHED', releaseURL: RELEASE_URL, releaseId: URI });
    expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(true);
    expect(calls).toHaveLength(2);
    expect(sessionCalls()[0].method).toBe('POST');
    expect(sessionCalls()[0].url).toBe(BLUESKY_CREATE_SESSION_URL);
    expect(JSON.parse(sessionCalls()[0].body)).toEqual({ identifier: IDENTIFIER, password: APP_PASSWORD });
    expect(sessionCalls()[0].headers[BLUESKY_AUTH_HEADER.toLowerCase()]).toBeUndefined();
    expect(recordCalls()[0].method).toBe('POST');
    expect(recordCalls()[0].url).toBe(BLUESKY_CREATE_RECORD_URL);
    expect(recordCalls()[0].headers[BLUESKY_AUTH_HEADER.toLowerCase()]).toBe(`Bearer ${ACCESS_JWT}`);
    const record = JSON.parse(recordCalls()[0].body);
    expect(record.repo).toBe(DID);
    expect(record.collection).toBe('app.bsky.feed.post');
    expect(record.record.$type).toBe('app.bsky.feed.post');
    expect(record.record.text).toBe('Postingan teks Bluesky dari Penglaris AI');
    expect(record.record.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    expect(record.record).not.toHaveProperty('embed');
    expect(record.record).not.toHaveProperty('facets');
    expect(buildBlueskyReleaseUrl(URI, DID).releaseURL).toBe(RELEASE_URL);
    expect(countBlueskyGraphemes('👨‍👩‍👧‍👦')).toBe(1);
    expect(BLUESKY_MAX_GRAPHEMES).toBe(300);
  });

  test('uri tak valid / did beda / tanpa cid / error XRPC → ERROR bukan PUBLISHED', async () => {
    const badResponses: unknown[] = [
      { uri: URI }, // tanpa cid
      { cid: CID }, // tanpa uri
      { uri: `at://${DID}/app.bsky.feed.post/../evil`, cid: CID },
      { uri: `https://bsky.app/profile/${DID}/post/${RKEY}`, cid: CID },
      { uri: `at://${DID}/app.bsky.embed.images/${RKEY}`, cid: CID },
      { uri: `at://did:plc:aaaaaaaaaaaaaaaaaaaaaaaa/app.bsky.feed.post/${RKEY}`, cid: CID },
      { uri: URI, cid: CID, error: 'InvalidToken' },
      { uri: URI, cid: CID, errors: [{ message: 'rahasia' }] },
      { error: 'ExpiredToken' },
      {},
    ];
    for (const response of badResponses) {
      resetFixtures();
      webhooks.events.length = 0;
      recordResponse = response;
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
      expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(false);
    }
    resetFixtures();
  });

  test('sesi tak valid / 401 createRecord → ERROR satu egress tanpa refresh otomatis', async () => {
    resetFixtures();
    sessionResponse = { accessJwt: '', refreshJwt: REFRESH_JWT, did: DID };
    let p = insertPost();
    expect(await runner.processClaimed(postRow(p))).toBe('failed');
    expect(sessionCalls()).toHaveLength(1);
    expect(recordCalls()).toHaveLength(0);

    resetFixtures();
    recordStatus = 401;
    p = insertPost();
    expect(await runner.processClaimed(postRow(p))).toBe('failed');
    expect(sessionCalls()).toHaveLength(1);
    expect(recordCalls()).toHaveLength(1);
    expect(calls).toHaveLength(2); // createSession + satu createRecord; tanpa refresh/retry
    resetFixtures();
  });

  test('media/embed/settings asing & batas 300 grapheme → ERROR 0 egress', async () => {
    const badExtras: Record<string, unknown>[] = [
      { image: '["foto"]' },
      { settings: JSON.stringify({ embed: { $type: 'app.bsky.embed.images' } }) },
      { settings: JSON.stringify({ media: [{ path: 'x.png' }] }) },
      { settings: JSON.stringify({ linkCard: 'https://x.example' }) },
      { settings: JSON.stringify({ facets: [{ index: { byteStart: 0, byteEnd: 1 } }] }) },
      { settings: 'json-rusak' },
      { content: 'a'.repeat(301) },
      { content: '   ' },
    ];
    for (const extra of badExtras) {
      resetFixtures();
      const p = insertPost(extra);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(calls).toHaveLength(0);
    }
    resetFixtures();
    const ok = insertPost({ content: '👨‍👩‍👧‍👦'.repeat(300) });
    expect(await runner.processClaimed(postRow(ok))).toBe('published');
    resetFixtures();
  });

  test('allowlist literal + 3xx no-follow + token tak bocor di log/error/URL', async () => {
    const pinned = (publisher as any).pinned;
    for (const url of [
      'https://pds-custom.example/xrpc/com.atproto.repo.createRecord',
      'https://bsky.social/xrpc/com.atproto.server.refreshSession',
      'https://bsky.social/xrpc/com.atproto.repo.createRecord?x=1',
    ]) {
      expect(() => pinned.assertUrl(url, 1024)).toThrow(/invalid bluesky endpoint/);
    }
    for (const status of [301, 302, 303, 307, 308]) {
      resetFixtures();
      recordStatus = status;
      recordRedirect = 'https://bsky.social/xrpc/other';
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(recordCalls()).toHaveLength(1);
      expect(calls.some((c) => c.url.includes('/other'))).toBe(false);
    }
    resetFixtures();
    recordStatus = 500;
    const captured: string[] = [];
    const orig = console.error;
    console.error = (...args: any[]) => { captured.push(args.join(' ')); };
    try {
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
    } finally {
      console.error = orig;
      resetFixtures();
    }
    const joined = captured.join('\n');
    for (const secret of [APP_PASSWORD, ACCESS_JWT, REFRESH_JWT, SECRET_JSON]) {
      expect(joined).not.toContain(secret);
    }
    expect(calls.every((c) => !c.url.includes(APP_PASSWORD) && !c.url.includes(ACCESS_JWT))).toBe(true);
    process.env.BLUESKY_APP_PASSWORD = 'env-password-4aw';
    const saved = db.select().from(integrations).where(eq(integrations.id, INTEGRATION)).get()!;
    db.update(integrations).set({ customInstanceDetails: '{"service":"https://evil.example"}' })
      .where(eq(integrations.id, INTEGRATION)).run();
    resetFixtures();
    const p = insertPost();
    expect(await runner.processClaimed(postRow(p))).toBe('failed');
    expect(calls).toHaveLength(0);
    db.update(integrations).set({ customInstanceDetails: saved.customInstanceDetails })
      .where(eq(integrations.id, INTEGRATION)).run();
  });

  test('server tangkap lokal — 307 no-follow tepat 1 hit, flip DNS BLOCKED_URL 0 hit', async () => {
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
    const init = {
      method: 'POST', body: '{}', timeoutMs: 10_000, maxBytes: 1024,
      allowLoopbackHttp: true, followRedirects: false,
    };
    try {
      const noFollow = await safeFetch(`http://localhost:${server.port}/redirect`, init,
        { env: { SSRF_ALLOWED_PRIVATE_CIDRS: '127.0.0.1/32' }, resolveImpl: async () => [{ address: '127.0.0.1', family: 4 }] });
      expect(noFollow.status).toBe(307);
      expect(hits).toBe(1);
      let resolves = 0;
      const flip: ResolveImpl = async () => {
        resolves++;
        return [{ address: resolves === 1 ? '93.184.215.14' : '127.0.0.1', family: 4 }];
      };
      let blocked: unknown;
      try {
        await safeFetch(`http://localhost:${server.port}/record`, init, { env: {}, resolveImpl: flip });
      } catch (e) { blocked = e; }
      expect((blocked as SafeFetchError).code).toBe('BLOCKED_URL');
      expect(hits).toBe(1);
      expect(resolves).toBeGreaterThanOrEqual(2);
    } finally {
      server.stop(true);
    }
  });
});
