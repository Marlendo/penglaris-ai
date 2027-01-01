import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { and, eq, lte } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  inngestFunctionRuns,
  integrations,
  notifications,
  posts,
  seedRbacCatalog,
  subscriptions,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { randomToken } from './lib/crypto';
import { ChannelCredentialsService } from './services/channel-credentials-service';
import { JobRunner } from './services/job-runner';
import { NotificationService } from './services/notification-service';
import { PublisherUnavailableError, UnconfiguredPostPublisher, type PostPublisher } from './services/post-publisher';

const JWT_SECRET = 'pm0001-phase4g-test-jwt-secret-at-least-32-chars-long';

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;
let notificationService: NotificationService;
let credentialsService: ChannelCredentialsService;

function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((entry) => entry.split(';')[0])
    .filter((pair) => !/=$/.test(pair))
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

function provision(orgId: string): string {
  db.insert(subscriptions)
    .values({ id: randomToken(16), organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 5 })
    .run();
  const integrationId = randomToken(16);
  db.insert(integrations)
    .values({
      id: integrationId,
      internalId: `ext-${integrationId.slice(0, 8)}`,
      organizationId: orgId,
      name: 'Channel Uji',
      providerIdentifier: 'x',
      type: 'social',
      token: 'encrypted',
    })
    .run();
  return integrationId;
}

function insertPost(orgId: string, integrationId: string, publishDate: Date, state: 'QUEUE' | 'ERROR' = 'QUEUE'): string {
  const id = randomToken(16);
  db.insert(posts)
    .values({
      id,
      organizationId: orgId,
      integrationId,
      content: 'Konten job',
      publishDate,
      state,
      group: randomToken(8),
      ...(state === 'ERROR' ? { error: 'error sebelumnya' } : {}),
    })
    .run();
  return id;
}

function authHeader(cookie: string, orgId: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessFromCookie(cookie)}`,
    'X-Org-Id': orgId,
  };
}

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  notificationService = new NotificationService(db);
  credentialsService = new ChannelCredentialsService(db);
  app = createApp({ db, jwtSecret: JWT_SECRET, notificationService });
});

afterAll(() => local.close());

// Isolasi antar test: buang post DUE yang tertinggal dari test sebelumnya.
beforeEach(() => {
  db.update(posts)
    .set({ deletedAt: new Date() })
    .where(and(eq(posts.state, 'QUEUE'), lte(posts.publishDate, new Date())))
    .run();
});

describe('Phase 4g — in-process job runner & publisher', () => {
  test('DUE post → publisher sukses (fake) → PUBLISHED + notifikasi + ledger', async () => {
    const a = await register('job-ok@contoh.id');
    const org = await createOrg(a.cookie, 'Org Job OK');
    const integrationId = provision(org);
    const postId = insertPost(org, integrationId, new Date(Date.now() - 1000));

    const seenCredentials: Array<unknown> = [];
    const publisher: PostPublisher = {
      async publish(_post, integration, credentials) {
        expect(integration.id).toBe(integrationId);
        seenCredentials.push(credentials);
        return { releaseURL: 'https://contoh.id/post/1', externalId: 'ext-1' };
      },
    };
    const runner = new JobRunner({ db, notificationService, credentialsService, publisher });
    const result = await runner.tick();
    expect(result).toEqual({ processed: 1, published: 1, failed: 0 });

    const row = db.select().from(posts).where(eq(posts.id, postId)).get()!;
    expect(row.state).toBe('PUBLISHED');
    expect(row.error).toBeNull();
    expect(row.releaseURL).toBe('https://contoh.id/post/1');

    const ledger = db
      .select()
      .from(inngestFunctionRuns)
      .where(eq(inngestFunctionRuns.functionId, `post-publish-local:${postId}`))
      .get()!;
    expect(ledger.status).toBe('completed');
    expect(ledger.completedAt).not.toBeNull();

    const list = await (await app.request('/notifications', { headers: authHeader(a.cookie, org) })).json();
    expect(list.data.notifications).toHaveLength(1);
    expect(list.data.notifications[0].type).toBe('post_published');
    expect(list.data.notifications[0].metadata.postId).toBe(postId);
    expect(seenCredentials).toHaveLength(1);
  });

  test('publisher gagal → ERROR + notifikasi gagal, tidak pernah PUBLISHED', async () => {
    const a = await register('job-fail@contoh.id');
    const org = await createOrg(a.cookie, 'Org Job Fail');
    const integrationId = provision(org);
    const postId = insertPost(org, integrationId, new Date(Date.now() - 2000));

    const failing: PostPublisher = {
      async publish() {
        throw new PublisherUnavailableError('rahasia-token-jangan-bocor');
      },
    };
    const runner = new JobRunner({ db, notificationService, credentialsService, publisher: failing });
    expect(await runner.tick()).toEqual({ processed: 1, published: 0, failed: 1 });

    const row = db.select().from(posts).where(eq(posts.id, postId)).get()!;
    expect(row.state).toBe('ERROR');
    expect(row.error).toContain('klien provider channel belum tersedia');
    expect(row.error).not.toContain('rahasia-token-jangan-bocor');

    const ledger = db
      .select()
      .from(inngestFunctionRuns)
      .where(eq(inngestFunctionRuns.functionId, `post-publish-local:${postId}`))
      .get()!;
    expect(ledger.status).toBe('failed');
    expect(ledger.error).not.toContain('rahasia-token-jangan-bocor');

    const list = await (await app.request('/notifications', { headers: authHeader(a.cookie, org) })).json();
    expect(list.data.notifications).toHaveLength(1);
    expect(list.data.notifications[0].type).toBe('post_failed');

    // Tick berikutnya TIDAK memproses ulang ERROR (retry hanya lewat PATCH ERROR→QUEUE).
    expect(await runner.tick()).toEqual({ processed: 0, published: 0, failed: 0 });
    const promoted = await app.request(`/posts/${postId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeader(a.cookie, org) },
      body: JSON.stringify({ state: 'QUEUE' }),
    });
    expect(promoted.status).toBe(200);
  });

  test('publisher default gagal jujur (tanpa adapter produksi)', async () => {
    const a = await register('job-default@contoh.id');
    const org = await createOrg(a.cookie, 'Org Default Publisher');
    const integrationId = provision(org);
    const postId = insertPost(org, integrationId, new Date(Date.now() - 1000));

    const runner = new JobRunner({ db, notificationService, credentialsService });
    expect(await runner.tick()).toEqual({ processed: 1, published: 0, failed: 1 });
    expect(db.select().from(posts).where(eq(posts.id, postId)).get()?.state).toBe('ERROR');
    await expect(new UnconfiguredPostPublisher().publish({} as never, {} as never, null))
      .rejects.toThrow(PublisherUnavailableError);
  });

  test('post belum due tidak disentuh; claim atomik menolak dobel', async () => {
    const a = await register('job-claim@contoh.id');
    const org = await createOrg(a.cookie, 'Org Claim');
    const integrationId = provision(org);
    const dueId = insertPost(org, integrationId, new Date(Date.now() - 1000));
    const futureId = insertPost(org, integrationId, new Date(Date.now() + 3_600_000));

    // Claim berurutan: hanya satu yang menang.
    expect(new JobRunner({ db, publisher: { async publish() { return {}; } } }).claimDuePost(dueId, org)).toBe(true);
    expect(new JobRunner({ db, publisher: { async publish() { return {}; } } }).claimDuePost(dueId, org)).toBe(false);
    expect(db.select().from(posts).where(eq(posts.id, dueId)).get()?.state).toBe('PUBLISHING');

    // Kembalikan ke QUEUE lalu uji tick paralel.
    db.update(posts).set({ state: 'QUEUE' }).where(eq(posts.id, dueId)).run();
    let calls = 0;
    const publisher: PostPublisher = {
      async publish() {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return { releaseURL: 'https://contoh.id/post/claim', externalId: 'claim-1' };
      },
    };
    const runner = new JobRunner({ db, notificationService, credentialsService, publisher });
    const [first, second] = await Promise.all([runner.tick(), runner.tick()]);
    expect(first.published + second.published).toBe(1);
    expect(calls).toBe(1);

    expect(db.select().from(posts).where(eq(posts.id, futureId)).get()?.state).toBe('QUEUE');
    expect(
      db.select().from(notifications).where(and(eq(notifications.organizationId, org))).all().length,
    ).toBeGreaterThanOrEqual(1);
  });

  test('JOBS_ENABLED=false → runner tidak memproses', async () => {
    const a = await register('job-disabled@contoh.id');
    const org = await createOrg(a.cookie, 'Org Disabled');
    const integrationId = provision(org);
    const postId = insertPost(org, integrationId, new Date(Date.now() - 1000));

    const runner = new JobRunner({ db, notificationService, enabled: false, publisher: { async publish() { return {}; } } });
    runner.start();
    expect(await runner.tick()).toEqual({ processed: 0, published: 0, failed: 0 });
    runner.stop();
    expect(db.select().from(posts).where(eq(posts.id, postId)).get()?.state).toBe('QUEUE');
  });
});
