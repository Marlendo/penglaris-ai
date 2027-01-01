import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  seedRbacCatalog,
  appRoles,
  appRolePermissions,
  comments,
  permissions,
  integrations,
  postCommentReads,
  posts,
  userOrganizations,
  userProfiles,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';

const JWT_SECRET = 'pm0001-phase4r-test-jwt-secret-at-least-32-chars';
const T = (min: number) => new Date(Date.UTC(2027, 0, 1, 10, min, 0));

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
function seedIntegration(orgId: string, id: string): void {
  db.insert(integrations)
    .values({ id, organizationId: orgId, internalId: `ext-${id}`, name: id, providerIdentifier: 'x', type: 'social', token: 'encrypted' })
    .run();
}
function seedPost(orgId: string, integrationId: string, id: string, title: string | null): void {
  db.insert(posts)
    .values({ id, organizationId: orgId, integrationId, content: `Konten ${id}`, publishDate: T(0), state: 'PUBLISHED', group: `g-${id}`, title })
    .run();
}
function addComment(orgId: string, postId: string, userId: string, content: string, minute: number): string {
  const id = `cm-${postId}-${minute}`;
  db.insert(comments)
    .values({ id, organizationId: orgId, postId, userId, content, createdAt: T(minute), updatedAt: T(minute) })
    .run();
  return id;
}
function getInbox(cookie: string, orgId: string, query = '') {
  return app.request(`/comments${query}`, { headers: authHeader(cookie, orgId) });
}

let owner: Awaited<ReturnType<typeof register>>;
let member: Awaited<ReturnType<typeof register>>;
let outsider: Awaited<ReturnType<typeof register>>;
let orgA: string;
let orgB: string;
let pA1: string;
let pA2: string;
let pB: string;
let cA1a: string;
let cA1b: string;
let cA2: string;
let cB: string;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });

  owner = await register('r-owner@contoh.id');
  member = await register('r-member@contoh.id');
  outsider = await register('r-outsider@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org A Inbox');
  orgB = await createOrg(outsider.cookie, 'Org B Inbox');

  const memberRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'member'), isNull(appRoles.organizationId)))
    .get()!;
  db.insert(userOrganizations)
    .values({ userId: member.userId, organizationId: orgA, roleId: memberRole.id, disabled: false })
    .run();

  db.insert(userProfiles)
    .values([
      { userId: owner.userId, name: 'Ana', lastName: 'Beltran' },
      { userId: member.userId, name: 'Budi', lastName: 'Santoso' },
    ])
    .run();

  seedIntegration(orgA, 'int-a');
  seedIntegration(orgB, 'int-b');
  pA1 = 'post-a1'; pA2 = 'post-a2'; pB = 'post-b';
  seedPost(orgA, 'int-a', pA1, 'Judul Post Satu');
  seedPost(orgA, 'int-a', pA2, null);
  seedPost(orgB, 'int-b', pB, 'Judul Org B');

  cA1a = addComment(orgA, pA1, owner.userId, 'Komentar owner lama', 1);
  cA1b = addComment(orgA, pA1, member.userId, 'Komentar member baru', 5);
  cA2 = addComment(orgA, pA2, member.userId, 'Komentar di post tanpa judul', 3);
  cB = addComment(orgB, pB, outsider.userId, 'Komentar rahasia org B', 9);

  // Read-state per-(userId, postId) persis 4i: owner membaca post A1 pada T(3),
  // sehingga cA1a (T1) readByMe=true dan cA1b (T5) readByMe=false; post A2 belum dibaca.
  db.insert(postCommentReads)
    .values({ userId: owner.userId, postId: pA1, lastReadAt: T(3), lastReadCount: 1 })
    .run();
});

afterAll(() => local.close());

describe('Phase 4r — GET /comments inbox internal', () => {
  test('lintas 2 post urutan terbaru dulu + total benar + whitelist field', async () => {
    const res = await getInbox(owner.cookie, orgA, '?page=0&limit=20&unread=false');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.total).toBe(3);
    expect(body.data.comments.map((c: any) => c.id)).toEqual([cA1b, cA2, cA1a]);
    expect(body.data.comments[0]).toEqual({
      id: cA1b,
      postId: pA1,
      postTitle: 'Judul Post Satu',
      content: 'Komentar member baru',
      authorName: 'Budi Santoso',
      isMine: false,
      readByMe: false,
      createdAt: T(5).toISOString(),
    });
    expect(body.data.comments[1]).toMatchObject({
      id: cA2, postId: pA2, postTitle: null, authorName: 'Budi Santoso',
      isMine: false, readByMe: false,
    });
    expect(body.data.comments[2]).toMatchObject({
      id: cA1a, authorName: 'Ana Beltran', isMine: true, readByMe: true,
    });
    for (const c of body.data.comments) {
      expect(Object.keys(c).sort()).toEqual([
        'authorName', 'content', 'createdAt', 'id', 'isMine', 'postId', 'postTitle', 'readByMe',
      ]);
    }
  });

  test('filter unread=true hanya readByMe=false memakai PostCommentRead existing', async () => {
    const res = await getInbox(owner.cookie, orgA, '?unread=true');
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data.total).toBe(2);
    expect(data.comments.map((c: any) => c.id)).toEqual([cA1b, cA2]);
    expect(data.comments.every((c: any) => c.readByMe === false)).toBe(true);
  });

  test('isMine benar untuk dua user (owner vs member)', async () => {
    const asOwner = (await (await getInbox(owner.cookie, orgA)).json()).data.comments;
    const asMember = (await (await getInbox(member.cookie, orgA)).json()).data.comments;
    expect(asOwner.map((c: any) => [c.id, c.isMine])).toEqual([
      [cA1b, false], [cA2, false], [cA1a, true],
    ]);
    expect(asMember.map((c: any) => [c.id, c.isMine])).toEqual([
      [cA1b, true], [cA2, true], [cA1a, false],
    ]);
    // Member belum punya post_comment_reads → semua readByMe=false.
    expect(asMember.every((c: any) => c.readByMe === false)).toBe(true);
  });

  test('isolasi org: komentar/post org lain tidak muncul; post org lain 404; konteks asing 403', async () => {
    const asOwner = (await (await getInbox(owner.cookie, orgA)).json()).data;
    expect(asOwner.comments.some((c: any) => c.id === cB)).toBe(false);
    const asOutsider = (await (await getInbox(outsider.cookie, orgB)).json()).data;
    expect(asOutsider.total).toBe(1);
    expect(asOutsider.comments[0].id).toBe(cB);
    expect((await app.request(`/posts/${pA1}/comments`, { headers: authHeader(outsider.cookie, orgB) })).status).toBe(404);
    // Konteks X-Org-Id asing (bukan anggota) → 403 pola 4a/4i.
    expect((await getInbox(owner.cookie, orgB)).status).toBe(403);
  });

  test('pagination 0-based: page/limit benar, total konstan', async () => {
    const p0 = (await (await getInbox(owner.cookie, orgA, '?page=0&limit=2')).json()).data;
    const p1 = (await (await getInbox(owner.cookie, orgA, '?page=1&limit=2')).json()).data;
    const p2 = (await (await getInbox(owner.cookie, orgA, '?page=2&limit=2')).json()).data;
    expect(p0.comments.map((c: any) => c.id)).toEqual([cA1b, cA2]);
    expect(p1.comments.map((c: any) => c.id)).toEqual([cA1a]);
    expect(p2.comments).toEqual([]);
    expect([p0.total, p1.total, p2.total]).toEqual([3, 3, 3]);
  });

  test('Zod strict 400: page negatif, limit>100, limit=0, param asing', async () => {
    for (const q of ['?page=-1', '?limit=101', '?limit=0', '?page=1.5', '?unread=yes', '?extra=1']) {
      expect((await getInbox(owner.cookie, orgA, q)).status).toBe(400);
    }
  });

  test('tanpa token 401; role tanpa comments:read 403', async () => {
    expect((await app.request('/comments')).status).toBe(401);

    const noPermRole = db.insert(appRoles)
      .values({ organizationId: orgA, key: 'no-comments', name: 'Tanpa Komentar', isSystem: false })
      .returning({ id: appRoles.id })
      .get();
    const postsReadId = db.select({ id: permissions.id }).from(permissions)
      .where(and(eq(permissions.resource, 'posts'), eq(permissions.action, 'read')))
      .get()!.id;
    db.insert(appRolePermissions)
      .values({ roleId: noPermRole.id, permissionId: postsReadId })
      .run();
    const restricted = await register('r-restricted@contoh.id');
    db.insert(userOrganizations)
      .values({ userId: restricted.userId, organizationId: orgA, roleId: noPermRole.id, disabled: false })
      .run();
    expect((await getInbox(restricted.cookie, orgA)).status).toBe(403);
  });

  test('author tanpa profil → authorName null (tanpa nama karangan)', async () => {
    const noProfile = await register('r-noprofile@contoh.id');
    db.insert(userOrganizations)
      .values({ userId: noProfile.userId, organizationId: orgA, roleId: (db.select({ id: appRoles.id }).from(appRoles)
        .where(and(eq(appRoles.key, 'member'), isNull(appRoles.organizationId))).get()!).id, disabled: false })
      .run();
    addComment(orgA, pA2, noProfile.userId, 'Komentar tanpa profil', 7);
    const data = (await (await getInbox(owner.cookie, orgA)).json()).data;
    expect(data.total).toBe(4);
    expect(data.comments[0]).toMatchObject({ content: 'Komentar tanpa profil', authorName: null, isMine: false });
  });
});
