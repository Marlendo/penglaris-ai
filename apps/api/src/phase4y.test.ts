import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import {
  appRoles,
  applyMigrations,
  createLocalDb,
  mediaProviderConfigs,
  orgDefaultModels,
  seedRbacCatalog,
  userOrganizations,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { AI_MEDIA_CATEGORIES } from './services/media-defaults-service';

const JWT_SECRET = 'pm0001-phase4y-test-jwt-secret-at-least-32-chars-long';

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
function authHeader(cookie: string, orgId: string): Record<string, string> {
  return { Authorization: `Bearer ${accessFromCookie(cookie)}`, 'X-Org-Id': orgId };
}
async function req(method: string, path: string, cookie: string, orgId: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeader(cookie, orgId) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

let owner: Awaited<ReturnType<typeof register>>;
let other: Awaited<ReturnType<typeof register>>;
let viewer: Awaited<ReturnType<typeof register>>;
let orgA: string;
let orgB: string;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
  owner = await register('media-def-owner@contoh.id');
  other = await register('media-def-other@contoh.id');
  viewer = await register('media-def-viewer@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Media Defaults A');
  orgB = await createOrg(other.cookie, 'Org Media Defaults B');
  const viewerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'viewer'), isNull(appRoles.organizationId)))
    .get()!.id;
  db.insert(userOrganizations)
    .values({ userId: viewer.userId, organizationId: orgA, roleId: viewerRole, disabled: false })
    .run();
});

afterAll(() => local.close());

describe('Phase 4y — media defaults scoped org', () => {
  test('17 slot persis; baca kosong → simpan → baca kembali → upsert tanpa duplikasi → reset', async () => {
    expect(AI_MEDIA_CATEGORIES).toEqual([
      'text-to-speech', 'text-to-music', 'text-to-image', 'text-to-video',
      'image-to-image', 'image-to-video', 'image-upscale', 'image-bg-remove',
      'image-inpaint', 'image-outpaint', 'image-focal-point', 'image-slide',
      'video-avatar', 'video-caption', 'video-to-video', 'video-background',
      'video-upscale',
    ]);
    const empty = (await (await req('GET', '/settings/content/media-defaults', owner.cookie, orgA)).json()).data;
    expect(empty.categories).toEqual(AI_MEDIA_CATEGORIES.map((category) => ({ category, source: null })));

    const saved = await req('PUT', '/settings/content/media-defaults/text-to-image', owner.cookie, orgA, {
      providerId: 'replicate',
      version: 'v1',
      model: 'black-forest-labs/flux-schnell',
      settings: { aspect_ratio: '1:1' },
    });
    expect(saved.status).toBe(200);
    expect((await saved.json()).data).toEqual({ category: 'text-to-image', success: true });

    const rows = db.select().from(orgDefaultModels)
      .where(and(eq(orgDefaultModels.organizationId, orgA), eq(orgDefaultModels.domain, 'media')))
      .all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: orgA, domain: 'media', category: 'text-to-image',
      providerId: 'replicate', version: 'v1', model: 'black-forest-labs/flux-schnell',
    });
    expect(rows[0].settings).toEqual({ aspect_ratio: '1:1' });

    const read = (await (await req('GET', '/settings/content/media-defaults', owner.cookie, orgA)).json()).data.categories;
    expect(read).toHaveLength(17);
    expect(read.find((c: any) => c.category === 'text-to-image')).toEqual({
      category: 'text-to-image', providerId: 'replicate', version: 'v1',
      model: 'black-forest-labs/flux-schnell', settings: { aspect_ratio: '1:1' }, source: 'stored',
    });
    expect(read.filter((c: any) => c.category !== 'text-to-image').every((c: any) => c.source === null)).toBe(true);

    // Upsert slot yang sama → tetap satu baris.
    expect((await req('PUT', '/settings/content/media-defaults/text-to-image', owner.cookie, orgA, {
      providerId: 'fal', model: 'fal-ai/flux',
    })).status).toBe(200);
    expect(db.select().from(orgDefaultModels)
      .where(and(eq(orgDefaultModels.organizationId, orgA), eq(orgDefaultModels.domain, 'media')))
      .all()).toHaveLength(1);

    expect((await req('DELETE', '/settings/content/media-defaults/text-to-image', owner.cookie, orgA)).status).toBe(200);
    expect((await req('DELETE', '/settings/content/media-defaults/text-to-image', owner.cookie, orgA)).status).toBe(404);
  });

  test('unique key mengandung domain: baris domain ai tidak tertimpa oleh domain media', async () => {
    db.insert(orgDefaultModels)
      .values({
        organizationId: orgA, domain: 'ai', category: 'text-to-image',
        providerId: 'openai', version: 'v1', model: 'gpt-4o',
      })
      .run();
    expect((await req('PUT', '/settings/content/media-defaults/text-to-image', owner.cookie, orgA, {
      providerId: 'replicate',
    })).status).toBe(200);
    expect(db.select().from(orgDefaultModels)
      .where(and(eq(orgDefaultModels.organizationId, orgA), eq(orgDefaultModels.category, 'text-to-image')))
      .all()).toHaveLength(2);
    expect((await req('DELETE', '/settings/content/media-defaults/text-to-image', owner.cookie, orgA)).status).toBe(200);
    const aiRow = db.select().from(orgDefaultModels)
      .where(and(
        eq(orgDefaultModels.organizationId, orgA),
        eq(orgDefaultModels.domain, 'ai'),
        eq(orgDefaultModels.category, 'text-to-image'),
      ))
      .get();
    expect(aiRow?.providerId).toBe('openai');
    expect(aiRow?.model).toBe('gpt-4o');
    db.delete(orgDefaultModels).where(eq(orgDefaultModels.id, aiRow!.id)).run();
  });

  test('isolasi org A/B', async () => {
    expect((await req('PUT', '/settings/content/media-defaults/video-caption', owner.cookie, orgA, {
      providerId: 'deepgram',
    })).status).toBe(200);
    const bRead = (await (await req('GET', '/settings/content/media-defaults', other.cookie, orgB)).json()).data.categories;
    expect(bRead.every((c: any) => c.source === null && c.providerId === undefined)).toBe(true);
    expect((await req('DELETE', '/settings/content/media-defaults/video-caption', other.cookie, orgB)).status).toBe(404);
    expect((await req('DELETE', '/settings/content/media-defaults/video-caption', owner.cookie, orgA)).status).toBe(200);
  });

  test('katalog lokal jujur dari config media org; tanpa env fallback', async () => {
    process.env.REPLICATE_API_TOKEN = 'env-rahasia-media';
    try {
      const empty = (await (await req('GET', '/settings/content/media-defaults/catalog?category=text-to-video', owner.cookie, orgA)).json()).data;
      expect(empty).toEqual({ category: 'text-to-video', options: [] });

      db.insert(mediaProviderConfigs)
        .values({
          organizationId: orgA, identifier: 'replicate', version: 'v1',
          enabled: false, credentials: 'v2:ciphertext-uji',
        })
        .run();
      // Enabled + kredensial v2: → tampil; tanpa model/fields (tidak ada katalog media di port ini).
      db.update(mediaProviderConfigs)
        .set({ enabled: true })
        .where(and(eq(mediaProviderConfigs.organizationId, orgA), eq(mediaProviderConfigs.identifier, 'replicate')))
        .run();
      const cat = (await (await req('GET', '/settings/content/media-defaults/catalog?category=text-to-video', owner.cookie, orgA)).json()).data;
      expect(cat.options).toEqual([{ providerId: 'replicate', version: 'v1', label: 'replicate' }]);
      expect(cat.options[0]).not.toHaveProperty('model');
      expect(JSON.stringify(cat)).not.toContain('env-rahasia-media');
      expect((await (await req('GET', '/settings/content/media-defaults/catalog?category=text-to-video', other.cookie, orgB)).json()).data.options).toEqual([]);
      db.delete(mediaProviderConfigs).where(eq(mediaProviderConfigs.organizationId, orgA)).run();
    } finally {
      delete process.env.REPLICATE_API_TOKEN;
    }
  });

  test('guard umum: 401, CSRF 403, RBAC media-config:manage 403, Zod/bentuk/slot 400, tanpa billing', async () => {
    const path = '/settings/content/media-defaults/image-upscale';
    const body = { providerId: 'replicate' };
    expect((await app.request(path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })).status).toBe(401);
    expect((await app.request(path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': orgA },
      body: JSON.stringify(body),
    })).status).toBe(403);
    expect((await req('PUT', path, viewer.cookie, orgA, body)).status).toBe(403);
    expect((await req('DELETE', path, viewer.cookie, orgA)).status).toBe(403);
    expect((await req('GET', '/settings/content/media-defaults', viewer.cookie, orgA)).status).toBe(403);
    expect((await req('PUT', path, owner.cookie, orgA, { ...body, unknownField: 1 })).status).toBe(400);
    expect((await req('PUT', path, owner.cookie, orgA, { providerId: '-ID asing!' })).status).toBe(400);
    expect((await req('PUT', path, owner.cookie, orgA, { providerId: 'replicate', version: 'v99x' })).status).toBe(400);
    expect((await req('PUT', '/settings/content/media-defaults/tidak-ada', owner.cookie, orgA, body)).status).toBe(400);
    expect((await req('DELETE', '/settings/content/media-defaults/tidak-ada', owner.cookie, orgA)).status).toBe(400);
    expect((await req('GET', '/settings/content/media-defaults/catalog?category=tidak-ada', owner.cookie, orgA)).status).toBe(400);
    // Controller lama tanpa @CheckPolicies → tidak ada billing gate 402 pada org tanpa subscription.
    expect((await req('GET', '/settings/content/media-defaults', owner.cookie, orgA)).status).toBe(200);
    expect((await req('GET', '/settings/content/media-defaults/listModels', owner.cookie, orgA)).status).toBe(404);
  });
});
