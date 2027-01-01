import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  fileFolders,
  files,
  seedRbacCatalog,
  subscriptions,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import type { ResolveImpl } from './lib/safe-fetch';
import { FileService } from './services/file-service';
import { STOCK_ASSET_MAX_BYTES, StockImportService } from './services/stock-import-service';

const JWT_SECRET = 'pm0001-phase4ai-test-jwt-secret-at-least-32-chars-long';
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.216.34', family: 4 }];
const FIXTURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4, 5]);
const MEDIA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pm0001-4ai-'));
const prevStorageDir = process.env.MEDIA_STORAGE_DIR;

const calls: string[] = [];
const fetchImpl = (async (input: any) => {
  const url = String(input);
  calls.push(url);
  if (url.startsWith('https://images.unsplash.com/photo-fixture.png')) {
    return new Response(FIXTURE, { status: 200, headers: { 'Content-Type': 'image/png; charset=utf-8' } });
  }
  if (url === 'https://images.pexels.com/oversize.jpg') {
    return new Response(new Uint8Array(STOCK_ASSET_MAX_BYTES + 1), {
      status: 200, headers: { 'Content-Type': 'image/jpeg' },
    });
  }
  if (url === 'https://cdn.pixabay.com/unsafe.svg') {
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200, headers: { 'Content-Type': 'image/svg+xml' },
    });
  }
  if (url === 'https://media.giphy.com/page.html') {
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200, headers: { 'Content-Type': 'text/html' },
    });
  }
  if (url === 'https://api.iconify.design/mdi/home.svg') {
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200, headers: { 'Content-Type': 'image/svg+xml' },
    });
  }
  return new Response('{}', { status: 404 });
}) as unknown as typeof fetch;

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
function headers(cookie: string, orgId: string) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessFromCookie(cookie)}`,
    'X-Org-Id': orgId,
  };
}
async function post(cookie: string, orgId: string, body: unknown) {
  return app.request('/media/stock/import', {
    method: 'POST', headers: headers(cookie, orgId), body: JSON.stringify(body),
  });
}
function countFiles() {
  return db.select({ id: files.id }).from(files).where(isNull(files.deletedAt)).all().length;
}

let owner: Awaited<ReturnType<typeof register>>;
let other: Awaited<ReturnType<typeof register>>;
let viewer: Awaited<ReturnType<typeof register>>;
let unpaid: Awaited<ReturnType<typeof register>>;
let orgA: string;
let orgB: string;
let orgC: string;
let folderA: string;
let folderB: string;

beforeAll(async () => {
  process.env.MEDIA_STORAGE_DIR = MEDIA_DIR;
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  const service = new StockImportService(new FileService(db), {
    env: { UNSPLASH_ACCESS_KEY: 'k-rahasia' },
    fetchImpl,
    resolveImpl: RESOLVE,
  });
  app = createApp({ db, jwtSecret: JWT_SECRET, stockImportService: service });
  owner = await register('import-owner@contoh.id');
  other = await register('import-other@contoh.id');
  viewer = await register('import-viewer@contoh.id');
  unpaid = await register('import-unpaid@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Import A');
  orgB = await createOrg(other.cookie, 'Org Import B');
  orgC = await createOrg(unpaid.cookie, 'Org Import C');
  db.insert(subscriptions)
    .values({ id: 'sub-import-a', organizationId: orgA, subscriptionTier: 'PRO', totalChannels: 5 })
    .run();
  db.insert(fileFolders)
    .values([
      { id: 'folder-a', organizationId: orgA, name: 'Folder A' },
      { id: 'folder-b', organizationId: orgB, name: 'Folder B' },
    ])
    .run();
  folderA = 'folder-a';
  folderB = 'folder-b';
});

afterAll(() => {
  local.close();
  fs.rmSync(MEDIA_DIR, { recursive: true, force: true });
  if (prevStorageDir === undefined) delete process.env.MEDIA_STORAGE_DIR;
  else process.env.MEDIA_STORAGE_DIR = prevStorageDir;
});

describe('Phase 4ai — stock asset import ke media library (satu aset, allowlist host)', () => {
  test('import sukses: blob tersimpan sama dengan fixture, record files org-scoped, whitelist tanpa path/token', async () => {
    calls.length = 0;
    const res = await post(owner.cookie, orgA, {
      url: 'https://images.unsplash.com/photo-fixture.png?ixid=rahasia-token',
      source: 'unsplash', name: 'Foto Gunung', folderId: folderA,
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    const file = body.data.file;
    expect(body.data.source).toBe('unsplash');
    expect(file).toMatchObject({
      name: 'Foto Gunung', type: 'image/png', fileSize: FIXTURE.byteLength, folderId: folderA,
    });
    expect(file.checksumSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(file).not.toHaveProperty('path');
    expect(file).not.toHaveProperty('organizationId');
    expect(JSON.stringify(body)).not.toContain('rahasia-token');
    expect(JSON.stringify(body)).not.toContain('k-rahasia');

    const row = db.select().from(files)
      .where(and(eq(files.id, file.id), eq(files.organizationId, orgA))).get()!;
    expect(row).toBeTruthy();
    expect(new Uint8Array(fs.readFileSync(path.join(MEDIA_DIR, row.path)))).toEqual(FIXTURE);
    expect(calls).toEqual(['https://images.unsplash.com/photo-fixture.png?ixid=rahasia-token']);

    // Isolasi folder org B & file org B.
    expect((await post(owner.cookie, orgA, {
      url: 'https://images.unsplash.com/photo-fixture.png', source: 'unsplash', folderId: folderB,
    })).status).toBe(404);
    expect((await app.request(`/files/${file.id}`, {
      headers: { Authorization: `Bearer ${accessFromCookie(other.cookie)}`, 'X-Org-Id': orgB },
    })).status).toBe(404);
    expect((await app.request(`/files/${file.id}`, { headers: headers(owner.cookie, orgA) })).status).toBe(200);
  });

  test('host di luar allowlist ditolak tanpa fetch; >maxBytes & content-type tak aman tanpa record', async () => {
    const before = countFiles();
    calls.length = 0;
    const disallowed = [
      { url: 'https://evil.example/photo.png', source: 'unsplash' },
      { url: 'https://images.pexels.com/photo-fixture.png', source: 'unsplash' },
      { url: 'http://images.unsplash.com/photo-fixture.png', source: 'unsplash' },
    ];
    for (const body of disallowed) {
      expect((await post(owner.cookie, orgA, body)).status).toBe(400);
    }
    expect(calls).toHaveLength(0);

    expect((await post(owner.cookie, orgA, {
      url: 'https://images.pexels.com/oversize.jpg', source: 'pexels',
    })).status).toBe(400);
    expect((await post(owner.cookie, orgA, {
      url: 'https://cdn.pixabay.com/unsafe.svg', source: 'pixabay',
    })).status).toBe(400);
    expect((await post(owner.cookie, orgA, {
      url: 'https://media.giphy.com/page.html', source: 'giphy',
    })).status).toBe(400);
    // Iconify host di-allowlist, tetapi SVG ditolak whitelist MIME 4d.
    expect((await post(owner.cookie, orgA, {
      url: 'https://api.iconify.design/mdi/home.svg', source: 'iconify',
    })).status).toBe(400);
    expect(countFiles()).toBe(before);
  });

  test('guard: 401, RBAC media:create 403, billing 402, Zod strict 400, download ping 404', async () => {
    const body = { url: 'https://images.unsplash.com/photo-fixture.png', source: 'unsplash' };
    expect((await app.request('/media/stock/import', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Org-Id': orgA },
      body: JSON.stringify(body),
    })).status).toBe(401);
    expect((await post(viewer.cookie, orgA, body)).status).toBe(403);
    expect((await post(unpaid.cookie, orgC, body)).status).toBe(402);
    expect((await post(owner.cookie, orgA, { ...body, unknown: 1 })).status).toBe(400);
    expect((await post(owner.cookie, orgA, { ...body, source: 'evil' })).status).toBe(400);
    // Attribution ping lama tidak dipasang (bukan import).
    expect((await app.request('/media/stock/download', {
      method: 'POST', headers: headers(owner.cookie, orgA),
      body: JSON.stringify({ downloadLocation: 'https://api.unsplash.com/photos/x/download' }),
    })).status).toBe(404);
  });
});
