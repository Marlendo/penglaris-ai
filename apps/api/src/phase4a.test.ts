import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { createLocalDb, applyMigrations, seedRbacCatalog, type LocalDbClient } from '@penglaris/db';
import { subscriptions, userOrganizations, users } from '@penglaris/db';
import { createApp } from './app';
import type { AppEnv } from './lib/context';
import { requirePermission } from './middleware/rbac';
import { billingGuard } from './middleware/billing';
import { authGuard } from './middleware/auth-guard';
import { csrfGuard } from './middleware/csrf-guard';
import { requestIdMiddleware } from './middleware/request-id';
import { handleError } from './middleware/error-handler';

const JWT_SECRET = 'pm0001-test-jwt-secret-at-least-32-characters-long';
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

async function register(email: string, password = 'SandiKuat123!') {
  const res = await app.request('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return { res, cookie: cookiesFrom(res), body: (await res.json()) as Record<string, any> };
}

async function login(email: string, password = 'SandiKuat123!') {
  const res = await app.request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return { res, cookie: cookiesFrom(res), body: (await res.json()) as Record<string, any> };
}

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

/** Ambil access JWT dari cookie `auth` untuk uji header-auth/CSRF-exempt. */
function accessFromCookie(cookie: string): string {
  return cookie.split('; ').find((p) => p.startsWith('auth='))!.slice('auth='.length);
}

function csrfFromCookie(cookie: string): string {
  return decodeURIComponent(
    cookie.split('; ').find((p) => p.startsWith('csrf_token='))!.slice('csrf_token='.length),
  );
}

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  app = createApp({ db, jwtSecret: JWT_SECRET });
});

afterAll(() => local.close());

describe('Phase 4a — auth, CSRF, RBAC, billing, org', () => {
  test('register → login → me 200 (cookie dan bearer), password tidak plaintext', async () => {
    const reg = await register('alice@contoh.id');
    expect(reg.res.status).toBe(201);
    expect(reg.body.success).toBe(true);
    expect(reg.cookie).toContain('auth=');
    expect(reg.cookie).toContain('refresh_token=');
    expect(reg.cookie).toContain('csrf_token=');

    const stored = db.select().from(users).where(eq(users.email, 'alice@contoh.id')).get();
    expect(stored?.password).toStartWith('pbkdf2$210000$');
    expect(stored?.password).not.toContain('SandiKuat123!');

    const meCookie = await app.request('/auth/me', { headers: { Cookie: reg.cookie } });
    expect(meCookie.status).toBe(200);
    expect((await meCookie.json()).data.email).toBe('alice@contoh.id');

    const log = await login('alice@contoh.id');
    expect(log.res.status).toBe(200);
    const meBearer = await app.request('/auth/me', {
      headers: bearer(accessFromCookie(log.cookie)),
    });
    expect(meBearer.status).toBe(200);

    const badLogin = await login('alice@contoh.id', 'SandiSalah123!');
    expect(badLogin.res.status).toBe(401);
    expect(badLogin.body.message).toBe('Email atau kata sandi tidak sesuai.');
  });

  test('tanpa token → 401', async () => {
    const me = await app.request('/auth/me');
    expect(me.status).toBe(401);
    expect(await me.json()).toMatchObject({ success: false, code: 'UNAUTHORIZED' });

    const orgs = await app.request('/organizations');
    expect(orgs.status).toBe(401);
  });

  test('refresh rotasi bekerja + reuse token lama ditolak dan mencabut sesi', async () => {
    const log = await login('alice@contoh.id');
    const refreshToken = decodeURIComponent(
      log.cookie.split('; ').find((p) => p.startsWith('refresh_token='))!.slice('refresh_token='.length),
    );

    const first = await app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: log.cookie, 'x-csrf-token': csrfFromCookie(log.cookie) },
      body: JSON.stringify({}),
    });
    expect(first.status).toBe(200);
    const rotatedCookie = cookiesFrom(first);
    const rotatedToken = decodeURIComponent(
      rotatedCookie.split('; ').find((p) => p.startsWith('refresh_token='))!.slice('refresh_token='.length),
    );
    expect(rotatedToken).not.toBe(refreshToken);

    // Reuse token lama (header-auth agar tidak terhalang CSRF) → 401 + cabut sesi.
    const reuse = await app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer unused' },
      body: JSON.stringify({ refreshToken }),
    });
    expect(reuse.status).toBe(401);
    expect((await reuse.json()).code).toBe('UNAUTHORIZED');

    const afterReuse = await app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer unused' },
      body: JSON.stringify({ refreshToken: rotatedToken }),
    });
    expect(afterReuse.status).toBe(401);
  });

  test('mutasi cookie-auth tanpa CSRF header ditolak 403; dengan header lolos; bearer exempt', async () => {
    const { cookie } = await register('csrf@contoh.id');
    const body = JSON.stringify({ name: 'Toko CSRF' });

    const denied = await app.request('/organizations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body,
    });
    expect(denied.status).toBe(403);
    expect((await denied.json()).code).toBe('FORBIDDEN');

    const allowed = await app.request('/organizations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-csrf-token': csrfFromCookie(cookie) },
      body,
    });
    expect(allowed.status).toBe(201);

    const bearerAllowed = await app.request('/organizations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...bearer(accessFromCookie(cookie)) },
      body: JSON.stringify({ name: 'Toko Bearer' }),
    });
    expect(bearerAllowed.status).toBe(201);
  });

  test('requirePermission role tak berhak → 403; owner lolos; superadmin bypass RBAC', async () => {
    const { systemRoleIds } = seedRbacCatalog(db);
    const probe = new Hono<AppEnv>();
    probe.use('*', requestIdMiddleware);
    probe.use('*', csrfGuard);
    probe.get(
      '/probe',
      authGuard({ db, jwtSecret: JWT_SECRET }),
      requirePermission(db, 'organization', 'delete'),
      (c) => c.json({ ok: true }),
    );
    probe.onError(handleError);

    const owner = await register('rbac-owner@contoh.id');
    const orgCreate = await app.request('/organizations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...bearer(accessFromCookie(owner.cookie)) },
      body: JSON.stringify({ name: 'Org RBAC' }),
    });
    expect(orgCreate.status).toBe(201);
    const orgId = (await orgCreate.json()).data.organization.id;

    const ownerProbe = await probe.request('/probe', {
      headers: { ...bearer(accessFromCookie(owner.cookie)), 'X-Org-Id': orgId },
    });
    expect(ownerProbe.status).toBe(200);

    // Undang anggota kedua dengan peran viewer (tidak punya organization:delete).
    const viewer = await register('rbac-viewer@contoh.id');
    const viewerId = viewer.body.data.user.id as string;
    db.insert(userOrganizations)
      .values({ id: crypto.randomUUID(), userId: viewerId, organizationId: orgId, roleId: systemRoleIds.get('viewer') })
      .run();

    const viewerProbe = await probe.request('/probe', {
      headers: { ...bearer(accessFromCookie(viewer.cookie)), 'X-Org-Id': orgId },
    });
    expect(viewerProbe.status).toBe(403);
    expect((await viewerProbe.json()).code).toBe('FORBIDDEN');

    // Super-admin bypass RBAC, tetapi tidak otomatis bypass billing (diuji berikutnya).
    db.update(users).set({ isSuperAdmin: true }).where(eq(users.id, viewerId)).run();
    const superProbe = await probe.request('/probe', {
      headers: { ...bearer(accessFromCookie(viewer.cookie)), 'X-Org-Id': orgId },
    });
    expect(superProbe.status).toBe(200);
  });

  test('billingGuard plan tak aktif → 402; superadmin tetap 402; subscription aktif → 200', async () => {
    const probe = new Hono<AppEnv>();
    probe.use('*', requestIdMiddleware);
    probe.get(
      '/billing-probe',
      authGuard({ db, jwtSecret: JWT_SECRET }),
      billingGuard(db),
      (c) => c.json({ ok: true }),
    );
    probe.onError(handleError);

    const user = await register('billing@contoh.id');
    const orgCreate = await app.request('/organizations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...bearer(accessFromCookie(user.cookie)) },
      body: JSON.stringify({ name: 'Org Billing' }),
    });
    const orgId = (await orgCreate.json()).data.organization.id as string;
    const authHeader = { ...bearer(accessFromCookie(user.cookie)), 'X-Org-Id': orgId };

    const unpaid = await probe.request('/billing-probe', { headers: authHeader });
    expect(unpaid.status).toBe(402);
    expect((await unpaid.json()).code).toBe('PAYMENT_REQUIRED');

    // Super-admin tidak melewati gate billing.
    db.update(users).set({ isSuperAdmin: true }).where(eq(users.id, user.body.data.user.id)).run();
    const unpaidSuper = await probe.request('/billing-probe', { headers: authHeader });
    expect(unpaidSuper.status).toBe(402);

    db.insert(subscriptions)
      .values({ id: crypto.randomUUID(), organizationId: orgId, subscriptionTier: 'PRO', totalChannels: 5 })
      .run();
    const paid = await probe.request('/billing-probe', { headers: authHeader });
    expect(paid.status).toBe(200);

    const realBilling = await app.request(`/organizations/${orgId}/billing`, { headers: authHeader });
    expect(realBilling.status).toBe(200);
  });

  test('IDOR org lain tidak tembus (path dan header X-Org-Id)', async () => {
    const ownerA = await register('idor-a@contoh.id');
    const ownerB = await register('idor-b@contoh.id');
    const createA = await app.request('/organizations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...bearer(accessFromCookie(ownerA.cookie)) },
      body: JSON.stringify({ name: 'Org A' }),
    });
    const createB = await app.request('/organizations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...bearer(accessFromCookie(ownerB.cookie)) },
      body: JSON.stringify({ name: 'Org B' }),
    });
    const orgA = (await createA.json()).data.organization.id as string;
    const orgB = (await createB.json()).data.organization.id as string;

    const pathAttack = await app.request(`/organizations/${orgB}`, {
      headers: bearer(accessFromCookie(ownerA.cookie)),
    });
    expect(pathAttack.status).toBe(403);

    // Header X-Org-Id asing tidak dapat memindahkan konteks ke org lain.
    const headerAttack = await app.request(`/organizations/${orgA}`, {
      headers: { ...bearer(accessFromCookie(ownerA.cookie)), 'X-Org-Id': orgB },
    });
    expect(headerAttack.status).toBe(200);
    expect((await headerAttack.json()).data.organization.id).toBe(orgA);

    const foreignOrgProbe = new Hono<AppEnv>();
    foreignOrgProbe.use('*', requestIdMiddleware);
    foreignOrgProbe.get(
      '/probe',
      authGuard({ db, jwtSecret: JWT_SECRET }),
      requirePermission(db, 'organization', 'read'),
      (c) => c.json({ orgId: c.get('orgId') }),
    );
    foreignOrgProbe.onError(handleError);
    const rejected = await foreignOrgProbe.request('/probe', {
      headers: { ...bearer(accessFromCookie(ownerA.cookie)), 'X-Org-Id': orgB },
    });
    expect(rejected.status).toBe(403);

    const listA = await app.request('/organizations', {
      headers: bearer(accessFromCookie(ownerA.cookie)),
    });
    expect((await listA.json()).data.organizations.map((o: any) => o.id)).toEqual([orgA]);
  });

  test('Zod strict menolak field tak dikenal pada body auth', async () => {
    const res = await app.request('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'strict@contoh.id', password: 'SandiKuat123!', isSuperAdmin: true }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(body)).not.toContain('isSuperAdmin');
    const stored = db.select().from(users).where(eq(users.email, 'strict@contoh.id')).get();
    expect(stored).toBeUndefined();
  });

  test('logout mencabut refresh token', async () => {
    const log = await login('alice@contoh.id');
    const refreshToken = decodeURIComponent(
      log.cookie.split('; ').find((p) => p.startsWith('refresh_token='))!.slice('refresh_token='.length),
    );
    const out = await app.request('/auth/logout', {
      method: 'POST',
      headers: { Cookie: log.cookie, 'x-csrf-token': csrfFromCookie(log.cookie) },
    });
    expect(out.status).toBe(200);

    const refresh = await app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer unused' },
      body: JSON.stringify({ refreshToken }),
    });
    expect(refresh.status).toBe(401);
  });
});
