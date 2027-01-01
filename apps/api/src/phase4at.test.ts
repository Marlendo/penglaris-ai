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
  MEDIUM_ACCOUNT_ID_PATTERN,
  MEDIUM_AUTH_HEADER,
  MEDIUM_POST_ID_PATTERN,
  MEDIUM_USER_POSTS_URL_PATTERN,
} from './lib/direct-providers';
import { createPinnedEgress } from './lib/oauth2-egress';
import type { ResolveImpl } from './lib/safe-fetch';
import { JobRunner } from './services/job-runner';
import { MediumPublisher } from './services/medium-publisher';
import { NotificationService } from './services/notification-service';
import { ProviderPublisher } from './services/provider-publisher';
import type { DispatchResult } from './services/webhook-dispatch-service';
import { WebhookDispatchService } from './services/webhook-dispatch-service';

const ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const JWT_SECRET = 'pm0001-phase4at-test-jwt-secret-at-least-32-chars-long';
const TOKEN = 'medium-integration-token-4at';
const AUTHOR_ID = '1a2b3c4d5e6f7a8b';
const POST_ID = 'f1e2d3c4b5a69788';
const RELEASE_URL = `https://medium.com/@penulis/article-pertama-${POST_ID}`;
const ENDPOINT = `https://api.medium.com/v1/users/${AUTHOR_ID}/posts`;
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}
const calls: Call[] = [];
let postStatus = 200;
let postRedirect: string | undefined;
let postResponse: unknown = {
  data: {
    id: POST_ID,
    url: RELEASE_URL,
    publishStatus: 'public',
    title: 'Judul Artikel',
  },
};

const fetchImpl = (async (input: any, init?: any) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  const body = typeof init?.body === 'string' ? init.body : '';
  calls.push({ url, method, headers, body });
  if (url === ENDPOINT) {
    if (postRedirect) return new Response('{}', { status: postStatus, headers: { Location: postRedirect } });
    if (postStatus !== 200) return new Response('{}', { status: postStatus });
    return new Response(JSON.stringify(postResponse), {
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

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let runner: JobRunner;
let publisher: MediumPublisher;
let webhooks: CapturingDispatcher;
const ORG = 'org-4at';
const INTEGRATION = 'int-4at';
const egress = { env: { ...process.env }, fetchImpl, resolveImpl: RESOLVE };

function insertPost(extra: Record<string, unknown> = {}): string {
  const id = `post-4at-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: ORG, integrationId: INTEGRATION,
    content: 'Isi artikel markdown', title: 'Judul Artikel',
    publishDate: new Date(Date.now() - 1000), state: 'QUEUE', group: 'g-4at',
    settings: JSON.stringify({ title: 'Judul Artikel', publishStatus: 'public' }),
    ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, ORG)).toBe(true);
  return id;
}
function postRow(id: string) { return db.select().from(posts).where(eq(posts.id, id)).get()!; }
function endpointCalls() { return calls.filter((c) => c.url === ENDPOINT); }
function resetFixtures() {
  calls.length = 0;
  postStatus = 200;
  postRedirect = undefined;
  postResponse = {
    data: { id: POST_ID, url: RELEASE_URL, publishStatus: 'public', title: 'Judul Artikel' },
  };
}

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  db.insert(organizations).values({ id: ORG, name: 'Org Medium 4at' }).run();
  db.insert(subscriptions)
    .values({ id: 'sub-4at', organizationId: ORG, subscriptionTier: 'PRO', totalChannels: 10 })
    .run();
  db.insert(integrations).values({
    id: INTEGRATION, organizationId: ORG, internalId: AUTHOR_ID,
    name: 'Akun Medium 4at', providerIdentifier: 'medium', type: 'social',
    token: await encryptSecret(TOKEN, ENCRYPTION_KEY),
    disabled: false, refreshNeeded: false,
  }).run();

  publisher = new MediumPublisher({ db, encryptionKey: ENCRYPTION_KEY, ...egress });
  webhooks = new CapturingDispatcher(db, JWT_SECRET);
  runner = new JobRunner({
    db, enabled: false, notificationService: new NotificationService(db),
    webhookDispatcher: webhooks, publisher: new ProviderPublisher({ medium: publisher }),
  });
});

afterAll(() => local.close());

describe('Phase 4at — Medium jalur publik eksplisit (G3)', () => {
  test('DB v2: + publik eksplisit → header Bearer, payload adapter, PUBLISHED atomik', async () => {
    resetFixtures();
    webhooks.events.length = 0;
    const row = db.select().from(integrations).where(eq(integrations.id, INTEGRATION)).get()!;
    expect(row.token.startsWith('v2:')).toBe(true);
    await expect(decryptSecret(row.token, ENCRYPTION_KEY)).resolves.toBe(TOKEN);

    const p = insertPost({ settings: JSON.stringify({ __type: 'medium', subtitle: 'Sub', title: 'Judul Artikel', publishStatus: 'public' }) });
    expect(await runner.processClaimed(postRow(p))).toBe('published');
    expect(postRow(p)).toMatchObject({ state: 'PUBLISHED', releaseURL: RELEASE_URL, releaseId: POST_ID });
    expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(true);
    expect(endpointCalls()).toHaveLength(1);
    expect(endpointCalls()[0].method).toBe('POST');
    expect(endpointCalls()[0].headers[MEDIUM_AUTH_HEADER.toLowerCase()]).toBe(`Bearer ${TOKEN}`);
    expect(endpointCalls()[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(endpointCalls()[0].body)).toEqual({
      title: 'Judul Artikel', contentFormat: 'markdown',
      content: 'Isi artikel markdown', publishStatus: 'public',
    });
    expect(MEDIUM_ACCOUNT_ID_PATTERN.test(AUTHOR_ID)).toBe(true);
    expect(MEDIUM_POST_ID_PATTERN.test(POST_ID)).toBe(true);
    expect(MEDIUM_USER_POSTS_URL_PATTERN.test(ENDPOINT)).toBe(true);
  });

  test('jebakan draft: tanpa publishStatus eksplisit / draft / publication / tags / media → ERROR 0 egress', async () => {
    const badExtras: Record<string, unknown>[] = [
      { settings: JSON.stringify({ title: 'Judul Artikel' }) },
      { settings: JSON.stringify({ title: 'Judul Artikel', publishStatus: 'draft' }) },
      { settings: JSON.stringify({ title: 'Judul Artikel', publishStatus: 'PUBLIC' }) },
      { settings: JSON.stringify({ title: 'Judul Artikel', publishStatus: 'public', publication: 'pub123' }) },
      { settings: JSON.stringify({ title: 'Judul Artikel', publishStatus: 'public', tags: [{ value: 'ai', label: 'AI' }] }) },
      { settings: JSON.stringify({ title: 'Judul Artikel', publishStatus: 'public', canonical: 'https://x.example' }) },
      { settings: JSON.stringify({ title: 'Judul Artikel', publishStatus: 'public', media: [{ path: 'x' }] }) },
      { settings: JSON.stringify({ title: 'Judul Artikel', publishStatus: 'public', coverImage: 'x' }) },
      { settings: JSON.stringify({ publishStatus: 'public' }) }, // tanpa title di settings & post
      { settings: 'json-rusak' },
      { settings: null },
      { image: '["foto"]' },
      { content: 'x'.repeat(100_001) },
    ];
    for (const extra of badExtras) {
      resetFixtures();
      const p = insertPost(extra);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
      expect(calls).toHaveLength(0);
    }
  });

  test('bukti respons: draft / tanpa publishStatus / tanpa id / URL asing → ERROR bukan PUBLISHED', async () => {
    const badResponses: unknown[] = [
      { data: { id: POST_ID, url: RELEASE_URL, publishStatus: 'draft' } },
      { data: { id: POST_ID, url: RELEASE_URL } },
      { data: { id: POST_ID, publishStatus: 'public' } },
      { data: { url: RELEASE_URL, publishStatus: 'public' } },
      { data: { id: '../evil', url: RELEASE_URL, publishStatus: 'public' } },
      { data: { id: POST_ID, url: 'https://evil.example/post', publishStatus: 'public' } },
      { data: { id: POST_ID, url: `https://medium.com/@penulis/lain-${POST_ID.slice(0, -1)}0`, publishStatus: 'public' } },
      { data: { id: POST_ID, url: RELEASE_URL, publishStatus: 'public' }, errors: [{ message: 'bad' }] },
      { errors: { message: 'bad' } },
      {},
    ];
    for (const response of badResponses) {
      resetFixtures();
      webhooks.events.length = 0;
      postResponse = response;
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
      expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(false);
    }
    resetFixtures();
  });

  test('allowlist host asing 0 hit + 3xx no-follow + 401 satu egress', async () => {
    const pinned = createPinnedEgress({
      identifier: 'medium', allowedUrls: [], allowedPatterns: [MEDIUM_USER_POSTS_URL_PATTERN],
      authResponseMaxBytes: 64 * 1024, publishResponseMaxBytes: 2 * 1024 * 1024,
    }, { fetchImpl, resolveImpl: RESOLVE });
    calls.length = 0;
    for (const url of [
      'https://api.medium.com/v1/publications/pub123/posts',
      'https://evil.example/v1/users/1a2b3c4d5e6f7a8b/posts',
      `https://api.medium.com/v1/users/${AUTHOR_ID}/posts?x=1`,
    ]) {
      expect(() => pinned.assertUrl(url, 1024)).toThrow(/invalid medium endpoint/);
    }
    expect(calls).toHaveLength(0);

    for (const status of [301, 302, 303, 307, 308]) {
      resetFixtures();
      postStatus = status;
      postRedirect = 'https://api.medium.com/v1/users/other/posts';
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(endpointCalls()).toHaveLength(1);
      expect(calls.some((c) => c.url.includes('/other/'))).toBe(false);
    }
    resetFixtures();
    postStatus = 401;
    const p = insertPost();
    expect(await runner.processClaimed(postRow(p))).toBe('failed');
    expect(endpointCalls()).toHaveLength(1);
    resetFixtures();
  });

  test('token tidak bocor di log/error/URL; tanpa env fallback', async () => {
    resetFixtures();
    const captured: string[] = [];
    const orig = console.error;
    console.error = (...args: any[]) => { captured.push(args.join(' ')); };
    try {
      postStatus = 500;
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
    } finally {
      console.error = orig;
      resetFixtures();
    }
    const joined = captured.join('\n');
    for (const secret of [TOKEN, ENDPOINT]) expect(joined).not.toContain(secret);
    expect(calls.every((c) => !c.url.includes(TOKEN))).toBe(true);

    const saved = db.select().from(integrations).where(eq(integrations.id, INTEGRATION)).get()!;
    db.update(integrations).set({ disabled: true }).where(eq(integrations.id, INTEGRATION)).run();
    resetFixtures();
    const blocked = insertPost();
    expect(await runner.processClaimed(postRow(blocked))).toBe('failed');
    expect(calls).toHaveLength(0);
    db.update(integrations).set({ disabled: saved.disabled }).where(eq(integrations.id, INTEGRATION)).run();
  });
});
