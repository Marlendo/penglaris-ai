import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  integrations,
  integrationsToWebhooks,
  posts,
  seedRbacCatalog,
  subscriptions,
  webhooks,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { randomToken } from './lib/crypto';
import { JobRunner } from './services/job-runner';
import { NotificationService } from './services/notification-service';
import {
  WEBHOOK_USER_AGENT,
  WebhookDispatchService,
  webhookSignature,
  type DispatchResult,
} from './services/webhook-dispatch-service';

const JWT_SECRET = 'pm0001-phase4q-test-jwt-secret-at-least-32-chars';
const SIGNING_ENV = { WEBHOOK_SIGNING_SECRET: 'phase4q-test-signing-secret' };
const publicResolve = async () => [{ address: '93.184.215.14', family: 4 }];

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;

function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((e) => e.split(';')[0])
    .filter((p) => !/=$/.test(p))
    .join('; ');
}
function accessFromCookie(cookie: string): string {
  return decodeURIComponent(cookie.split('; ').find((p) => p.startsWith('auth='))!.slice('auth='.length));
}
function csrfFromCookie(cookie: string): string {
  return decodeURIComponent(
    cookie.split('; ').find((p) => p.startsWith('csrf_token='))!.slice('csrf_token='.length),
  );
}
async function register(email: string) {
  const res = await app.request('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'SandiKuat123!' }),
  });
  return { cookie: cookiesFrom(res), userId: (await res.json()).data.user.id as string };
}
async function createOrg(cookie: string, name: string): Promise<string> {
  const res = await app.request('/organizations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
      'x-csrf-token': csrfFromCookie(cookie),
    },
    body: JSON.stringify({ name }),
  });
  expect(res.status).toBe(201);
  return (await res.json()).data.organization.id as string;
}
function authHeader(cookie: string, orgId: string): Record<string, string> {
  return { Authorization: `Bearer ${accessFromCookie(cookie)}`, 'X-Org-Id': orgId };
}
function pay(orgId: string): void {
  db.insert(subscriptions)
    .values({ id: `sub-${orgId}`, organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 5 })
    .run();
}
function seedIntegration(orgId: string, id: string): void {
  db.insert(integrations)
    .values({ id, organizationId: orgId, internalId: `ext-${id}`, name: id, providerIdentifier: 'x', type: 'social', token: 'encrypted' })
    .run();
}
function seedWebhook(orgId: string, url: string, events: string[], integrationIds: string[] = []): string {
  const id = randomToken(12);
  db.insert(webhooks)
    .values({ id, organizationId: orgId, name: `Hook ${id}`, url, events })
    .run();
  for (const integrationId of integrationIds) {
    db.insert(integrationsToWebhooks).values({ integrationId, webhookId: id }).run();
  }
  return id;
}

class CapturingDispatcher extends WebhookDispatchService {
  calls: Array<{ orgId: string; event: string; data: Record<string, unknown> }> = [];
  override async dispatchEvent(
    orgId: string,
    event: string,
    data: Record<string, unknown>,
  ): Promise<DispatchResult[]> {
    this.calls.push({ orgId, event, data });
    return [];
  }
}

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
});

afterAll(() => local.close());

describe('Phase 4q — acceptance delivery (S7)', () => {
  test('resolver FLIP checker publik → connect privat: BLOCKED dan receiver lokal 0 hit', async () => {
    let hits = 0;
    const receiver = Bun.serve({ port: 0, fetch: () => { hits++; return new Response('ok'); } });
    try {
      const owner = await register('q-flip@contoh.id');
      const org = await createOrg(owner.cookie, 'Org Flip');
      // URL HTTPS publik (lolos shape + checker); resolver flip ke 127.0.0.1 tepat
      // saat connect → ditolak connect.lookup sebelum TCP/TLS, receiver 0 hit.
      seedWebhook(org, `https://flip.example:${receiver.port}/hook`, ['post.published']);
      const dispatcher = new WebhookDispatchService(db, JWT_SECRET);

      let calls = 0;
      const flip = async () => {
        calls++;
        return calls === 1
          ? [{ address: '93.184.215.14', family: 4 }]
          : [{ address: '127.0.0.1', family: 4 }];
      };
      const results = await dispatcher.dispatchEvent(
        org,
        'post.published',
        { postId: 'p-flip', integrationId: 'int-tidak-ada' },
        { resolveImpl: flip, env: {} },
      );
      expect(results).toHaveLength(1);
      expect(results[0].outcome).toBe('failed');
      expect(results[0].code).toBe('BLOCKED_URL');
      expect(hits).toBe(0);
    } finally {
      receiver.stop(true);
    }
  });

  test('POST receiver menjawab 302 ke origin kedua: origin kedua 0 request, dispatch gagal', async () => {
    const owner = await register('q-redir@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Redir');
    seedWebhook(org, 'https://first.example/hook', ['post.published']);
    const dispatcher = new WebhookDispatchService(db, JWT_SECRET);
    const seen: Array<{ url: string; body?: BodyInit | null; headers?: HeadersInit }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      seen.push({ url: u, body: init?.body, headers: init?.headers });
      if (u.startsWith('https://first.example')) {
        return new Response(null, { status: 302, headers: { location: 'https://second.example/collect' } });
      }
      return new Response('COLLECTED', { status: 200 });
    }) as unknown as typeof fetch;

    const results = await dispatcher.dispatchEvent(
      org, 'post.published', { postId: 'p-redir', integrationId: 'none' },
      { fetchImpl, resolveImpl: publicResolve, env: SIGNING_ENV },
    );
    expect(results).toHaveLength(1);
    expect(results[0]).toEqual({ outcome: 'failed', status: 302 });
    expect(seen.map((s) => s.url)).toEqual(['https://first.example/hook']);
  });

  test('receiver lokal sukses: payload JSON utuh, HMAC terverifikasi, content-type & user-agent benar', async () => {
    const owner = await register('q-ok@contoh.id');
    const org = await createOrg(owner.cookie, 'Org OK');
    seedWebhook(org, 'https://hooks.example/penglaris', ['post.published']);
    const dispatcher = new WebhookDispatchService(db, JWT_SECRET);
    const received: Array<{ url: string; body: string; headers: Headers }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      received.push({ url: String(url), body: String(init?.body), headers: new Headers(init?.headers) });
      return new Response('terima', { status: 200 });
    }) as unknown as typeof fetch;

    const results = await dispatcher.dispatchEvent(
      org, 'post.published', { postId: 'p-ok', integrationId: 'none', integrationName: 'Kanal X' },
      { fetchImpl, resolveImpl: publicResolve, env: SIGNING_ENV },
    );
    expect(results[0]).toEqual({ outcome: 'delivered', status: 200 });
    expect(received).toHaveLength(1);
    expect(received[0].headers.get('content-type')).toBe('application/json');
    expect(received[0].headers.get('user-agent')).toBe(WEBHOOK_USER_AGENT);
    expect(JSON.parse(received[0].body)).toEqual({
      event: 'post.published', postId: 'p-ok', integrationId: 'none', integrationName: 'Kanal X',
    });
    const expectedSig = 'sha256=' + createHmac('sha256', SIGNING_ENV.WEBHOOK_SIGNING_SECRET)
      .update(received[0].body).digest('hex');
    expect(received[0].headers.get('x-penglaris-signature')).toBe(expectedSig);
    expect(webhookSignature(received[0].body, SIGNING_ENV)).toBe(expectedSig);
  });

  test('kecocokan integrasi & isolasi kegagalan: satu gagal tidak menghentikan webhook lain', async () => {
    const owner = await register('q-filter@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Filter');
    seedIntegration(org, 'int-a');
    seedIntegration(org, 'int-b');
    seedWebhook(org, 'https://hooks.example/a', ['post.published'], ['int-a']);
    seedWebhook(org, 'https://hooks.example/b', ['post.published', 'comment.new'], ['int-b']);
    seedWebhook(org, 'https://hooks.example/all', ['post.failed']);
    const dispatcher = new WebhookDispatchService(db, JWT_SECRET);
    const seen: string[] = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      seen.push(u);
      if (u.endsWith('/a')) throw new Error('dial tcp 169.254.169.254:443 connexion refused');
      return new Response('ok', { status: 200 });
    }) as unknown as typeof fetch;

    // Hanya /a (cocok int-a) yang dipanggil; /b & /all tidak.
    const r1 = await dispatcher.dispatchEvent(
      org, 'post.published', { postId: 'p-1', integrationId: 'int-a' },
      { fetchImpl, resolveImpl: publicResolve, env: SIGNING_ENV },
    );
    expect(r1).toEqual([{ outcome: 'failed', status: 0, code: 'UPSTREAM_ERROR' }]);
    expect(seen).toEqual(['https://hooks.example/a']);

    // Event comment dengan integrationId post induk int-b → hanya /b.
    seen.length = 0;
    const r2 = await dispatcher.dispatchEvent(
      org, 'comment.new', { postId: 'p-1', commentId: 'c-1', content: 'hai', integrationId: 'int-b' },
      { fetchImpl, resolveImpl: publicResolve, env: SIGNING_ENV },
    );
    expect(r2).toEqual([{ outcome: 'delivered', status: 200 }]);
    expect(seen).toEqual(['https://hooks.example/b']);

    // Dua webhook: satu gagal, satu sukses → keduanya tetap dicoba.
    seedWebhook(org, 'https://hooks.example/fail', ['post.failed']);
    seen.length = 0;
    const r3 = await dispatcher.dispatchEvent(
      org, 'post.failed', { postId: 'p-1', integrationId: 'int-a', error: 'Gagal umum' },
      { fetchImpl: (async (url: string | URL | Request) => {
          seen.push(String(url));
          return String(url).endsWith('/fail')
            ? new Response(null, { status: 500 })
            : new Response('ok', { status: 200 });
        }) as unknown as typeof fetch, resolveImpl: publicResolve, env: SIGNING_ENV },
    );
    expect(r3.map((r) => r.outcome).sort()).toEqual(['delivered', 'failed']);
    expect(seen).toHaveLength(2);
  });
});

describe('Phase 4q — pemicu (job-runner & comment)', () => {
  test('publish sukses → post.published; gagal → post.failed; hasil publish tidak berubah', async () => {
    const owner = await register('q-job@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Job');
    pay(org);
    seedIntegration(org, 'int-job');
    const h = authHeader(owner.cookie, org);
    const postId = randomToken(12);
    db.insert(posts)
      .values({
        id: postId, organizationId: org, integrationId: 'int-job',
        content: 'Konten', publishDate: new Date(Date.now() - 1000), state: 'QUEUE', group: 'g1',
      })
      .run();

    const failId = randomToken(12);
    const capture = new CapturingDispatcher(db, JWT_SECRET);
    const runner = new JobRunner({
      db,
      notificationService: new NotificationService(db),
      webhookDispatcher: capture,
      publisher: {
        publish: async (post: typeof posts.$inferSelect) => {
          if (post.id === failId) throw new Error('provider gagal');
          return { releaseURL: 'https://social.example/p/1', externalId: 'ext-q-1' };
        },
      } as any,
      enabled: false,
    });
    expect(runner.claimDuePost(postId, org)).toBe(true);
    const outcome = await runner.processClaimed(db.select().from(posts).where(eq(posts.id, postId)).get()!);
    expect(outcome).toBe('published');
    expect(capture.calls).toEqual([{
      orgId: org, event: 'post.published',
      data: { postId, integrationId: 'int-job', integrationName: 'int-job', releaseURL: 'https://social.example/p/1' },
    }]);

    // Post gagal (publisher melempar error teknis).
    db.insert(posts)
      .values({
        id: failId, organizationId: org, integrationId: 'int-job',
        content: 'Konten', publishDate: new Date(Date.now() - 1000), state: 'QUEUE', group: 'g2',
      })
      .run();
    expect(runner.claimDuePost(failId, org)).toBe(true);
    const failOutcome = await runner.processClaimed(db.select().from(posts).where(eq(posts.id, failId)).get()!);
    expect(failOutcome).toBe('failed');
    expect(capture.calls[1].event).toBe('post.failed');
    expect(capture.calls[1].data.postId).toBe(failId);
    expect(capture.calls[1].data).not.toHaveProperty('error_code');
    void h;
  });

  test('comment create → comment.new; dengan parentId → comment.reply', async () => {
    const owner = await register('q-comment@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Comment');
    seedIntegration(org, 'int-comment');
    const postId = randomToken(12);
    db.insert(posts)
      .values({
        id: postId, organizationId: org, integrationId: 'int-comment',
        content: 'Post', publishDate: new Date(), state: 'PUBLISHED', group: 'g3',
      })
      .run();

    const capture = new CapturingDispatcher(db, JWT_SECRET);
    const appWithCapture = createApp({ db, jwtSecret: JWT_SECRET, webhookDispatcher: capture });
    const h = authHeader(owner.cookie, org);

    const c1 = await appWithCapture.request(`/posts/${postId}/comments`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ comment: 'Komentar baru' }),
    });
    expect(c1.status).toBe(201);
    expect(capture.calls[0].event).toBe('comment.new');
    expect(capture.calls[0].data).toMatchObject({ postId, content: 'Komentar baru', integrationId: 'int-comment' });
    expect(capture.calls[0].data).not.toHaveProperty('authorId');
    expect(capture.calls[0].data).not.toHaveProperty('authorName');

    const c2 = await appWithCapture.request(`/posts/${postId}/comments`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ comment: 'Balasan', parentId: 'c-parent' }),
    });
    expect(c2.status).toBe(201);
    expect(capture.calls[1].event).toBe('comment.reply');
    expect(capture.calls).toHaveLength(2);
  });
});

describe('Phase 4q — endpoint POST /webhooks/test-ping/:id', () => {
  class StubDispatcher extends WebhookDispatchService {
    override async sendOne(): Promise<DispatchResult> { return { outcome: 'delivered', status: 200 }; }
  }

  test('200 ringkas untuk webhook valid; org lain 404; 401; CSRF 403; billing 402', async () => {
    const owner = await register('q-ping@contoh.id');
    const other = await register('q-ping-other@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Ping');
    const orgOther = await createOrg(other.cookie, 'Org Ping Other');
    const id = seedWebhook(org, 'https://hooks.example/ping', ['post.published']);
    const seedOther = seedWebhook(orgOther, 'https://hooks.example/other', ['post.published']);

    const stubApp = createApp({
      db, jwtSecret: JWT_SECRET,
      webhookDispatcher: new StubDispatcher(db, JWT_SECRET),
    });
    const h = authHeader(owner.cookie, org);

    // Tanpa subscription → 402 (@CheckPolicies legacy controller :54).
    expect((await stubApp.request(`/webhooks/test-ping/${id}`, { method: 'POST', headers: h })).status).toBe(402);
    pay(org);
    pay(orgOther);

    const ok = await stubApp.request(`/webhooks/test-ping/${id}`, { method: 'POST', headers: h });
    expect(ok.status).toBe(200);
    expect((await ok.json()).data).toEqual({ success: true, status: 200 });

    // IDOR lintas org → 404.
    expect((await stubApp.request(`/webhooks/test-ping/${seedOther}`, { method: 'POST', headers: h })).status).toBe(404);
    // Tanpa token → 401.
    expect((await stubApp.request(`/webhooks/test-ping/${id}`, { method: 'POST' })).status).toBe(401);
    // Cookie tanpa CSRF → 403.
    expect((await stubApp.request(`/webhooks/test-ping/${id}`, {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-Org-Id': org },
    })).status).toBe(403);
    // Cookie dengan CSRF → 200.
    const viaCookie = await stubApp.request(`/webhooks/test-ping/${id}`, {
      method: 'POST',
      headers: { Cookie: owner.cookie, 'X-Org-Id': org, 'x-csrf-token': csrfFromCookie(owner.cookie) },
    });
    expect(viaCookie.status).toBe(200);
    expect((await viaCookie.json()).data).toEqual({ success: true, status: 200 });
    // POST /webhooks/send tetap ditunda → 404.
    expect((await stubApp.request('/webhooks/send', { method: 'POST', headers: h })).status).toBe(404);
    expect(db.select({ id: webhooks.id }).from(webhooks).where(and(eq(webhooks.id, id))).get()?.id).toBe(id);
  });
});
