import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  files,
  seedRbacCatalog,
  subscriptions,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import type { AppEnv } from './lib/context';
import { randomToken } from './lib/crypto';

const JWT_SECRET = 'pm0001-phase4d-test-jwt-secret-at-least-32-chars-long';
const STORAGE_DIR = '/Users/marlendo/my-work/tmp/pm0001-4d-test-media';

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;
const prevStorageDir = process.env.MEDIA_STORAGE_DIR;
const prevMaxMb = process.env.MAX_FILE_SIZE_MB;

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
  return { res, cookie: cookiesFrom(res) };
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

function provisionSubscription(orgId: string): void {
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

function uploadForm(bytes: Uint8Array, name: string, mime: string, folderId?: string): FormData {
  const form = new FormData();
  form.append('file', new File([bytes as BlobPart], name, { type: mime }));
  if (folderId) form.append('folderId', folderId);
  return form;
}

const PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

beforeAll(() => {
  rmSync(STORAGE_DIR, { recursive: true, force: true });
  process.env.MEDIA_STORAGE_DIR = STORAGE_DIR;
  process.env.MAX_FILE_SIZE_MB = '1';
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
});

afterAll(() => {
  local.close();
  rmSync(STORAGE_DIR, { recursive: true, force: true });
  if (prevStorageDir === undefined) delete process.env.MEDIA_STORAGE_DIR;
  else process.env.MEDIA_STORAGE_DIR = prevStorageDir;
  if (prevMaxMb === undefined) delete process.env.MAX_FILE_SIZE_MB;
  else process.env.MAX_FILE_SIZE_MB = prevMaxMb;
});

describe('Phase 4d — media library (files & folders)', () => {
  test('upload multipart → list/metadata tanpa path server → download isi sama', async () => {
    const a = await register('media-a@contoh.id');
    const org = await createOrg(a.cookie, 'Org Media A');
    provisionSubscription(org);
    const h = authHeader(a.cookie, org);

    const folderRes = await app.request('/files/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'Kampanye' }),
    });
    expect(folderRes.status).toBe(201);
    const folderId = (await folderRes.json()).data.folder.id as string;

    const upload = await app.request('/files', {
      method: 'POST',
      headers: h,
      body: uploadForm(PNG_BYTES, 'gambar.png', 'image/png', folderId),
    });
    expect(upload.status).toBe(201);
    const meta = (await upload.json()).data.file;
    expect(meta.name).toBe('gambar.png');
    expect(meta.type).toBe('image/png');
    expect(meta.fileSize).toBe(PNG_BYTES.byteLength);
    expect(meta.folderId).toBe(folderId);
    expect(meta.mimeType).toBe('image/png');
    expect(meta.checksumSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(meta.path).toBeUndefined();

    const list = await (await app.request('/files?folderId=' + folderId, { headers: h })).json();
    expect(list.data.files.map((f: any) => f.id)).toEqual([meta.id]);
    expect(JSON.stringify(list)).not.toContain(STORAGE_DIR);
    expect(JSON.stringify(list)).not.toContain('"path"');

    const detail = await app.request(`/files/${meta.id}`, { headers: h });
    expect(detail.status).toBe(200);
    const detailJson = await detail.json();
    expect(detailJson.data.file.id).toBe(meta.id);
    expect(detailJson.data.file.path).toBeUndefined();

    const content = await app.request(`/files/${meta.id}/content`, { headers: h });
    expect(content.status).toBe(200);
    expect(content.headers.get('content-type')).toBe('image/png');
    expect(content.headers.get('content-disposition')).toMatch(/^inline;/);
    expect(content.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Array.from(new Uint8Array(await content.arrayBuffer()))).toEqual(Array.from(PNG_BYTES));

    const stored = db.select().from(files).where(eq(files.id, meta.id)).get()!;
    expect(stored.path).toMatch(/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.png$/);
    expect(stored.path).not.toContain('..');

    const folderTree = await (await app.request('/files/folders', { headers: h })).json();
    expect(folderTree.data.folders[0].fileCount).toBe(1);
  });

  test('PATCH rename/move, folder guard force, DELETE soft-delete', async () => {
    const a = await register('media-b@contoh.id');
    const org = await createOrg(a.cookie, 'Org Media B');
    provisionSubscription(org);
    const h = authHeader(a.cookie, org);

    const f1 = (await (
      await app.request('/files/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...h },
        body: JSON.stringify({ name: 'Satu' }),
      })
    ).json()).data.folder.id;
    const f2 = (await (
      await app.request('/files/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...h },
        body: JSON.stringify({ name: 'Dua' }),
      })
    ).json()).data.folder.id;

    const upload = await app.request('/files/upload-simple', {
      method: 'POST',
      headers: h,
      body: uploadForm(PNG_BYTES, 'awal.png', 'image/png', f1),
    });
    const id = (await upload.json()).data.file.id as string;

    const patch = await app.request(`/files/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'ubah.png', folderId: f2, description: 'Deskripsi' }),
    });
    expect(patch.status).toBe(200);
    const patched = (await patch.json()).data.file;
    expect(patched.name).toBe('ubah.png');
    expect(patched.folderId).toBe(f2);
    expect(patched.description).toBe('Deskripsi');

    const nonEmpty = await app.request(`/files/folders/${f2}`, {
      method: 'DELETE',
      headers: h,
    });
    expect(nonEmpty.status).toBe(400);

    const del = await app.request(`/files/${id}`, { method: 'DELETE', headers: h });
    expect(del.status).toBe(200);
    expect((await del.json()).data.success).toBe(true);
    expect(db.select().from(files).where(eq(files.id, id)).get()?.deletedAt).not.toBeNull();
    expect((await app.request(`/files/${id}`, { headers: h })).status).toBe(404);

    const force = await app.request(`/files/folders/${f2}?force=true`, { method: 'DELETE', headers: h });
    expect(force.status).toBe(200);
    const folders = (await (await app.request('/files/folders', { headers: h })).json()).data.folders;
    expect(folders.map((f: any) => f.id)).toEqual([f1]);
  });

  test('IDOR lintas org → 404', async () => {
    const a = await register('idor-media-a@contoh.id');
    const b = await register('idor-media-b@contoh.id');
    const orgA = await createOrg(a.cookie, 'Org IDOR Media A');
    const orgB = await createOrg(b.cookie, 'Org IDOR Media B');
    provisionSubscription(orgA);
    provisionSubscription(orgB);
    const hA = authHeader(a.cookie, orgA);
    const hB = authHeader(b.cookie, orgB);

    const folder = (await (
      await app.request('/files/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hA },
        body: JSON.stringify({ name: 'Pribadi A' }),
      })
    ).json()).data.folder.id;

    const upload = await app.request('/files', {
      method: 'POST',
      headers: hA,
      body: uploadForm(PNG_BYTES, 'pribadi.png', 'image/png', folder),
    });
    expect(upload.status).toBe(201);
    const id = (await upload.json()).data.file.id;

    expect((await (await app.request('/files', { headers: hB })).json()).data.files).toEqual([]);
    expect((await (await app.request('/files/folders', { headers: hB })).json()).data.folders).toEqual([]);

    for (const [method, path] of [
      ['GET', `/files/${id}`],
      ['GET', `/files/${id}/content`],
      ['PATCH', `/files/${id}`],
      ['DELETE', `/files/${id}`],
      ['PATCH', `/files/folders/${folder}`],
      ['DELETE', `/files/folders/${folder}`],
    ] as const) {
      const res = await app.request(path, {
        method,
        headers: { 'Content-Type': 'application/json', ...hB },
        ...(method === 'PATCH' ? { body: JSON.stringify({ name: 'Disusupi' }) } : {}),
      });
      expect(res.status).toBe(404);
    }

    const foreignFolder = await app.request('/files', {
      method: 'POST',
      headers: hB,
      body: uploadForm(PNG_BYTES, 'asing.png', 'image/png', folder),
    });
    expect(foreignFolder.status).toBe(404);
  });

  test('traversal attempt ditolak (input id adalah key DB, path jahat di DB ditolak)', async () => {
    const a = await register('traversal@contoh.id');
    const org = await createOrg(a.cookie, 'Org Traversal');
    provisionSubscription(org);
    const h = authHeader(a.cookie, org);

    const traversal = await app.request('/files/..%2F..%2Fetc%2Fpasswd/content', { headers: h });
    expect(traversal.status).toBe(404);

    db.insert(files)
      .values({
        id: 'evil-file-id',
        name: 'jahat.txt',
        path: '../../../../etc/passwd',
        organizationId: org,
        fileSize: 1,
        type: 'text/plain',
      })
      .run();
    const blocked = await app.request('/files/evil-file-id/content', { headers: h });
    expect(blocked.status).toBe(400);
    expect((await blocked.json()).code).toBe('VALIDATION_ERROR');
  });

  test('tanpa token 401; cookie tanpa CSRF 403; oversize & MIME asing ditolak', async () => {
    const a = await register('guard-media@contoh.id');
    const org = await createOrg(a.cookie, 'Org Guard Media');
    provisionSubscription(org);

    expect((await app.request('/files', { headers: { 'X-Org-Id': org } })).status).toBe(401);
    expect((await app.request('/files/folders', { headers: { 'X-Org-Id': org } })).status).toBe(401);

    const form = uploadForm(PNG_BYTES, 'csrf.png', 'image/png');
    const noCsrf = await app.request('/files', {
      method: 'POST',
      headers: { Cookie: a.cookie, 'X-Org-Id': org },
      body: form,
    });
    expect(noCsrf.status).toBe(403);

    const h = authHeader(a.cookie, org);
    const oversize = await app.request('/files', {
      method: 'POST',
      headers: h,
      body: uploadForm(new Uint8Array(1024 * 1024 + 1), 'besar.png', 'image/png'),
    });
    expect(oversize.status).toBe(400);

    const badMime = await app.request('/files', {
      method: 'POST',
      headers: h,
      body: uploadForm(new TextEncoder().encode('<svg/>'), 'berbahaya.svg', 'image/svg+xml'),
    });
    expect(badMime.status).toBe(400);

    const strict = await app.request('/files/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ name: 'A', field_asing: 1 }),
    });
    expect(strict.status).toBe(400);
  });
});
