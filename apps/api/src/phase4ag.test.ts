import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { applyMigrations, createLocalDb, seedRbacCatalog, type LocalDbClient } from '@penglaris/db';
import { createApp } from './app';

const JWT_SECRET = 'pm0001-phase4ag-test-jwt-secret-at-least-32-chars-long';
const REPO_ROOT = path.resolve(import.meta.dir, '../../..');
const GENERATED_FILE = path.join(
  REPO_ROOT,
  'libraries/nestjs-libraries/src/ai/defaults/studio-descriptor-fields.generated.ts',
);

function readGeneratedRegistry(): Record<string, { provider: string; tabs: any[] }> {
  const source = fs.readFileSync(GENERATED_FILE, 'utf8');
  const body = source.slice(source.indexOf('export const STUDIO_DESCRIPTOR_REGISTRY'))
    .replace(/^export const STUDIO_DESCRIPTOR_REGISTRY: [^=]+=/, 'const STUDIO_DESCRIPTOR_REGISTRY =');
  return new Function(`${body}; return STUDIO_DESCRIPTOR_REGISTRY;`)();
}

const metadataCache = new Map<string, { displayName: string; mediaCategories: string[] }>();
function readMetadata(provider: string): { displayName: string; mediaCategories: string[] } {
  const cached = metadataCache.get(provider);
  if (cached) return cached;
  const dir = fs.readdirSync(path.join(REPO_ROOT, 'libraries/providers'));
  for (const folder of dir) {
    const file = path.join(REPO_ROOT, 'libraries/providers', folder, 'src/v1/metadata.ts');
    if (!fs.existsSync(file)) continue;
    const s = fs.readFileSync(file, 'utf8');
    if (s.match(/"id":\s*"([^"]+)"/)?.[1] !== provider) continue;
    const domains = [...(s.match(/"domains":\s*\[([^\]]*)\]/s)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    if (!domains.includes('media')) continue;
    const catBlock = s.match(/"mediaCategories":\s*\[([^\]]*)\]/s)?.[1] ?? '';
    const result = {
      displayName: s.match(/"displayName":\s*"([^"]+)"/)?.[1] ?? '',
      mediaCategories: [...catBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]),
    };
    metadataCache.set(provider, result);
    return result;
  }
  throw new Error(`missing generated metadata for ${provider}`);
}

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
async function register(email: string) {
  const res = await app.request('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'SandiKuat123!' }),
  });
  return { cookie: cookiesFrom(res), userId: (await res.json()).data.user.id as string };
}

let user: Awaited<ReturnType<typeof register>>;
let registry: Record<string, { provider: string; tabs: any[] }>;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
  user = await register('studio-catalog@contoh.id');
  registry = readGeneratedRegistry();
});

afterAll(() => local.close());

function auth(cookie: string) {
  return { Authorization: `Bearer ${accessFromCookie(cookie)}` };
}

describe('Phase 4ag — studio descriptor catalog (read-only)', () => {
  test('katalog cocok dengan registry generated aktual (jumlah, label, kategori, field)', async () => {
    const res = await app.request('/media/studios/catalog', { headers: auth(user.cookie) });
    expect(res.status).toBe(200);
    const body = (await res.json()).data;
    const expectedIds = Object.keys(registry).sort();
    expect(body.total).toBe(expectedIds.length);
    expect(body.studios.map((s: any) => s.provider)).toEqual(expectedIds);

    for (const studio of body.studios) {
      const meta = readMetadata(studio.provider);
      expect(studio.displayName).toBe(meta.displayName);
      expect(studio.mediaCategories).toEqual(meta.mediaCategories);
      expect(studio.tabs).toEqual(registry[studio.provider].tabs);
    }
    const serialized = JSON.stringify(body);
    for (const forbidden of ['apiKey', 'clientSecret', 'token', 'authorization', 'credentialFields']) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  test('detail studio cocok sumber; filter query/category/operation dari data sumber; Zod strict 400', async () => {
    const kling = (await (await app.request('/media/studios/catalog/kling', { headers: auth(user.cookie) })).json()).data;
    expect(kling).toMatchObject({
      provider: 'kling',
      displayName: readMetadata('kling').displayName,
      mediaCategories: readMetadata('kling').mediaCategories,
      tabs: registry.kling.tabs,
    });
    expect(JSON.stringify(kling)).not.toContain('apiKey');

    expect((await app.request('/media/studios/catalog/tidak-ada', { headers: auth(user.cookie) })).status).toBe(404);
    expect((await app.request('/media/studios/catalog/bad;id', { headers: auth(user.cookie) })).status).toBe(400);

    // Filter ekspektasi dihitung dari registry + metadata sumber yang sama.
    const category = readMetadata('kling').mediaCategories.find((c) => c === 'text-to-video')!;
    const byCategory = (await (await app.request(`/media/studios/catalog?category=${category}`, { headers: auth(user.cookie) })).json()).data;
    expect(byCategory.studios.map((s: any) => s.provider).sort())
      .toEqual(expectedForCategory(category));

    const byOperation = (await (await app.request('/media/studios/catalog?operation=audio', { headers: auth(user.cookie) })).json()).data;
    expect(byOperation.studios.map((s: any) => s.provider).sort())
      .toEqual(Object.keys(registry).filter((id) => registry[id].tabs.some((t) => t.operation === 'audio')).sort());

    const byQuery = (await (await app.request('/media/studios/catalog?query=kling', { headers: auth(user.cookie) })).json()).data;
    expect(byQuery.studios.map((s: any) => s.provider))
      .toEqual(Object.keys(registry).filter((id) =>
        id.toLowerCase().includes('kling') || readMetadata(id).displayName.toLowerCase().includes('kling')).sort());

    expect((await app.request('/media/studios/catalog?unknown=1', { headers: auth(user.cookie) })).status).toBe(400);
    expect((await app.request('/media/studios/catalog?operation=video&category=', { headers: auth(user.cookie) })).status).toBe(200);
  });

  test('guard: 401 tanpa token, auth-only tanpa RBAC/billing, endpoint generate 404', async () => {
    expect((await app.request('/media/studios/catalog')).status).toBe(401);
    expect((await app.request('/media/studios/catalog/kling')).status).toBe(401);
    // Tidak ada subscription & tanpa role org apa pun → tetap 200 (mengikuti GET /providers/catalog).
    expect((await app.request('/media/studios/catalog', { headers: auth(user.cookie) })).status).toBe(200);
    expect((await app.request('/media/studios/catalog/kling', { headers: auth(user.cookie) })).status).toBe(200);
    expect((await app.request('/media/studios/kling/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(user.cookie) },
      body: '{}',
    })).status).toBe(404);
    expect((await app.request('/media/studios/catalog/kling/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth(user.cookie) },
      body: '{}',
    })).status).toBe(404);
  });
});

function expectedForCategory(category: string): string[] {
  return Object.keys(registry)
    .filter((id) => readMetadata(id).mediaCategories.includes(category))
    .sort();
}
