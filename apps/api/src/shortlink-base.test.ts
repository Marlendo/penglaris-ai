import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { applyMigrations, createLocalDb, seedRbacCatalog, type LocalDbClient } from '@penglaris/db';
import { createApp } from './app';
import { resolveShortLinkBase } from './routes/shortlinks';

const JWT_SECRET = 'pm0001-shortlink-base-test-jwt-secret-at-least-32-chars';
const ENCRYPTION_KEY = 'cd'.repeat(32);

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
  return { cookie: cookiesFrom(res) };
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

async function createLink(h: Record<string, string>) {
  const res = await app.request('/shortlinks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...h },
    body: JSON.stringify({ originalUrl: 'https://contoh.id/tujuan' }),
  });
  expect(res.status).toBe(201);
  return (await res.json()).data.shortLink.shortUrl as string;
}

beforeAll(() => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY });
});

afterAll(() => local.close());

describe('Bagian A — PUBLIC_BASE_URL untuk shortUrl', () => {
  test('unit: env valid dipakai, trailing slash dibuang; invalid fallback origin', () => {
    expect(resolveShortLinkBase('http://127.0.0.1:3000', 'https://penglaris.contoh/')).toBe('https://penglaris.contoh');
    expect(resolveShortLinkBase('http://127.0.0.1:3000', '  https://penglaris.contoh/app///  ')).toBe('https://penglaris.contoh/app');
    expect(resolveShortLinkBase('http://127.0.0.1:3000', 'javascript:alert(1)')).toBe('http://127.0.0.1:3000');
    expect(resolveShortLinkBase('http://127.0.0.1:3000', 'bukan-url')).toBe('http://127.0.0.1:3000');
    expect(resolveShortLinkBase('http://127.0.0.1:3000', 'https://user:pass@penglaris.contoh')).toBe('http://127.0.0.1:3000');
  });

  test('integrasi: dengan env → prefiks PUBLIC_BASE_URL; tanpa env → origin request; env invalid → fallback', async () => {
    const owner = await register('sl-base@contoh.id');
    const org = await createOrg(owner.cookie, 'Org Base URL');
    const h = authHeader(owner.cookie, org);
    const config = await app.request('/settings/shortlinks/config/bitly', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...h },
      body: JSON.stringify({ credentials: { token: 'rahasia-base' } }),
    });
    expect(config.status).toBe(200);

    const previous = process.env.PUBLIC_BASE_URL;
    try {
      process.env.PUBLIC_BASE_URL = 'https://penglaris.contoh/';
      expect(await createLink(h)).toMatch(/^https:\/\/penglaris\.contoh\/s\/[a-f0-9]{12}$/);

      delete process.env.PUBLIC_BASE_URL;
      expect(await createLink(h)).toMatch(/^http:\/\/127\.0\.0\.1:3000\/s\/[a-f0-9]{12}$|^http:\/\/localhost\/s\/[a-f0-9]{12}$/);

      process.env.PUBLIC_BASE_URL = 'ftp://penglaris.contoh';
      expect(await createLink(h)).toMatch(/^http:\/\/127\.0\.0\.1:3000\/s\/[a-f0-9]{12}$|^http:\/\/localhost\/s\/[a-f0-9]{12}$/);
    } finally {
      if (previous === undefined) delete process.env.PUBLIC_BASE_URL;
      else process.env.PUBLIC_BASE_URL = previous;
    }
  });
});
