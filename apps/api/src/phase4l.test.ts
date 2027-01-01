import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import {
  announcements,
  apiKeys,
  applyMigrations,
  auditLogs,
  createLocalDb,
  seedRbacCatalog,
  userOrganizations,
  users,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { sha256Hex } from './lib/crypto';
import { ApiKeyService } from './services/api-key-service';

const JWT_SECRET = 'pm0001-phase4l-test-jwt-secret-at-least-32-chars-long';

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;
let apiKeyService: ApiKeyService;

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

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
  apiKeyService = new ApiKeyService(db);
});

afterAll(() => local.close());

describe('Phase 4l — API keys, announcements & audit read', () => {
  test('buat key → plaintext sekali, DB hanya hash SHA-256 + prefix; verify/revoke/rotate', async () => {
    const owner = await register('key-owner@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Key');
    const h = authHeader(owner.cookie, org);

    const created = await app.request('/user/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'CI Integration' }),
    });
    expect(created.status).toBe(201);
    const body = (await created.json()).data.apiKey;
    expect(body.plaintext).toMatch(/^pm_live_[A-Za-z0-9_-]{43}$/);
    expect(body.prefix).toBe(body.plaintext.slice(0, 12));

    const rows = db.select().from(apiKeys).where(eq(apiKeys.organizationId, org)).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].hashedKey).not.toBe(body.plaintext);
    expect(rows[0].hashedKey).toBe(await sha256Hex(body.plaintext));
    expect(rows[0].prefix).toBe(body.prefix);
    expect(rows[0].userId).toBe(owner.userId);

    const list = await app.request('/user/api-keys', { headers: h });
    expect(list.status).toBe(200);
    const listed = (await list.json()).data.apiKeys;
    expect(listed).toHaveLength(1);
    expect(listed[0].prefix).toBe(body.prefix);
    expect(listed[0].status).toBe('active');
    expect(JSON.stringify(listed)).not.toContain(body.plaintext);
    expect(JSON.stringify(listed)).not.toContain(rows[0].hashedKey);
    expect(listed[0].hashedKey).toBeUndefined();

    // Verifikasi internal (bukan middleware publik).
    const verified = await apiKeyService.verifyApiKey(body.plaintext);
    expect(verified?.organizationId).toBe(org);
    expect(verified?.userId).toBe(owner.userId);
    expect(verified?.prefix).toBe(body.prefix);
    expect(await apiKeyService.verifyApiKey('pm_live_salah')).toBeNull();
    const used = await (await app.request('/user/api-keys', { headers: h })).json();
    expect(used.data.apiKeys[0].lastUsedAt).toBeTruthy();

    // Revoke → verify gagal, status revoked.
    const revoked = await app.request(`/user/api-keys/${listed[0].id}`, { method: 'DELETE', headers: h });
    expect(revoked.status).toBe(200);
    expect((await revoked.json()).data.apiKey.status).toBe('revoked');
    expect(await apiKeyService.verifyApiKey(body.plaintext)).toBeNull();

    // Rotate → key lama tetap gagal, key baru unik & berhasil diverifikasi.
    const rotated = await app.request(`/user/api-keys/${listed[0].id}/rotate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'CI Integration v2' }),
    });
    expect(rotated.status).toBe(200);
    const fresh = (await rotated.json()).data.apiKey;
    expect(fresh.plaintext).not.toBe(body.plaintext);
    expect(await apiKeyService.verifyApiKey(body.plaintext)).toBeNull();
    expect((await apiKeyService.verifyApiKey(fresh.plaintext))?.name).toBe('CI Integration v2');
    expect((await (await app.request('/user/api-keys', { headers: h })).json()).data.apiKeys).toHaveLength(2);

    const past = await app.request('/user/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'Kedaluwarsa', expiresAt: '2020-01-01T00:00:00Z' }),
    });
    expect(past.status).toBe(400);
  });

  test('key kedaluwarsa ditolak verify; IDOR org lain/user lain → 404 pada revoke/rotate/list', async () => {
    const a = await register('key-idor-a@contoh.id');
    const b = await register('key-idor-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org A Key');
    const orgB = await createOrg(b.cookie, 'Org B Key');
    const hA = authHeader(a.cookie, orgA);
    const hB = authHeader(b.cookie, orgB);

    const future = new Date(Date.now() + 3600_000).toISOString();
    const created = await (await app.request('/user/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hA },
      body: JSON.stringify({ name: ' dengan expiry', expiresAt: future }),
    })).json();
    const raw = created.data.apiKey.plaintext;
    const keyId = (await (await app.request('/user/api-keys', { headers: hA })).json()).data.apiKeys[0].id;
    expect(await apiKeyService.verifyApiKey(raw)).not.toBeNull();

    expect(await (await app.request('/user/api-keys', { headers: hB })).json()).toEqual({
      success: true, data: { apiKeys: [] }, requestId: expect.any(String),
    });
    expect((await app.request(`/user/api-keys/${keyId}`, { method: 'DELETE', headers: hB })).status).toBe(404);
    expect((await app.request(`/user/api-keys/${keyId}/rotate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...hB }, body: JSON.stringify({}),
    })).status).toBe(404);

    // Anggota lain pada org yang sama tidak melihat/mencabut key milik user A (legacy user+org scope).
    db.insert(userOrganizations)
      .values({ id: 'uo-key-b-in-a', userId: b.userId, organizationId: orgA, roleId: null })
      .run();
    const hBInA = authHeader(b.cookie, orgA);
    expect((await (await app.request('/user/api-keys', { headers: hBInA })).json()).data.apiKeys).toEqual([]);
    expect((await app.request(`/user/api-keys/${keyId}`, { method: 'DELETE', headers: hBInA })).status).toBe(404);

    // Kedaluwarsa (simulasi waktu lampau) → verify null & status expired.
    db.update(apiKeys)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.organizationId, orgA)))
      .run();
    expect(await apiKeyService.verifyApiKey(raw)).toBeNull();
    expect((await (await app.request('/user/api-keys', { headers: hA })).json()).data.apiKeys[0].status).toBe('expired');
  });

  test('announcements: read global (tanpa kolom audience/aktif), create/delete hanya superadmin', async () => {
    const owner = await register('ann-owner@contoh.id');
    const admin = await register('ann-admin@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Ann');
    db.update(users).set({ isSuperAdmin: true }).where(eq(users.id, admin.userId)).run();
    const hOwner = authHeader(owner.cookie, org);
    const hAdmin = authHeader(admin.cookie, org);

    db.insert(announcements)
      .values([
        { id: 'ann-1', title: 'Pemeliharaan', description: 'Jadwal maintenance', color: 'WARNING', createdAt: new Date('2027-01-01T00:00:00Z') },
        { id: 'ann-2', title: 'Fitur baru', description: 'Rilis kalender', color: 'INFO', createdAt: new Date('2027-01-02T00:00:00Z') },
      ])
      .run();

    const listed = await app.request('/announcements', { headers: hOwner });
    expect(listed.status).toBe(200);
    const items = (await listed.json()).data.announcements;
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe('Fitur baru');
    expect(items[0].color).toBe('INFO');
    expect(Object.keys(items[0]).sort()).toEqual(['color', 'createdAt', 'description', 'id', 'title']);

    const forbidden = await app.request('/announcements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hOwner },
      body: JSON.stringify({ title: 'Ilegal', description: 'x' }),
    });
    expect(forbidden.status).toBe(403);

    const created = await app.request('/announcements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...hAdmin },
      body: JSON.stringify({ title: 'Pengumuman Platform', description: 'Aktif untuk semua', color: 'ERROR' }),
    });
    expect(created.status).toBe(201);
    const createdId = (await created.json()).data.announcement.id;
    expect((await (await app.request('/announcements', { headers: hOwner })).json()).data.announcements).toHaveLength(3);
    expect((await app.request(`/announcements/${createdId}`, { method: 'DELETE', headers: hOwner })).status).toBe(403);
    expect((await app.request(`/announcements/${createdId}`, { method: 'DELETE', headers: hAdmin })).status).toBe(200);
    expect((await app.request(`/announcements/${createdId}`, { method: 'DELETE', headers: hAdmin })).status).toBe(404);
  });

  test('audit log: list org scoped via storage-config:manage, tanpa details/orgId', async () => {
    const a = await register('audit-a@contoh.id');
    const b = await register('audit-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org Audit A');
    const orgB = await createOrg(b.cookie, 'Org Audit B');
    const hA = authHeader(a.cookie, orgA);
    const hB = authHeader(b.cookie, orgB);

    db.insert(auditLogs)
      .values([
        { id: 'audit-a1', organizationId: orgA, userId: a.userId, action: 'storage.create', entity: 'file', entityName: 'a.pdf', details: 'rahasia' },
        { id: 'audit-a2', organizationId: orgA, action: 'storage.delete', entity: 'file', entityId: 'f2' },
        { id: 'audit-b1', organizationId: orgB, action: 'storage.create', entity: 'file', entityName: 'b.pdf' },
      ])
      .run();

    const res = await app.request('/settings/storage/audit-log?limit=1&offset=0', { headers: hA });
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data.total).toBe(2);
    expect(data.logs).toHaveLength(1);
    expect(data.logs[0].id).toBe('audit-a2');
    expect(data.logs[0].details).toBeUndefined();
    expect(JSON.stringify(data)).not.toContain('rahasia');
    expect(JSON.stringify(data)).not.toContain(orgB);

    const page2 = await (await app.request('/settings/storage/audit-log?limit=1&offset=1', { headers: hA })).json();
    expect(page2.data.logs[0].id).toBe('audit-a1');
    expect((await app.request('/settings/storage/audit-log?limit=101', { headers: hA })).status).toBe(400);
    expect((await app.request('/settings/storage/audit-log', { headers: hB })).status).toBe(200);
  });

  test('401 tanpa token; cookie tanpa CSRF 403; Zod strict 400', async () => {
    const owner = await register('misc-guard@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Guard Misc');
    db.update(users).set({ isSuperAdmin: true }).where(eq(users.id, owner.userId)).run();

    expect((await app.request('/user/api-keys')).status).toBe(401);
    expect((await app.request('/announcements')).status).toBe(401);
    expect((await app.request('/settings/storage/audit-log')).status).toBe(401);

    const noCsrf = await app.request('/user/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': org },
      body: JSON.stringify({ name: 'Tanpa CSRF' }),
    });
    expect(noCsrf.status).toBe(403);

    const strict = await app.request('/user/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(owner.cookie, org) },
      body: JSON.stringify({ name: 'A', scopes: ['read'] }),
    });
    expect(strict.status).toBe(400);
    expect((await app.request('/announcements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(owner.cookie, org) },
      body: JSON.stringify({ title: 'A', description: 'B', organizationId: org }),
    })).status).toBe(400);
  });
});
