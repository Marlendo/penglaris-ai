import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  appRoles,
  applyMigrations,
  createLocalDb,
  seedRbacCatalog,
  subscriptions,
  userOrganizations,
  userProfiles,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { randomToken } from './lib/crypto';

const JWT_SECRET = 'pm0001-phase4h-test-jwt-secret-at-least-32-chars-long';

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
  return { res, cookie: cookiesFrom(res), userId: (await res.json()).data.user.id as string };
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

function roleId(key: string): string {
  return db.select({ id: appRoles.id }).from(appRoles).where(eq(appRoles.key, key)).get()!.id;
}

function addMember(orgId: string, userId: string, key: string, disabled = false): void {
  db.insert(userOrganizations)
    .values({ id: randomToken(16), userId, organizationId: orgId, roleId: roleId(key), disabled })
    .run();
}

function provision(orgId: string): void {
  db.insert(subscriptions)
    .values({ id: randomToken(16), organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 5 })
    .run();
}

function authHeader(cookie: string, orgId?: string): Record<string, string> {
  return {
    Authorization: `Bearer ${accessFromCookie(cookie)}`,
    ...(orgId ? { 'X-Org-Id': orgId } : {}),
  };
}

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
});

afterAll(() => local.close());

describe('Phase 4h — settings: members, roles, profile, subscription', () => {
  test('owner tambah anggota, ubah role, nonaktifkan/aktifkan; label role manusiawi', async () => {
    const owner = await register('set-owner@contoh.id');
    const member = await register('set-member@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Settings');
    provision(org);
    const h = authHeader(owner.cookie, org);

    const invited = await app.request(`/organizations/${org}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ email: 'set-member@contoh.id' }),
    });
    expect(invited.status).toBe(201);
    const added = (await invited.json()).data.member;
    expect(added.userId).toBe(member.userId);
    expect(added.role).toBe('Member');
    expect(added.disabled).toBe(false);

    const list = await (await app.request(`/organizations/${org}/members`, { headers: h })).json();
    expect(list.data.members).toHaveLength(2);

    const promoted = await app.request(`/organizations/${org}/members/${member.userId}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ roleId: roleId('editor') }),
    });
    expect(promoted.status).toBe(200);
    expect((await promoted.json()).data.member.role).toBe('Editor');

    const disabled = await app.request(`/organizations/${org}/members/${member.userId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ disabled: true }),
    });
    expect(disabled.status).toBe(200);
    expect((await disabled.json()).data.member.disabled).toBe(true);

    const enabled = await app.request(`/organizations/${org}/members/${member.userId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ disabled: false }),
    });
    expect((await enabled.json()).data.member.disabled).toBe(false);
  });

  test('RBAC: anggota role rendah mengubah role → 403; IDOR org lain → 404', async () => {
    const owner = await register('set-rbac-owner@contoh.id');
    const editor = await register('set-rbac-editor@contoh.id');
    const outsider = await register('set-rbac-out@contoh.id');
    const org = await createOrg(owner.cookie, 'Org RBAC Settings');
    const otherOrg = await createOrg(outsider.cookie, 'Org Lain');
    provision(org);
    provision(otherOrg);
    addMember(org, editor.userId, 'editor');

    const low = await app.request(`/organizations/${org}/members/${owner.userId}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeader(editor.cookie, org) },
      body: JSON.stringify({ roleId: roleId('viewer') }),
    });
    expect(low.status).toBe(403);

    const inviteByLow = await app.request(`/organizations/${org}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(editor.cookie, org) },
      body: JSON.stringify({ email: 'set-rbac-out@contoh.id' }),
    });
    expect(inviteByLow.status).toBe(403);

    for (const [method, path] of [
      ['GET', `/organizations/${org}/members`],
      ['POST', `/organizations/${org}/members`],
      ['GET', `/organizations/${org}/subscription`],
    ] as const) {
      const res = await app.request(path, {
        method,
        headers: { 'Content-Type': 'application/json', ...authHeader(outsider.cookie, otherOrg) },
        ...(method === 'POST' ? { body: JSON.stringify({ email: 'x@contoh.id' }) } : {}),
      });
      expect(res.status).toBe(404);
    }
  });

  test('last-owner guard: owner terakhir tidak bisa dinonaktifkan atau diturunkan (409)', async () => {
    const owner = await register('set-last-owner@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Last Owner');
    provision(org);
    const h = authHeader(owner.cookie, org);

    const disable = await app.request(`/organizations/${org}/members/${owner.userId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ disabled: true }),
    });
    expect(disable.status).toBe(409);

    const demote = await app.request(`/organizations/${org}/members/${owner.userId}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ roleId: roleId('admin') }),
    });
    expect(demote.status).toBe(409);

    // Setelah ada owner kedua, demosi owner pertama diizinkan.
    const owner2 = await register('set-second-owner@contoh.id');
    expect((await app.request(`/organizations/${org}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ email: 'set-second-owner@contoh.id', roleId: roleId('admin') }),
    })).status).toBe(201);
    expect((await app.request(`/organizations/${org}/members/${owner2.userId}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ roleId: roleId('owner') }),
    })).status).toBe(200);
    expect((await app.request(`/organizations/${org}/members/${owner.userId}/role`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ roleId: roleId('admin') }),
    })).status).toBe(200);
  });

  test('roles & permissions read-only termasuk template sistem + katalog 90', async () => {
    const owner = await register('set-roles@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Roles');
    provision(org);
    const h = authHeader(owner.cookie, org);

    const roles = await (await app.request('/roles', { headers: h })).json();
    expect(roles.data.roles.map((r: any) => r.key).sort()).toEqual(['admin', 'editor', 'member', 'owner', 'viewer']);
    expect(roles.data.roles.every((r: any) => r.isSystem === true)).toBe(true);

    const catalog = await (await app.request('/roles/permissions', { headers: h })).json();
    expect(catalog.data.permissions).toHaveLength(90);

    const detail = await (await app.request(`/roles/${roleId('viewer')}/permissions`, { headers: h })).json();
    expect(detail.data.role.key).toBe('viewer');
    expect(detail.data.role.permissions).toContain('settings:read');

    const me = await (await app.request('/roles/me', { headers: authHeader(owner.cookie) })).json();
    expect(me.data.role).toBe('owner');
    expect(me.data.permissions).toContain('members:manage');
  });

  test('profile GET/PATCH hanya milik sendiri; Zod strict 400', async () => {
    const a = await register('set-profile-a@contoh.id');
    const b = await register('set-profile-b@contoh.id');

    const updated = await app.request('/auth/me/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeader(a.cookie) },
      body: JSON.stringify({
        name: 'Andi',
        lastName: 'Wijaya',
        bio: 'Pengguna Penglaris AI',
        timezone: 'Asia/Jakarta',
        preferredLanguage: 'id',
      }),
    });
    expect(updated.status).toBe(200);
    expect((await updated.json()).data.profile.name).toBe('Andi');
    expect(db.select().from(userProfiles).where(eq(userProfiles.userId, a.userId)).get()?.bio).toBe('Pengguna Penglaris AI');
    expect(db.select().from(userProfiles).where(eq(userProfiles.userId, b.userId)).get()).toBeUndefined();

    const own = await (await app.request('/auth/me/profile', { headers: authHeader(b.cookie) })).json();
    expect(own.data.profile.userId).toBe(b.userId);
    expect(own.data.profile.name).toBeNull();

    const strict = await app.request('/auth/me/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeader(a.cookie) },
      body: JSON.stringify({ name: 'Andi', isSuperAdmin: true }),
    });
    expect(strict.status).toBe(400);
  });

  test('subscription status konsisten dengan billingGuard; CSRF & 401', async () => {
    const owner = await register('set-billing@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Subscription');
    const h = authHeader(owner.cookie, org);

    const unpaid = await (await app.request(`/organizations/${org}/subscription`, { headers: h })).json();
    expect(unpaid.data.subscription.gateAllowsAccess).toBe(false);
    expect(unpaid.data.subscription.status).toBe('none');
    expect((await app.request(`/organizations/${org}/members`, { headers: h })).status).toBe(402);

    provision(org);
    const paid = await (await app.request(`/organizations/${org}/subscription`, { headers: h })).json();
    expect(paid.data.subscription.gateAllowsAccess).toBe(true);
    expect(paid.data.subscription.status).toBe('active');
    expect(paid.data.subscription.subscription.tier).toBe('PRO');
    expect((await app.request(`/organizations/${org}/members`, { headers: h })).status).toBe(200);

    expect((await app.request(`/organizations/${org}/members`)).status).toBe(401);
    const noCsrf = await app.request('/auth/me/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie },
      body: JSON.stringify({ name: 'Tanpa CSRF' }),
    });
    expect(noCsrf.status).toBe(403);
  });
});
