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
  HASHNODE_AUTH_HEADER,
  HASHNODE_GQL_URL,
  HASHNODE_ID_PATTERN,
  HASHNODE_PUBLICATIONS_QUERY,
  HASHNODE_PUBLISH_MUTATION,
} from './lib/hashnode';
import { safeFetch, type ResolveImpl, type SafeFetchError } from './lib/safe-fetch';
import { HashnodePublisher } from './services/hashnode-publisher';
import { JobRunner } from './services/job-runner';
import { NotificationService } from './services/notification-service';
import { ProviderPublisher } from './services/provider-publisher';
import type { DispatchResult } from './services/webhook-dispatch-service';
import { WebhookDispatchService } from './services/webhook-dispatch-service';

const ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const JWT_SECRET = 'pm0001-phase4av-test-jwt-secret-at-least-32-chars-long';
const TOKEN = 'hashnode-personal-access-token-4av';
const PUBLICATION_ID = '65a1b2c3d4e5f60718293a4b';
const POST_ID = '67f9e8d7c6b5a4938271605f';
const RELEASE_URL = `https://akun.hashnode.dev/p/${POST_ID}`;
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
  query?: string;
}
const calls: Call[] = [];
let publicationsResponse: unknown = {
  data: { me: { publications: { edges: [{ node: { id: PUBLICATION_ID, title: 'Blog 4av' } }] } } },
};
let mutationResponse: unknown = { data: { publishPost: { post: { id: POST_ID, url: RELEASE_URL } } } };
let gqlStatus = 200;
let gqlRedirect: string | undefined;

const fetchImpl = (async (input: any, init?: any) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  const body = typeof init?.body === 'string' ? init.body : '';
  calls.push({ url, method, headers, body });
  if (gqlRedirect) return new Response('{}', { status: gqlStatus, headers: { Location: gqlRedirect } });
  if (gqlStatus !== 200) return new Response('{}', { status: gqlStatus });
  if (new URL(url).origin !== new URL(HASHNODE_GQL_URL).origin) return new Response('{}', { status: 404 });
  const parsed = JSON.parse(body) as { query: string };
  const response = parsed.query === HASHNODE_PUBLICATIONS_QUERY ? publicationsResponse : mutationResponse;
  return new Response(JSON.stringify(response), { status: 200, headers: { 'Content-Type': 'application/json' } });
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
let publisher: HashnodePublisher;
let runner: JobRunner;
let webhooks: CapturingDispatcher;
const ORG = 'org-4av';
const INTEGRATION = 'int-4av';
const egress = { env: { ...process.env }, fetchImpl, resolveImpl: RESOLVE };

function insertPost(extra: Record<string, unknown> = {}): string {
  const id = `post-4av-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: ORG, integrationId: INTEGRATION,
    content: 'Isi artikel markdown Hashnode',
    title: 'Judul Artikel Hashnode',
    publishDate: new Date(Date.now() - 1000), state: 'QUEUE', group: 'g-4av',
    settings: JSON.stringify({ __type: 'hashnode', title: 'Judul Artikel Hashnode' }),
    ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, ORG)).toBe(true);
  return id;
}
function postRow(id: string) { return db.select().from(posts).where(eq(posts.id, id)).get()!; }
function mutationCalls() {
  return calls.filter((c) => c.body.includes(HASHNODE_PUBLISH_MUTATION));
}
function publicationsCalls() {
  return calls.filter((c) => c.body.includes(HASHNODE_PUBLICATIONS_QUERY));
}
function resetFixtures() {
  calls.length = 0;
  publicationsResponse = {
    data: { me: { publications: { edges: [{ node: { id: PUBLICATION_ID, title: 'Blog 4av' } }] } } },
  };
  mutationResponse = { data: { publishPost: { post: { id: POST_ID, url: RELEASE_URL } } } };
  gqlStatus = 200;
  gqlRedirect = undefined;
}

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  db.insert(organizations).values({ id: ORG, name: 'Org Hashnode 4av' }).run();
  db.insert(subscriptions)
    .values({ id: 'sub-4av', organizationId: ORG, subscriptionTier: 'PRO', totalChannels: 10 })
    .run();
  db.insert(integrations).values({
    id: INTEGRATION, organizationId: ORG, internalId: 'hashnode-user-4av',
    name: 'Akun Hashnode 4av', providerIdentifier: 'hashnode', type: 'social',
    token: await encryptSecret(TOKEN, ENCRYPTION_KEY),
    disabled: false, refreshNeeded: false,
  }).run();

  publisher = new HashnodePublisher({ db, encryptionKey: ENCRYPTION_KEY, ...egress });
  webhooks = new CapturingDispatcher(db, JWT_SECRET);
  runner = new JobRunner({
    db, enabled: false, notificationService: new NotificationService(db),
    webhookDispatcher: webhooks, publisher: new ProviderPublisher({ hashnode: publisher }),
  });
  resetFixtures();
});

afterAll(() => local.close());

describe('Phase 4av — Hashnode GraphQL teks-saja (G3)', () => {
  test('DB v2: + publikasi tunggal server-side → PUBLISHED atomik id+url respons', async () => {
    resetFixtures();
    webhooks.events.length = 0;
    const row = db.select().from(integrations).where(eq(integrations.id, INTEGRATION)).get()!;
    expect(row.token.startsWith('v2:')).toBe(true);
    await expect(decryptSecret(row.token, ENCRYPTION_KEY)).resolves.toBe(TOKEN);

    const p = insertPost();
    expect(await runner.processClaimed(postRow(p))).toBe('published');
    expect(postRow(p)).toMatchObject({ state: 'PUBLISHED', releaseURL: RELEASE_URL, releaseId: POST_ID });
    expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(true);
    expect(calls.length).toBe(2);
    expect(calls.every((c) => new URL(c.url).origin === new URL(HASHNODE_GQL_URL).origin && c.method === 'POST')).toBe(true);
    expect(publicationsCalls()[0].headers[HASHNODE_AUTH_HEADER.toLowerCase()]).toBe(TOKEN);
    expect(JSON.parse(publicationsCalls()[0].body).query).toBe(HASHNODE_PUBLICATIONS_QUERY);
    const mut = mutationCalls()[0];
    expect(mut.headers[HASHNODE_AUTH_HEADER.toLowerCase()]).toBe(TOKEN);
    expect(mut.headers['content-type']).toBe('application/json');
    expect(JSON.parse(mut.body)).toEqual({
      query: HASHNODE_PUBLISH_MUTATION,
      variables: {
        input: {
          title: 'Judul Artikel Hashnode',
          contentMarkdown: 'Isi artikel markdown Hashnode',
          publicationId: PUBLICATION_ID,
        },
      },
    });
    expect(HASHNODE_ID_PATTERN.test(PUBLICATION_ID)).toBe(true);
    expect(HASHNODE_ID_PATTERN.test(POST_ID)).toBe(true);
    expect(calls.every((c) => !c.url.includes(TOKEN))).toBe(true);
  });

  test('publicationId tak tervalidasi: 0 / >1 / format tak sah / GraphQL errors → ERROR 0 hit mutasi', async () => {
    const badPubs: unknown[] = [
      { data: { me: { publications: { edges: [] } } } },
      { data: { me: { publications: { edges: [
        { node: { id: PUBLICATION_ID } }, { node: { id: '68b2c3d4e5f60718293a4b5c' } },
      ] } } } },
      { data: { me: { publications: { edges: [{ node: { id: '../evil' } }] } } } },
      { data: { me: { publications: { edges: [{ node: { id: PUBLICATION_ID } }, { node: { id: '../evil' } }] } } } },
      { errors: [{ message: 'rahasia token' }] },
      { errors: { message: 'rahasia token' } },
      {},
    ];
    for (const response of badPubs) {
      resetFixtures();
      webhooks.events.length = 0;
      publicationsResponse = response;
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
      expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(false);
      expect(mutationCalls()).toHaveLength(0);
    }
    resetFixtures();
  });

  test('cover/media/tags/publication/canonical/subtitle settings asing → ERROR 0 egress', async () => {
    const badExtras: Record<string, unknown>[] = [
      { settings: JSON.stringify({ title: 'Judul Artikel Hashnode', publication: PUBLICATION_ID }) },
      { settings: JSON.stringify({ title: 'Judul Artikel Hashnode', tags: [{ value: '1', label: 'AI' }] }) },
      { settings: JSON.stringify({ title: 'Judul Artikel Hashnode', main_image: { path: 'foto.png' } }) },
      { settings: JSON.stringify({ title: 'Judul Artikel Hashnode', canonical: 'https://x.example' }) },
      { settings: JSON.stringify({ title: 'Judul Artikel Hashnode', subtitle: 'Sub' }) },
      { settings: JSON.stringify({ title: 'Judul Artikel Hashnode', publicationId: PUBLICATION_ID }) },
      { settings: JSON.stringify({ title: 'Pend' }) },
      { settings: JSON.stringify({ title: 'x'.repeat(256) }) },
      { settings: JSON.stringify({}) },
      { settings: 'json-rusak' },
      { settings: null },
      { image: '["foto"]' },
      { content: 'x'.repeat(10_001) },
      { content: '   ' },
    ];
    for (const extra of badExtras) {
      resetFixtures();
      const p = insertPost(extra);
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(calls).toHaveLength(0);
    }
  });

  test('GraphQL errors pada HTTP 200 / id tak valid / URL asing / tanpa id → ERROR bukan PUBLISHED', async () => {
    const badResponses: unknown[] = [
      { errors: [{ message: 'variable bocor' }], data: { publishPost: { post: { id: POST_ID, url: RELEASE_URL } } } },
      { errors: { message: 'variable bocor' } },
      { data: { publishPost: { post: { id: '../evil', url: RELEASE_URL } } } },
      { data: { publishPost: { post: { id: POST_ID, url: 'https://evil.example/p/' + POST_ID } } } },
      { data: { publishPost: { post: { id: POST_ID, url: `https://akun.hashnode.dev/p/lain-${POST_ID.slice(0, -1)}0` } } } },
      { data: { publishPost: { post: { id: POST_ID, url: 'http://akun.hashnode.dev/p/' + POST_ID } } } },
      { data: { publishPost: { post: { url: RELEASE_URL } } } },
      { data: { publishPost: { post: { id: POST_ID, url: 'https://hashnode.com/' } } } },
      {},
    ];
    for (const response of badResponses) {
      resetFixtures();
      webhooks.events.length = 0;
      mutationResponse = response;
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(postRow(p)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
      expect(webhooks.events.some((e) => e.event === 'post.published')).toBe(false);
    }
    // errors: [] dihitung sukses (tidak ada error) → PUBLISHED.
    resetFixtures();
    mutationResponse = { data: { publishPost: { post: { id: POST_ID, url: RELEASE_URL } } }, errors: [] };
    const ok = insertPost();
    expect(await runner.processClaimed(postRow(ok))).toBe('published');
    resetFixtures();
  });

  test('allowlist literal + 3xx no-follow + 401 satu egress + token tak bocor di log/error', async () => {
    const pinned = (publisher as any).pinned;
    expect(() => pinned.assertUrl('https://evil.example', 1024)).toThrow(/invalid hashnode endpoint/);
    expect(() => pinned.assertUrl('https://gql.hashnode.com?x=1', 1024)).toThrow(/invalid hashnode endpoint/);

    for (const status of [301, 302, 303, 307, 308]) {
      resetFixtures();
      gqlStatus = status;
      gqlRedirect = 'https://gql.hashnode.com/other';
      const p = insertPost();
      expect(await runner.processClaimed(postRow(p))).toBe('failed');
      expect(calls).toHaveLength(1);
      expect(calls[0].url).not.toContain('/other');
    }
    resetFixtures();
    gqlStatus = 401;
    const p401 = insertPost();
    expect(await runner.processClaimed(postRow(p401))).toBe('failed');
    expect(publicationsCalls()).toHaveLength(1);
    expect(mutationCalls()).toHaveLength(0);

    resetFixtures();
    gqlStatus = 500;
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
    for (const secret of [TOKEN, PUBLICATION_ID, POST_ID]) expect(joined).not.toContain(secret);
    expect(calls.every((c) => !c.url.includes(TOKEN) && !c.body.includes(TOKEN))).toBe(true);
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
        await safeFetch(`http://localhost:${server.port}/publish`, init, { env: {}, resolveImpl: flip });
      } catch (e) { blocked = e; }
      expect((blocked as SafeFetchError).code).toBe('BLOCKED_URL');
      expect(hits).toBe(1);
      expect(resolves).toBeGreaterThanOrEqual(2);
    } finally {
      server.stop(true);
    }
  });
});
