import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  seedRbacCatalog,
  auditLogs,
  featuredProviders,
  fileFolders,
  storageProviderConfigs,
  subscriptions,
  userOrganizations,
  appRoles,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { decryptSecret } from './lib/encryption';

const JWT_SECRET = 'pm0001-phase4t-test-jwt-secret-at-least-32-chars';
const ENCRYPTION_KEY = 'a'.repeat(64);
const fp = (type: string, key: string) => createHash('sha256').update(`${type}|${key}`).digest('hex');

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
function pay(orgId: string, tier: 'STARTER' | 'PRO' | 'TEAM'): void {
  db.insert(subscriptions)
    .values({ id: `sub-${orgId}`, organizationId: orgId, subscriptionTier: tier, totalChannels: 10 })
    .run();
}
async function req(method: string, path: string, cookie: string, orgId: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeader(cookie, orgId) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
function audits(orgId: string) {
  return db.select().from(auditLogs).where(eq(auditLogs.organizationId, orgId)).all();
}

let owner: Awaited<ReturnType<typeof register>>;
let other: Awaited<ReturnType<typeof register>>;
let orgTeam: string;
let orgPro: string;
let orgOther: string;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY });
  owner = await register('t-owner@contoh.id');
  other = await register('t-other@contoh.id');
  orgTeam = await createOrg(owner.cookie, 'Org Storage TEAM');
  orgPro = await createOrg(owner.cookie, 'Org Storage PRO');
  orgOther = await createOrg(other.cookie, 'Org Storage Other');
  pay(orgTeam, 'TEAM');
  pay(orgPro, 'PRO');
  pay(orgOther, 'TEAM');
});

afterAll(() => local.close());

describe('Phase 4t — katalog adapter read-only', () => {
  test('14 adapter persis dari doc/enum, metadata tanpa secret, featured dari tabel', async () => {
    db.insert(featuredProviders)
      .values({ id: 'fp-s3', domain: 'storage', providerId: 's3', sortOrder: 3 })
      .run();
    expect((await app.request('/settings/storage/adapters')).status).toBe(401);
    const res = await req('GET', '/settings/storage/adapters', owner.cookie, orgTeam);
    expect(res.status).toBe(200);
    const { adapters } = (await res.json()).data;
    expect(adapters).toHaveLength(14);
    expect(adapters.map((a: any) => a.type)).toEqual([
      'LOCAL', 'S3', 'CLOUDFLARE_R2', 'BACKBLAZE_B2', 'IDRIVE_E2', 'WASABI',
      'DIGITALOCEAN_SPACES', 'HETZNER', 'STORJ', 'SCALEWAY', 'VULTR', 'LINODE',
      'S3_COMPATIBLE', 'MEDIALOCKER',
    ]);
    expect(adapters.find((a: any) => a.type === 'S3')).toMatchObject({
      providerId: 's3', label: 'AWS S3', implementation: 's3-factory', status: 'active',
      featured: true, sortOrder: 3,
    });
    expect(adapters.find((a: any) => a.type === 'LOCAL')).toMatchObject({
      implementation: 'local', featured: false,
    });
    expect(adapters.find((a: any) => a.type === 'CLOUDFLARE_R2').implementation).toBe('bespoke');
    expect(adapters.find((a: any) => a.type === 'MEDIALOCKER').implementation).toBe('bespoke');
    for (const a of adapters) expect(a.status).toBe('active');
  });
});

describe('Phase 4t — StorageProviderConfig CRUD & audit', () => {
  test('create → GET metadata-only (DB ciphertext v2:) → update → set-default-folder → delete + audit', async () => {
    // List awal memberi entri virtual LOCAL pada org tanpa baris LOCAL.
    const initial = (await (await req('GET', '/settings/storage', owner.cookie, orgTeam)).json()).data.configs;
    expect(initial).toEqual([expect.objectContaining({ id: '__virtual_local__', type: 'LOCAL', name: 'Local Storage' })]);
    expect(initial[0]).not.toHaveProperty('organizationId');

    const created = await req('POST', '/settings/storage', owner.cookie, orgTeam, {
      type: 'S3',
      name: 'Bucket Utama',
      region: 'us-east-1',
      bucket: 'pm-bucket',
      credentials: { accessKeyId: 'AKIA-UTAMA', secretAccessKey: 'rahasia-super' },
      quotaBytes: 1_000_000,
    });
    expect(created.status).toBe(201);
    const cfg = (await created.json()).data.config;
    expect(cfg.name).toBe('Bucket Utama');
    expect(cfg.version).toBe('v1');
    expect(cfg.mounted).toBe(false);
    expect(cfg.accountFingerprint).toBe(fp('S3', 'AKIA-UTAMA'));
    expect(cfg).not.toHaveProperty('credentials');
    expect(cfg).not.toHaveProperty('organizationId');
    expect(JSON.stringify(cfg)).not.toContain('rahasia-super');

    const row = db.select().from(storageProviderConfigs).where(eq(storageProviderConfigs.id, cfg.id)).get()!;
    expect(row.credentials).toMatch(/^v2:/);
    expect(JSON.parse(await decryptSecret(row.credentials!, ENCRYPTION_KEY))).toEqual({
      accessKeyId: 'AKIA-UTAMA', secretAccessKey: 'rahasia-super',
    });

    // GET list & get satu: metadata-only.
    const list = (await (await req('GET', '/settings/storage', owner.cookie, orgTeam)).json()).data.configs;
    expect(list.map((c: any) => c.id)).toEqual(['__virtual_local__', cfg.id]);
    expect(JSON.stringify(list)).not.toContain('rahasia-super');
    expect((await (await req('GET', `/settings/storage/${cfg.id}`, owner.cookie, orgTeam)).json()).data.config.id).toBe(cfg.id);

    // Update metadata + rotasi kredensial → ciphertext & fingerprint baru.
    const updated = await req('PATCH', `/settings/storage/${cfg.id}`, owner.cookie, orgTeam, {
      name: 'Bucket Utama v2',
      credentials: { accessKeyId: 'AKIA-BARU', secretAccessKey: 'rahasia-baru' },
    });
    expect(updated.status).toBe(200);
    const updBody = (await updated.json()).data.config;
    expect(updBody).toMatchObject({ name: 'Bucket Utama v2', accountFingerprint: fp('S3', 'AKIA-BARU') });
    expect(updBody).not.toHaveProperty('credentials');
    const row2 = db.select().from(storageProviderConfigs).where(eq(storageProviderConfigs.id, cfg.id)).get()!;
    expect(row2.credentials).toMatch(/^v2:/);
    expect(row2.credentials).not.toBe(row.credentials);
    expect(JSON.parse(await decryptSecret(row2.credentials!, ENCRYPTION_KEY)).accessKeyId).toBe('AKIA-BARU');

    // set-default-folder: folder org valid, lintas org 400.
    db.insert(fileFolders)
      .values({ id: 'folder-team', organizationId: orgTeam, name: 'Aset' })
      .run();
    db.insert(fileFolders)
      .values({ id: 'folder-other', organizationId: orgOther, name: 'Rahasia' })
      .run();
    expect((await req('POST', `/settings/storage/${cfg.id}/set-default-folder`, owner.cookie, orgTeam, { folderId: 'folder-other' })).status).toBe(400);
    const folderSet = await req('POST', `/settings/storage/${cfg.id}/set-default-folder`, owner.cookie, orgTeam, { folderId: 'folder-team' });
    expect(folderSet.status).toBe(200);
    expect((await folderSet.json()).data.config.defaultFolderId).toBe('folder-team');
    expect((await req('POST', `/settings/storage/${cfg.id}/set-default-folder`, owner.cookie, orgTeam, {})).status).toBe(200);

    // Audit writer persis `storage.service.ts:73-90`.
    const logs = audits(orgTeam).map((l) => ({ action: l.action, entity: l.entity, entityId: l.entityId, details: l.details }));
    expect(logs).toEqual([
      { action: 'storage.create', entity: 'storage_provider', entityId: cfg.id, details: '{"type":"S3"}' },
      { action: 'storage.update', entity: 'storage_provider', entityId: cfg.id, details: '{"type":"S3"}' },
      { action: 'storage.set-default-folder', entity: 'storage_provider', entityId: cfg.id, details: '{"type":"S3"}' },
      { action: 'storage.set-default-folder', entity: 'storage_provider', entityId: cfg.id, details: '{"type":"S3"}' },
    ]);
    expect(JSON.stringify(logs)).not.toContain('rahasia');

    // Delete → audit storage.delete.
    expect((await req('DELETE', `/settings/storage/${cfg.id}`, owner.cookie, orgTeam)).status).toBe(200);
    expect((await req('GET', `/settings/storage/${cfg.id}`, owner.cookie, orgTeam)).status).toBe(404);
    expect(audits(orgTeam).at(-1)?.action).toBe('storage.delete');
  });

  test('fingerprint duplikat 409; BACKBLAZE_B2 memakai keyId; delete LOCAL/mounted ditolak 400', async () => {
    const c1 = (await (await req('POST', '/settings/storage', owner.cookie, orgTeam, {
      type: 'S3', name: 'S3 Satu', credentials: { accessKeyId: 'AKIA-DUPE', secretAccessKey: 's1' },
    })).json()).data.config;
    expect((await req('POST', '/settings/storage', owner.cookie, orgTeam, {
      type: 'S3', name: 'S3 Dua', credentials: { accessKeyId: 'AKIA-DUPE', secretAccessKey: 's2' },
    })).status).toBe(409);

    const b2 = (await (await req('POST', '/settings/storage', owner.cookie, orgTeam, {
      type: 'BACKBLAZE_B2', name: 'B2', credentials: { keyId: 'B2-KEY', applicationKeyId: 'ignored' },
    })).json()).data.config;
    expect(b2.accountFingerprint).toBe(fp('BACKBLAZE_B2', 'B2-KEY'));
    // Rotasi S3 ke kredensial config S3 lain → 409 (fingerprint memakai type + accessKeyId).
    expect((await req('POST', '/settings/storage', owner.cookie, orgTeam, {
      type: 'S3', name: 'S3 Dua Valid', credentials: { accessKeyId: 'AKIA-LAIN' },
    })).status).toBe(201);
    expect((await req('PATCH', `/settings/storage/${c1.id}`, owner.cookie, orgTeam, {
      credentials: { accessKeyId: 'AKIA-LAIN' },
    })).status).toBe(409);

    // Row LOCAL tidak bisa dihapus; row mounted tidak bisa dihapus.
    db.insert(storageProviderConfigs)
      .values({ organizationId: orgTeam, type: 'LOCAL', name: 'Local Row' })
      .run();
    const localRow = db.select().from(storageProviderConfigs)
      .where(and(eq(storageProviderConfigs.organizationId, orgTeam), eq(storageProviderConfigs.type, 'LOCAL')))
      .get()!;
    expect((await req('DELETE', `/settings/storage/${localRow.id}`, owner.cookie, orgTeam)).status).toBe(400);
    db.update(storageProviderConfigs).set({ mounted: true }).where(eq(storageProviderConfigs.id, c1.id)).run();
    expect((await req('DELETE', `/settings/storage/${c1.id}`, owner.cookie, orgTeam)).status).toBe(400);
  });

  test('isolasi org 404 pada semua aksi; billing BYO_STORAGE 402; RBAC/CSRF/401/Zod', async () => {
    const cfg = (await (await req('POST', '/settings/storage', other.cookie, orgOther, {
      type: 'S3', name: 'Org B', credentials: { accessKeyId: 'AKIA-B', secretAccessKey: 'sb' },
    })).json()).data.config;
    for (const [method, path, body] of [
      ['GET', `/settings/storage/${cfg.id}`, undefined],
      ['PUT', `/settings/storage/${cfg.id}`, { name: 'Hack' }],
      ['PATCH', `/settings/storage/${cfg.id}`, { name: 'Hack' }],
      ['DELETE', `/settings/storage/${cfg.id}`, undefined],
      ['POST', `/settings/storage/${cfg.id}/set-default-folder`, { folderId: null }],
    ] as const) {
      expect((await req(method, path, owner.cookie, orgTeam, body)).status).toBe(404);
    }
    expect(audits(orgTeam).length).toBeGreaterThan(0);
    expect(audits(orgTeam).some((l) => l.entityId === cfg.id)).toBe(false);

    // Billing: PRO tidak boleh create non-LOCAL, tetapi LOCAL tetap gratis.
    expect((await req('POST', '/settings/storage', owner.cookie, orgPro, {
      type: 'S3', name: 'Dilarang', credentials: { accessKeyId: 'AKIA-PRO' },
    })).status).toBe(402);
    const localPro = await req('POST', '/settings/storage', owner.cookie, orgPro, { type: 'LOCAL', name: 'Local PRO' });
    expect(localPro.status).toBe(201);
    // Update mounted non-LOCAL pada PRO → 402; unmounted → 200.
    const s3Pro = (await (await req('POST', '/settings/storage', owner.cookie, orgTeam, {
      type: 'S3', name: 'S3 Mounted',
    })).json()).data.config;
    db.update(storageProviderConfigs)
      .set({ mounted: true })
      .where(eq(storageProviderConfigs.id, s3Pro.id))
      .run();
    // Pindahkan baris ke orgPro agar gate teruji pada konteks PRO.
    db.update(storageProviderConfigs)
      .set({ organizationId: orgPro })
      .where(eq(storageProviderConfigs.id, s3Pro.id))
      .run();
    expect((await req('PATCH', `/settings/storage/${s3Pro.id}`, owner.cookie, orgPro, { name: 'Dilarang' })).status).toBe(402);
    db.update(storageProviderConfigs)
      .set({ mounted: false })
      .where(eq(storageProviderConfigs.id, s3Pro.id))
      .run();
    expect((await req('PATCH', `/settings/storage/${s3Pro.id}`, owner.cookie, orgPro, { name: 'Diizinkan' })).status).toBe(200);

    // RBAC: viewer tidak punya storage-config:manage → 403; tanpa token → 401.
    const viewer = await register('t-viewer@contoh.id');
    const viewerRole = db.select({ id: appRoles.id }).from(appRoles)
      .where(and(eq(appRoles.key, 'viewer'), isNull(appRoles.organizationId)))
      .get()!.id;
    db.insert(userOrganizations)
      .values({ userId: viewer.userId, organizationId: orgTeam, roleId: viewerRole, disabled: false })
      .run();
    expect((await req('GET', '/settings/storage', viewer.cookie, orgTeam)).status).toBe(403);
    expect((await app.request('/settings/storage')).status).toBe(401);
    expect((await app.request('/settings/storage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': orgTeam },
      body: JSON.stringify({ type: 'LOCAL', name: 'CSRF' }),
    })).status).toBe(403);

    // Zod strict & validasi nilai.
    for (const body of [
      { type: 'UNKNOWN', name: 'X' },
      { type: 'LOCAL' },
      { type: 'LOCAL', name: 'X', extra: 1 },
      { type: 'S3', name: 'X', quotaBytes: -1 },
      { type: 'S3', name: 'X', version: 'deprecated' },
      { type: 'S3', name: 'X', credentials: { accessKeyId: 123 } },
    ]) {
      expect((await req('POST', '/settings/storage', owner.cookie, orgTeam, body)).status).toBe(400);
    }

    // Tidak ada test-connection / mount / migrate / storage aktif di phase ini.
    for (const path of [
      `/settings/storage/${cfg.id}/test`, `/settings/storage/${cfg.id}/mount`,
      `/settings/storage/${cfg.id}/unmount`, '/settings/storage/usage',
    ]) {
      expect((await req('POST', path, owner.cookie, orgTeam)).status).toBe(404);
    }
  });
});
