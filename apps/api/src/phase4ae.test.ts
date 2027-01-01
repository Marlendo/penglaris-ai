import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import {
  appRoles,
  applyMigrations,
  campaigns,
  createLocalDb,
  integrations,
  postCommentReads,
  posts,
  seedRbacCatalog,
  socialComments,
  userOrganizations,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';

const JWT_SECRET = 'pm0001-phase4ae-test-jwt-secret-at-least-32-chars-long';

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
async function get(path: string, cookie: string, orgId: string) {
  return app.request(path, {
    headers: { Authorization: `Bearer ${accessFromCookie(cookie)}`, 'X-Org-Id': orgId },
  });
}

let owner: Awaited<ReturnType<typeof register>>;
let other: Awaited<ReturnType<typeof register>>;
let viewer: Awaited<ReturnType<typeof register>>;
let orgA: string;
let orgB: string;
const T = (ms: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, 0, ms));

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
  owner = await register('sc-owner@contoh.id');
  other = await register('sc-other@contoh.id');
  viewer = await register('sc-viewer@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Sosial A');
  orgB = await createOrg(other.cookie, 'Org Sosial B');

  const viewerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'viewer'), isNull(appRoles.organizationId)))
    .get()!.id;
  db.insert(userOrganizations)
    .values({ userId: viewer.userId, organizationId: orgA, roleId: viewerRole, disabled: false })
    .run();

  db.insert(integrations).values([
    {
      id: 'int-a', organizationId: orgA, internalId: 'ig-a', name: 'Instagram A',
      providerIdentifier: 'instagram', type: 'instagram',
      token: 'tok-rahasia-integrasi-a', refreshToken: 'ref-rahasia-a', picture: 'ig-a.png',
    },
    {
      id: 'int-b', organizationId: orgB, internalId: 'ig-b', name: 'Instagram B',
      providerIdentifier: 'instagram', type: 'instagram',
      token: 'tok-rahasia-integrasi-b', refreshToken: 'ref-rahasia-b',
    },
  ]).run();
  db.insert(campaigns)
    .values({ id: 'camp-a', organizationId: orgA, name: 'Kampanye A' })
    .run();
  db.insert(posts).values([
    {
      id: 'post-a1', organizationId: orgA, integrationId: 'int-a',
      publishDate: T(0), content: 'Postingan A1', group: 'g',
      releaseId: 'rel-a1', campaignId: 'camp-a',
    },
    {
      id: 'post-a2', organizationId: orgA, integrationId: 'int-a',
      publishDate: T(0), content: 'Postingan A2', group: 'g',
      releaseId: null,
    },
    {
      id: 'post-b', organizationId: orgB, integrationId: 'int-b',
      publishDate: T(0), content: 'Postingan B', group: 'g',
      releaseId: 'rel-b',
    },
  ]).run();
  db.insert(socialComments).values([
    {
      id: 'sc-a1', organizationId: orgA, postId: 'post-a1', integrationId: 'int-a',
      platformCommentId: 'p1', authorId: 'ext-1', authorName: 'Dina',
      authorUsername: '@dina', authorPicture: 'https://cdn.example/dina.png',
      content: 'Komentar tinggi', likeCount: 3, replyCount: 1, isOwn: false,
      platformCreatedAt: T(5000), raw: '{"token":"rahasia-raw-a"}',
      status: 'needs_reply', sentiment: 'negative', priority: 'high',
      sentimentConfidence: 0.91, assigneeId: owner.userId,
    },
    {
      id: 'sc-a2', organizationId: orgA, postId: 'post-a1', integrationId: 'int-a',
      platformCommentId: 'p2', authorId: 'ext-2', authorName: 'Budi',
      content: 'Sudah ditangani', isOwn: false,
      platformCreatedAt: T(4000), status: 'handled', sentiment: 'positive', priority: 'low',
    },
    {
      id: 'sc-a3', organizationId: orgA, postId: 'post-a1', integrationId: 'int-a',
      platformCommentId: 'p3', authorId: 'ext-3', authorName: 'Sari',
      content: 'Diabaikan', isOwn: false,
      platformCreatedAt: T(3000), status: 'ignored',
    },
    {
      id: 'sc-a4', organizationId: orgA, postId: 'post-a1', integrationId: 'int-a',
      platformCommentId: 'p4', authorId: 'ext-me', authorName: 'Tim Kami',
      content: 'Balasan tim', isOwn: true,
      platformCreatedAt: T(2000), status: 'needs_reply',
    },
    {
      id: 'sc-a5', organizationId: orgA, postId: 'post-a2', integrationId: 'int-a',
      platformCommentId: 'p5', authorId: 'ext-5', authorName: 'Rani',
      content: 'Postingan tanpa release', isOwn: false,
      platformCreatedAt: T(6000), status: 'needs_reply',
    },
    {
      id: 'sc-b1', organizationId: orgB, postId: 'post-b', integrationId: 'int-b',
      platformCommentId: 'pb1', authorId: 'ext-b', authorName: 'Pengguna B',
      content: 'Rahasia org B', isOwn: false,
      platformCreatedAt: T(7000), raw: '{"secret":"rahasia-raw-b"}',
      status: 'needs_reply',
    },
  ]).run();
  db.insert(postCommentReads)
    .values({ userId: owner.userId, postId: 'post-a1', lastReadAt: T(3500), lastReadCount: 2 })
    .run();
});

afterAll(() => local.close());

describe('Phase 4ae — social comments read (DB lokal, tanpa outbound)', () => {
  test('inbox org-scoped: urutan desc, whitelist tanpa token/raw/internal id, unread-count', async () => {
    const inbox = (await (await get('/posts/inbox', owner.cookie, orgA)).json()).data;
    expect(inbox.comments.map((c: any) => c.id)).toEqual(['sc-a5', 'sc-a1', 'sc-a2', 'sc-a3', 'sc-a4']);
    expect(inbox.nextCursor).toBeUndefined();
    expect(inbox.comments[1]).toMatchObject({
      id: 'sc-a1', content: 'Komentar tinggi', authorName: 'Dina',
      authorUsername: '@dina', authorPicture: 'https://cdn.example/dina.png',
      status: 'needs_reply', isOwn: false, likeCount: 3, likedByMe: false,
      assigneeId: owner.userId, sentiment: 'negative', priority: 'high', sentimentConfidence: 0.91,
      post: {
        id: 'post-a1', content: 'Postingan A1',
        integration: { name: 'Instagram A', providerIdentifier: 'instagram', picture: 'ig-a.png' },
      },
    });
    const serialized = JSON.stringify(inbox);
    for (const secret of [
      'tok-rahasia-integrasi-a', 'ref-rahasia-a', 'rahasia-raw-a', 'rahasia-raw-b',
      'sc-b1', 'Rahasia org B', 'organizationId', 'integrationId', 'authorId',
      'platformCommentId', 'parentPlatformCommentId', 'refreshToken', 'token',
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect((await (await get('/posts/inbox/unread-count', owner.cookie, orgA)).json()).data)
      .toEqual({ unreadCount: 3 });

    const inboxB = (await (await get('/posts/inbox', other.cookie, orgB)).json()).data;
    expect(inboxB.comments.map((c: any) => c.id)).toEqual(['sc-b1']);
    expect(JSON.stringify(inboxB)).not.toContain('tok-rahasia-integrasi-a');
    expect((await (await get('/posts/inbox/unread-count', other.cookie, orgB)).json()).data)
      .toEqual({ unreadCount: 1 });
  });

  test('filter status/unreadOnly/assignee/integration/campaign/sentiment/priority + cursor + sortBy', async () => {
    const ids = async (qs: string) =>
      (await (await get(`/posts/inbox?${qs}`, owner.cookie, orgA)).json()).data.comments.map((c: any) => c.id);
    // status filter tidak menyaring isOwn (repository :23-25); sc-a4 ikut.
    expect(await ids('status=needs_reply')).toEqual(['sc-a5', 'sc-a1', 'sc-a4']);
    expect(await ids('unreadOnly=true')).toEqual(['sc-a5', 'sc-a1', 'sc-a3']);
    expect(await ids('status=needs_reply&unreadOnly=true')).toEqual(['sc-a5', 'sc-a1']);
    expect(await ids(`assigneeId=${owner.userId}`)).toEqual(['sc-a1']);
    expect(await ids('integrationId=int-a')).toEqual(['sc-a5', 'sc-a1', 'sc-a2', 'sc-a3', 'sc-a4']);
    expect(await ids('integrationId=int-b')).toEqual([]);
    expect(await ids('campaignId=camp-a')).toEqual(['sc-a1', 'sc-a2', 'sc-a3', 'sc-a4']);
    expect(await ids('sentiment=negative&priority=high')).toEqual(['sc-a1']);

    const page1 = (await (await get('/posts/inbox?limit=2', owner.cookie, orgA)).json()).data;
    expect(page1.comments.map((c: any) => c.id)).toEqual(['sc-a5', 'sc-a1']);
    expect(page1.nextCursor).toBe(T(5000).toISOString());
    const page2 = (await (await get(`/posts/inbox?limit=2&cursor=${encodeURIComponent(page1.nextCursor)}`, owner.cookie, orgA)).json()).data;
    expect(page2.comments.map((c: any) => c.id)).toEqual(['sc-a2', 'sc-a3']);

    const sorted = (await (await get('/posts/inbox?limit=2&sortBy=priority', owner.cookie, orgA)).json()).data;
    expect(sorted.comments.map((c: any) => c.id)).toEqual(['sc-a1', 'sc-a5']);
  });

  test('per-post: org-scoped 404, releaseId missing, unreadCount berdasar postCommentReads', async () => {
    const comments = (await (await get('/posts/post-a1/social-comments', owner.cookie, orgA)).json()).data;
    expect(comments.comments.map((c: any) => c.id)).toEqual(['sc-a1', 'sc-a2', 'sc-a3', 'sc-a4']);
    expect(comments.nextCursor).toBeUndefined();
    expect(comments.unreadCount).toBe(2);
    expect(JSON.stringify(comments)).not.toContain('tok-rahasia-integrasi-a');
    const paged = (await (await get(`/posts/post-a1/social-comments?cursor=${encodeURIComponent(T(5000).toISOString())}`, owner.cookie, orgA)).json()).data;
    expect(paged.comments.map((c: any) => c.id)).toEqual(['sc-a2', 'sc-a3', 'sc-a4']);
    expect((await (await get('/posts/post-a1/social-comments/unread-count', owner.cookie, orgA)).json()).data)
      .toEqual({ unreadCount: 2 });

    // releaseId null/missing → kosong mengikuti service :276-278.
    expect((await (await get('/posts/post-a2/social-comments', owner.cookie, orgA)).json()).data)
      .toEqual({ comments: [], nextCursor: undefined, unreadCount: 0 });

    // IDOR lintas org → 404, tidak bocor.
    expect((await get('/posts/post-b/social-comments', owner.cookie, orgA)).status).toBe(404);
    expect((await get('/posts/post-b/social-comments/unread-count', owner.cookie, orgA)).status).toBe(404);
    expect((await get('/posts/tidak-ada/social-comments', owner.cookie, orgA)).status).toBe(404);
    const commentsB = (await (await get('/posts/post-b/social-comments', other.cookie, orgB)).json()).data;
    expect(commentsB.comments.map((c: any) => c.id)).toEqual(['sc-b1']);
    expect(JSON.stringify(commentsB)).not.toContain('rahasia-raw-b');
  });

  test('guard: 401, tanpa RBAC/billing pada GET (controller lama), Zod strict 400, mutasi 404', async () => {
    expect((await app.request('/posts/inbox', { headers: { 'X-Org-Id': orgA } })).status).toBe(401);
    expect((await app.request('/posts/inbox/unread-count')).status).toBe(401);
    expect((await get('/posts/inbox', viewer.cookie, orgA)).status).toBe(200);
    expect((await get('/posts/post-a1/social-comments', viewer.cookie, orgA)).status).toBe(200);
    expect((await get('/posts/inbox?status=unknown', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/posts/inbox?cursor=besok', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/posts/inbox?limit=51', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/posts/inbox?unknown=1', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/posts/post-a1/social-comments?unknown=1', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/posts/bad;id/social-comments', owner.cookie, orgA)).status).toBe(400);

    // Sync provider & mutasi sosial tidak dipasang (tanpa outbound).
    expect((await app.request('/posts/inbox/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessFromCookie(owner.cookie)}`, 'X-Org-Id': orgA },
    })).status).toBe(404);
    expect((await app.request('/posts/post-a1/social-comments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessFromCookie(owner.cookie)}`, 'X-Org-Id': orgA },
      body: '{}',
    })).status).toBe(404);
    expect((await app.request('/posts/post-a1/social-comments/sc-a1/reply', { method: 'POST' })).status).toBe(404);
    expect((await app.request('/posts/post-a1/social-comments/sc-a1/like', { method: 'POST' })).status).toBe(404);
    expect((await app.request('/posts/post-a1/social-comments/sc-a1/status', { method: 'POST' })).status).toBe(404);
    expect((await app.request('/posts/post-a1/social-comments/sc-a1/assign', { method: 'POST' })).status).toBe(404);
    expect((await app.request('/posts/inbox/bulk-read', { method: 'POST' })).status).toBe(404);
  });
});
