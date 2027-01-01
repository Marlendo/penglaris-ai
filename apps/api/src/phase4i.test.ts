import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  analyticsAlertRules,
  analyticsSnapshots,
  applyMigrations,
  comments,
  createLocalDb,
  integrations,
  postAnalyticsSnapshots,
  posts,
  seedRbacCatalog,
  userOrganizations,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { randomToken } from './lib/crypto';

const JWT_SECRET = 'pm0001-phase4i-test-jwt-secret-at-least-32-chars-long';

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;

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

function authHeader(cookie: string, orgId: string): Record<string, string> {
  return { Authorization: `Bearer ${accessFromCookie(cookie)}`, 'X-Org-Id': orgId };
}

function provision(orgId: string): { integrationId: string; postId: string } {
  const integrationId = randomToken(16);
  db.insert(integrations)
    .values({
      id: integrationId,
      internalId: `ext-${integrationId.slice(0, 8)}`,
      organizationId: orgId,
      name: 'Kanal Analitik',
      providerIdentifier: 'x',
      type: 'social',
      token: 'encrypted',
    })
    .run();
  const postId = randomToken(16);
  db.insert(posts)
    .values({
      id: postId,
      organizationId: orgId,
      integrationId,
      content: 'Postingan analitik',
      publishDate: new Date('2027-06-01T10:00:00.000Z'),
      state: 'PUBLISHED',
      group: randomToken(8),
    })
    .run();
  return { integrationId, postId };
}

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
});

afterAll(() => local.close());

describe('Phase 4i — post comments & analytics read', () => {
  test('komentar org sendiri 201+list; post org lain 404; hapus bukan author 403', async () => {
    const a = await register('eng-a@contoh.id');
    const b = await register('eng-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org Eng A');
    const orgB = await createOrg(b.cookie, 'Org Eng B');
    const { postId: postA } = provision(orgA);
    const editorRole = db
      .select({ roleId: userOrganizations.roleId })
      .from(userOrganizations)
      .where(eq(userOrganizations.userId, a.userId))
      .get()!.roleId;
    db.insert(userOrganizations)
      .values({ id: randomToken(16), userId: b.userId, organizationId: orgA, roleId: editorRole })
      .run();
    const hA = authHeader(a.cookie, orgA);
    const hB = authHeader(b.cookie, orgB);
    const hBA = authHeader(b.cookie, orgA);

    const created = await app.request(`/posts/${postA}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ comment: 'Catatan internal A' }),
    });
    expect(created.status).toBe(201);
    const comment = (await created.json()).data.comment;
    expect(comment.content).toBe('Catatan internal A');
    expect(comment.isMine).toBe(true);

    const listed = await (await app.request(`/posts/${postA}/comments`, { headers: hA })).json();
    expect(listed.data.comments).toHaveLength(1);
    expect(listed.data.comments[0].authorId).toBe(a.userId);

    // Post org lain → 404 pada list dan create.
    expect((await app.request(`/posts/${postA}/comments`, { headers: hB })).status).toBe(404);
    expect((await app.request(`/posts/${postA}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hB },
      body: JSON.stringify({ comment: 'Disusupi' }),
    })).status).toBe(404);

    // Hapus oleh non-author → 403; oleh author → soft-delete.
    expect((await app.request(`/posts/${postA}/comments/${comment.id}`, {
      method: 'DELETE', headers: hBA,
    })).status).toBe(403);
    expect((await app.request(`/posts/${postA}/comments/${comment.id}`, {
      method: 'DELETE', headers: hA,
    })).status).toBe(200);
    expect(db.select().from(comments).where(eq(comments.id, comment.id)).get()?.deletedAt).not.toBeNull();
    expect((await (await app.request(`/posts/${postA}/comments`, { headers: hA })).json()).data.comments).toEqual([]);

    // Zod strict menolak field tak dikenal.
    expect((await app.request(`/posts/${postA}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ comment: 'A', organizationId: orgB }),
    })).status).toBe(400);
  });

  test('analytics ringkasan mengagregat snapshot; kosong jujur; per-post & alert rules', async () => {
    const a = await register('eng-an@contoh.id');
    const empty = await register('eng-empty@contoh.id');
    const org = await createOrg(a.cookie, 'Org Analitik');
    const emptyOrg = await createOrg(empty.cookie, 'Org Kosong');
    const { integrationId, postId } = provision(org);
    provision(emptyOrg);
    const h = authHeader(a.cookie, org);
    const hEmpty = authHeader(empty.cookie, emptyOrg);

    const today = new Date();
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    db.insert(analyticsSnapshots)
      .values([
        { id: randomToken(16), organizationId: org, integrationId, metric: 'views', value: 100, date: day },
        { id: randomToken(16), organizationId: org, integrationId, metric: 'views', value: 50, date: new Date(day.getTime() + 86_400_000) },
        { id: randomToken(16), organizationId: org, integrationId, metric: 'likes', value: 12, date: day },
        { id: randomToken(16), organizationId: org, integrationId, metric: 'views', value: 999, date: new Date(day.getTime() - 40 * 86_400_000) },
      ])
      .run();
    db.insert(postAnalyticsSnapshots)
      .values([
        { id: randomToken(16), organizationId: org, postId, integrationId, metric: 'impressions', value: 400, date: day },
        { id: randomToken(16), organizationId: org, postId, integrationId, metric: 'clicks', value: 9, date: day },
      ])
      .run();
    db.insert(analyticsAlertRules)
      .values({
        id: randomToken(16),
        organizationId: org,
        integrationId,
        metric: 'views',
        comparator: '>',
        threshold: 500,
        direction: 'up',
        enabled: true,
      })
      .run();

    const from = day.toISOString().slice(0, 10);
    const to = new Date(day.getTime() + 86_400_000).toISOString().slice(0, 10);
    const summary = await (await app.request(`/analytics/summary?from=${from}&to=${to}`, { headers: h })).json();
    expect(summary.data.summary.empty).toBe(false);
    expect(summary.data.summary.kpis.find((k: any) => k.metric === 'views').total).toBe(150);
    expect(summary.data.summary.kpis.find((k: any) => k.metric === 'likes').total).toBe(12);
    expect(summary.data.summary.series.views).toHaveLength(2);
    expect(summary.data.summary.byChannel[0].name).toBe('Kanal Analitik');
    for (const forbidden of ['organizationId', 'userId', 'integrationId']) {
      expect(JSON.stringify(summary.data)).not.toContain(forbidden);
    }
    // Alias yang dipakai hook FE.
    const overviewAlias = await (await app.request(`/public/v1/analytics/overview?from=${from}&to=${to}`, { headers: h })).json();
    expect(overviewAlias.data.summary.kpis.find((k: any) => k.metric === 'views').total).toBe(150);

    // Snapshot kosong → 200 data kosong jujur (bukan error).
    const blank = await (await app.request('/analytics/summary', { headers: hEmpty })).json();
    expect(blank.data.summary.empty).toBe(true);
    expect(blank.data.summary.kpis).toEqual([]);
    expect(blank.data.summary.byChannel).toEqual([]);

    const postDetail = await (await app.request(`/analytics/posts/${postId}`, { headers: h })).json();
    expect(postDetail.data.analytics.empty).toBe(false);
    expect(postDetail.data.analytics.post.state).toBe('PUBLISHED');
    expect(postDetail.data.analytics.metrics.find((m: any) => m.metric === 'impressions').total).toBe(400);
    expect(postDetail.data.analytics.metrics.find((m: any) => m.metric === 'clicks').latest.value).toBe(9);
    expect((await app.request(`/public/v1/analytics/post/${postId}`, { headers: h })).status).toBe(200);

    const rules = await (await app.request('/analytics/alert-rules', { headers: h })).json();
    expect(rules.data.alertRules).toHaveLength(1);
    expect(rules.data.alertRules[0].channelName).toBe('Kanal Analitik');
    expect(JSON.stringify(rules.data)).not.toContain('organizationId');
    expect((await (await app.request('/analytics/alert-rules', { headers: hEmpty })).json()).data.alertRules).toEqual([]);

    // Post org lain → 404 pada analytics per-post.
    expect((await app.request(`/analytics/posts/${postId}`, { headers: hEmpty })).status).toBe(404);
  });

  test('tanpa token 401; cookie tanpa CSRF 403', async () => {
    const a = await register('eng-guard@contoh.id');
    const org = await createOrg(a.cookie, 'Org Guard');
    const { postId } = provision(org);

    expect((await app.request(`/posts/${postId}/comments`)).status).toBe(401);
    expect((await app.request('/analytics/summary')).status).toBe(401);

    const noCsrf = await app.request(`/posts/${postId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: a.cookie, 'X-Org-Id': org },
      body: JSON.stringify({ comment: 'Butuh CSRF' }),
    });
    expect(noCsrf.status).toBe(403);
  });
});
