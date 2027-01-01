import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  applyMigrations,
  authTokens,
  createLocalDb,
  notifications,
  seedRbacCatalog,
  userOrganizations,
  users,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import type { AppEnv } from './lib/context';
import { randomToken, sha256Hex } from './lib/crypto';
import { AuthRecoveryService } from './services/auth-recovery-service';
import { NotificationService } from './services/notification-service';

const JWT_SECRET = 'pm0001-phase4e-test-jwt-secret-at-least-32-chars-long';

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;
let notifyService: NotificationService;
let recoveryService: AuthRecoveryService;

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
    body: JSON.stringify({ email, password: 'SandiLama123!' }),
  });
  return { res, cookie: cookiesFrom(res), userId: (await res.json()).data.user.id as string };
}

async function login(email: string, password: string) {
  return app.request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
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
  notifyService = new NotificationService(db);
  recoveryService = new AuthRecoveryService(db);
});

afterAll(() => local.close());

describe('Phase 4e — notification chokepoint & auth recovery', () => {
  test('forgot selalu 200 generik (terdaftar & tidak), token internal & rate-limit', async () => {
    await register('forgot-exists@contoh.id');
    const emailA = 'forgot-exists@contoh.id';
    const emailMissing = 'forgot-missing-' + randomToken(6) + '@contoh.id';

    const body = JSON.stringify({ email: emailA });
    const known = await app.request('/auth/forgot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    const unknown = await app.request('/auth/forgot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailMissing }),
    });
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    const knownJson = await known.json();
    const unknownJson = await unknown.json();
    expect(knownJson.success).toBe(true);
    expect(knownJson.data.message).toBe(unknownJson.data.message);
    expect(JSON.stringify(knownJson)).not.toContain('token');

    const internal = await recoveryService.forgot(emailA);
    expect(internal.token).toBeTruthy();
    expect(await recoveryService.forgot(emailMissing)).toEqual({ message: internal.message });

    const rateEmail = 'forgot-rate-' + randomToken(6) + '@contoh.id';
    for (let i = 0; i < 3; i++) {
      const res = await app.request('/auth/forgot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: rateEmail }),
      });
      expect(res.status).toBe(200);
    }
    const limited = await app.request('/auth/forgot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: rateEmail }),
    });
    expect(limited.status).toBe(429);
    expect((await limited.json()).code).toBe('RATE_LIMITED');
  });

  test('reset password sekali pakai, sesi dicabut, token palsu/kedaluwarsa ditolak', async () => {
    const email = 'reset-' + randomToken(6) + '@contoh.id';
    const a = await register(email);
    const loginBefore = await login(email, 'SandiLama123!');
    expect(loginBefore.status).toBe(200);
    const oldRefresh = cookiesFrom(loginBefore)
      .split('; ')
      .find((p) => p.startsWith('refresh_token='))!;

    const { token } = await recoveryService.forgot(email);
    expect(token).toBeTruthy();

    const reset = await app.request('/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password: 'SandiBaru123!' }),
    });
    expect(reset.status).toBe(200);

    expect((await login(email, 'SandiLama123!')).status).toBe(401);
    expect((await login(email, 'SandiBaru123!')).status).toBe(200);

    const reuse = await app.request('/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password: 'SandiLain123!' }),
    });
    expect(reuse.status).toBe(400);

    const refresh = await app.request('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: oldRefresh },
      body: '{}',
    });
    expect(refresh.status).toBe(401);

    const fake = await app.request('/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'token-palsu-yang-tidak-pernah-dibuat', password: 'SandiBaru123!' }),
    });
    expect(fake.status).toBe(400);

    const expiredToken = 'token-kedaluwarsa-' + randomToken(8);
    const user = db.select().from(users).where(eq(users.id, a.userId)).get()!;
    db.insert(authTokens)
      .values({
        id: randomToken(16),
        userId: user.id,
        kind: 'reset_password',
        tokenHash: await sha256Hex(expiredToken),
        expiresAt: new Date(Date.now() - 60_000),
      })
      .run();
    const expired = await app.request('/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: expiredToken, password: 'SandiBaru123!' }),
    });
    expect(expired.status).toBe(400);
  });

  test('preferensi 10 kategori menekan notify (chokepoint in-app)', async () => {
    const a = await register('pref@contoh.id');
    const org = await createOrg(a.cookie, 'Org Preferensi');
    const h = authHeader(a.cookie, org);

    const prefs = await (await app.request('/notification-preferences', { headers: h })).json();
    expect(Object.keys(prefs.data.preferences.categories).sort()).toEqual([
      'agent', 'analytics', 'announcements', 'budget', 'channels', 'comments',
      'media', 'post_failed', 'post_published', 'streak',
    ]);

    const updated = await app.request('/notification-preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ categories: { analytics: { inApp: false } } }),
    });
    expect(updated.status).toBe(200);
    expect((await updated.json()).data.preferences.categories.analytics.inApp).toBe(false);

    expect(await notifyService.notify({
      orgId: org, category: 'analytics', title: 'Ditekan', message: 'Tidak boleh muncul',
    })).toBeNull();
    expect(await notifyService.notify({
      orgId: org, category: 'agent', title: 'Default off', message: 'Agent default inApp false',
    })).toBeNull();
    const sent = await notifyService.notify({
      orgId: org, category: 'post_published', title: 'Tampil', message: 'Boleh muncul',
    });
    expect(sent?.recipientCount).toBe(1);

    const list = await (await app.request('/notifications', { headers: h })).json();
    expect(list.data.total).toBe(1);
    expect(list.data.notifications[0].type).toBe('post_published');
    expect(list.data.notifications[0].metadata.recipientIds).toBeUndefined();

    // override menembus gate preferensi.
    const override = await notifyService.notify({
      orgId: org, category: 'analytics', title: 'Paksa', message: 'Override', override: true,
    });
    expect(override?.recipientCount).toBe(1);
  });

  test('list/read/read-all scoped user+org, user lain 404', async () => {
    const a = await register('notif-a@contoh.id');
    const b = await register('notif-b@contoh.id');
    const c = await register('notif-c@contoh.id');
    const org = await createOrg(a.cookie, 'Org Notif');
    db.insert(userOrganizations)
      .values({ id: randomToken(16), userId: b.userId, organizationId: org, roleId: null })
      .run();
    const hA = authHeader(a.cookie, org);
    const hB = authHeader(b.cookie, org);
    const orgC = await createOrg(c.cookie, 'Org Lain');
    const hC = authHeader(c.cookie, orgC);

    const result = await notifyService.notify({
      orgId: org, category: 'channels', title: 'Kanal', message: 'Info untuk anggota',
    });
    const id = result!.notificationId;

    const listA = await (await app.request('/notifications', { headers: hA })).json();
    expect(listA.data.total).toBe(1);
    expect(listA.data.notifications[0].read).toBe(false);

    const mark = await app.request(`/notifications/${id}/read`, { method: 'PATCH', headers: hB });
    expect(mark.status).toBe(200);
    const listB = await (await app.request('/notifications', { headers: hB })).json();
    expect(listB.data.notifications[0].read).toBe(true);
    expect((await (await app.request('/notifications', { headers: hA })).json()).data.notifications[0].read).toBe(false);

    const foreign = await app.request(`/notifications/${id}/read`, { method: 'PATCH', headers: hC });
    expect(foreign.status).toBe(404);
    expect((await (await app.request('/notifications', { headers: hC })).json()).data.total).toBe(0);

    expect((await app.request('/notifications/read-all', { method: 'POST', headers: hA })).status).toBe(200);
    expect((await (await app.request('/notifications', { headers: hA })).json()).data.notifications[0].read).toBe(true);
    expect(db.select().from(notifications).where(eq(notifications.id, id)).get()?.organizationId).toBe(org);
  });

  test('resend-activation + activate mengikuti kolom users.activated', async () => {
    const email = 'activate-' + randomToken(6) + '@contoh.id';
    const a = await register(email);
    db.update(users).set({ activated: false }).where(eq(users.id, a.userId)).run();

    const resend = await app.request('/auth/resend-activation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    expect(resend.status).toBe(200);

    const { token } = await recoveryService.resendActivation(email);
    expect(token).toBeTruthy();

    const activated = await app.request('/auth/activate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: token }),
    });
    expect(activated.status).toBe(200);
    expect((await activated.json()).data.activated).toBe(true);
    expect(db.select().from(users).where(eq(users.id, a.userId)).get()?.activated).toBe(true);

    const reuse = await app.request('/auth/activate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: token }),
    });
    expect(reuse.status).toBe(400);
    expect(await recoveryService.resendActivation(email)).toEqual({
      message: expect.any(String),
    });
  });

  test('tanpa token 401; mutasi cookie tanpa CSRF 403; Zod strict 400', async () => {
    const a = await register('csrf4e@contoh.id');
    const org = await createOrg(a.cookie, 'Org CSRF 4e');

    expect((await app.request('/notifications')).status).toBe(401);
    expect((await app.request('/notification-preferences')).status).toBe(401);

    const noCsrf = await app.request('/notification-preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: a.cookie, 'X-Org-Id': org },
      body: JSON.stringify({ digestFrequency: 'daily' }),
    });
    expect(noCsrf.status).toBe(403);

    const strict = await app.request('/notification-preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeader(a.cookie, org) },
      body: JSON.stringify({ categories: { kategori_asing: { inApp: false } } }),
    });
    expect(strict.status).toBe(400);
  });
});
