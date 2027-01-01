import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  applyMigrations,
  createLocalDb,
  featuredProviders,
  seedRbacCatalog,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { AI_PROVIDER_CATALOG } from './lib/ai-provider-catalog';
import { CHANNEL_ENV_MAPPINGS } from './lib/channel-env-map';
import { commsCatalog, contentPackCatalog, vpnCatalog } from './lib/extended-config-catalogs';
import { CATALOG_DOMAINS } from './services/unified-provider-catalog-service';
import { STUDIO_DESCRIPTOR_CATALOG } from './lib/studio-descriptor-registry';
import { storageAdapterCatalog } from './lib/storage-adapter-catalog';

const JWT_SECRET = 'pm0001-phase4ah-test-jwt-secret-at-least-32-chars-long';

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

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  db.insert(featuredProviders)
    .values({ domain: 'ai', providerId: 'openai', sortOrder: 10 })
    .run();
  app = createApp({ db, jwtSecret: JWT_SECRET });
  user = await register('unified-catalog@contoh.id');
});

afterAll(() => local.close());

function auth() {
  return { Authorization: `Bearer ${accessFromCookie(user.cookie)}` };
}
async function catalog(query = ''): Promise<any[]> {
  const res = await app.request(`/providers/catalog${query}`, { headers: auth() });
  expect(res.status).toBe(200);
  return (await res.json()).data.providers;
}

describe('Phase 4ah — unified providers catalog (read-only)', () => {
  test('domain terisi persis dari katalog port: ai 31, media 34, storage 14, comms 5, vpn 2, contentpack 4, social', async () => {
    const ai = await catalog('?domain=ai');
    expect(ai).toHaveLength(AI_PROVIDER_CATALOG.length);
    expect(ai.map((p) => p.providerId).sort()).toEqual(AI_PROVIDER_CATALOG.map((p) => p.providerId).sort());
    for (const entry of AI_PROVIDER_CATALOG) {
      expect(ai.find((p) => p.providerId === entry.providerId)).toMatchObject({
        domain: 'ai', displayName: entry.name, version: entry.version, lifecycle: entry.lifecycle,
      });
    }
    expect(ai.find((p) => p.providerId === 'openai')).toMatchObject({ featured: true, sortOrder: 10 });

    const media = await catalog('?domain=media');
    expect(media).toHaveLength(STUDIO_DESCRIPTOR_CATALOG.length);
    expect(media.map((p) => p.providerId).sort()).toEqual(STUDIO_DESCRIPTOR_CATALOG.map((s) => s.provider).sort());
    for (const studio of STUDIO_DESCRIPTOR_CATALOG) {
      expect(media.find((p) => p.providerId === studio.provider)).toMatchObject({
        domain: 'media', displayName: studio.displayName, mediaCategories: studio.mediaCategories,
      });
    }
    for (const stock of ['unsplash', 'pexels', 'pixabay', 'giphy', 'jamendo', 'iconify']) {
      expect(media.some((p) => p.providerId === stock)).toBe(false);
    }
    expect(media.every((p) => !('lifecycle' in p) && !('version' in p) && !('credentials' in p))).toBe(true);

    const storage = await catalog('?domain=storage');
    const expectedStorage = storageAdapterCatalog();
    expect(storage).toHaveLength(expectedStorage.length);
    expect(storage.map((p) => p.providerId).sort()).toEqual(expectedStorage.map((e) => e.providerId).sort());
    for (const entry of expectedStorage) {
      expect(storage.find((p) => p.providerId === entry.providerId)).toMatchObject({
        domain: 'storage', displayName: entry.label,
      });
    }

    const comms = await catalog('?domain=comms');
    expect(comms.map((p) => p.providerId).sort()).toEqual(commsCatalog().map((e) => e.identifier).sort());
    expect(comms.every((p) => !('platformEnvVars' in p) && !('platformConfigured' in p))).toBe(true);

    const vpn = await catalog('?domain=vpn');
    expect(vpn.map((p) => p.providerId).sort()).toEqual(vpnCatalog().map((e) => e.identifier).sort());

    const packs = await catalog('?domain=contentpack');
    expect(packs.map((p) => p.providerId).sort()).toEqual(contentPackCatalog().map((e) => e.identifier).sort());

    const social = await catalog('?domain=social');
    expect(social.some((p) => p.providerId === 'x' && p.domain === 'social' && p.status === 'active')).toBe(true);
    expect(social.some((p) => p.providerId === 'linkedin')).toBe(true);
    expect(social.length).toBeGreaterThanOrEqual(new Set(CHANNEL_ENV_MAPPINGS.map((m) => m.identifier)).size);
  });

  test('domain tanpa sumber port → [] tanpa field karangan; tanpa ?domain= / ?domain= → semua domain', async () => {
    const totals: Record<string, number> = {
      ai: AI_PROVIDER_CATALOG.length,
      media: STUDIO_DESCRIPTOR_CATALOG.length,
      storage: storageAdapterCatalog().length,
      comms: commsCatalog().length,
      vpn: vpnCatalog().length,
      contentpack: contentPackCatalog().length,
    };
    for (const domain of ['shortlink', 'email', 'auth', 'payments']) {
      const list = await catalog(`?domain=${domain}`);
      expect(list).toEqual([]);
    }
    const all = await catalog();
    expect(all).toHaveLength(Object.values(totals).reduce((a, b) => a + b, 0) + new Set(CHANNEL_ENV_MAPPINGS.map((m) => m.identifier)).size);
    expect(new Set(all.map((p) => p.domain))).toEqual(new Set([
      'ai', 'media', 'storage', 'comms', 'vpn', 'contentpack', 'social',
    ]));
    expect(await catalog('?domain=')).toEqual(all);
    expect(new Set(CATALOG_DOMAINS)).toEqual(new Set([
      'ai', 'media', 'storage', 'shortlink', 'social', 'vpn',
      'contentpack', 'email', 'auth', 'comms', 'payments',
    ]));
    expect((await app.request('/providers/catalog?domain=short-link', { headers: auth() })).status).toBe(400);
    expect((await app.request('/providers/catalog?domain=content-pack', { headers: auth() })).status).toBe(400);
  });

  test('guard: 401 tanpa token; domain tak dikenal / field asing 400; auth-only tanpa RBAC/billing', async () => {
    expect((await app.request('/providers/catalog')).status).toBe(401);
    expect((await app.request('/providers/catalog?domain=ai')).status).toBe(401);
    const unknown = await app.request('/providers/catalog?domain=tidak-ada', { headers: auth() });
    expect(unknown.status).toBe(400);
    expect((await unknown.json()).code).toBe('VALIDATION_ERROR');
    expect((await app.request('/providers/catalog?domain=ai&extra=1', { headers: auth() })).status).toBe(400);
    // Tanpa subscription & tanpa role org → tetap 200 (controller lama auth-only).
    expect((await app.request('/providers/catalog?domain=ai', { headers: auth() })).status).toBe(200);
  });
});
