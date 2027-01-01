import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { subscriptions } from '@penglaris/db';
import { applyMigrations, createLocalDb, seedRbacCatalog, type LocalDbClient } from '@penglaris/db';
import { createApp } from './app';
import { SafeFetchError } from './lib/safe-fetch-errors';
import type { ResolveImpl } from './lib/safe-fetch';
import { StockMediaService, STOCK_MAX_RESPONSE_BYTES } from './services/stock-media-service';

const JWT_SECRET = 'pm0001-phase4ad-test-jwt-secret-at-least-32-chars-long';
const ENV = {
  UNSPLASH_ACCESS_KEY: 'unsplash-key-rahasia',
  PEXELS_API_KEY: 'pexels-key-rahasia',
  PIXABAY_API_KEY: 'pixabay-key-rahasia',
  GIPHY_API_KEY: 'giphy-key-rahasia',
  JAMENDO_CLIENT_ID: 'jamendo-key-rahasia',
};
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.216.34', family: 4 }];

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
const calls: Array<{ url: string; headers: Record<string, string> }> = [];
let service: StockMediaService;
let app: ReturnType<typeof createApp>;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function fakeFetch(): typeof fetch {
  return (async (input: any, init?: any) => {
    const url = String(input);
    const headers: Record<string, string> = {};
    const h = init?.headers;
    if (h && typeof h === 'object') {
      for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = String(v);
    }
    calls.push({ url, headers });
    const u = new URL(url);

    if (u.hostname === 'api.unsplash.com') {
      if (u.pathname.endsWith('/related')) {
        return jsonResponse({ results: [{ id: 'u2', urls: { regular: 'https://images.unsplash.com/u2' } }] });
      }
      return jsonResponse({
        results: [{
          id: 'u1',
          urls: { regular: 'https://images.unsplash.com/photo-u1', thumb: 'https://images.unsplash.com/thumb-u1' },
          alt_description: 'Pemandangan gunung',
          user: { name: 'Ada', links: { html: 'https://unsplash.com/@ada' } },
          links: {
            html: 'https://unsplash.com/photos/u1',
            download_location: 'https://api.unsplash.com/photos/u1/download?ixid=rahasia-token',
          },
          width: 4000, height: 3000, color: '#abcdef',
        }],
        total_pages: 7,
        leaked: 'rahasia-body-unsplash',
      });
    }
    if (u.hostname === 'api.pexels.com') {
      if (u.pathname.includes('/videos/videos/')) {
        return jsonResponse({ id: 42, url: 'https://www.pexels.com/video/aerial-forest-1448735/' });
      }
      return jsonResponse({
        videos: [{
          id: 42,
          video_files: [{ quality: 'hd', link: 'https://videos.pexels.com/video-42.mp4' }],
          image: 'https://images.pexels.com/video-42.jpg',
          url: 'https://www.pexels.com/video/aerial-forest-42/',
          user: { name: 'Budi', url: 'https://www.pexels.com/@budi' },
          width: 1920, height: 1080, duration: 15,
        }],
        total_results: 45,
        leaked: 'rahasia-body-pexels',
      });
    }
    if (u.hostname === 'pixabay.com') {
      return jsonResponse({
        hits: [{
          id: '99', vectorURL: 'https://cdn.pixabay.com/vector.svg',
          previewURL: 'https://cdn.pixabay.com/preview.png', tags: 'pohon, alam',
          user: 'Eko', user_id: 77, pageURL: 'https://pixabay.com/vectors/pohon-99/',
          imageWidth: 800, imageHeight: 600,
        }],
        totalHits: 60,
        leaked: 'rahasia-body-pixabay',
      });
    }
    if (u.hostname === 'api.giphy.com') {
      return jsonResponse({
        data: [{
          id: 'g1', title: 'Stiker senang',
          images: {
            original: { url: 'https://media.giphy.com/g1.gif', width: '200', height: '200' },
            fixed_width_small: { url: 'https://media.giphy.com/g1_small.gif' },
            preview_mp4: { url: 'https://media.giphy.com/g1.mp4' },
          },
          user: { display_name: 'Giphy User', profile_url: 'https://giphy.com/user' },
          url: 'https://giphy.com/gifs/g1',
        }],
        pagination: { total_count: 30 },
        leaked: 'rahasia-body-giphy',
      });
    }
    if (u.hostname === 'api.iconify.design') {
      return jsonResponse({
        icons: ['lucide:heart', 'mdi:star'],
        total: 120,
        collections: {
          lucide: { name: 'Lucide', license: { title: 'ISC', url: 'https://opensource.org/licenses/ISC' }, author: { name: 'Lucide Contributors' } },
          mdi: { license: 'Apache-2.0' },
        },
        leaked: 'rahasia-body-iconify',
      });
    }
    if (u.hostname === 'api.jamendo.com') {
      return jsonResponse({
        results: [{
          id: 'j1',
          audio: 'https://audio.jamendo.com/track1.mp3?token=rahasia-token',
          audiodownload: 'https://download.jamendo.com/track1.mp3',
          name: 'Lagu Senang', duration: 180, artist_name: 'Rani',
        }],
        headers: { results_fullcount: 40 },
        leaked: 'rahasia-body-jamendo',
      });
    }
    return jsonResponse({ error: 'unexpected host' }, 500);
  }) as typeof fetch;
}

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

let owner: Awaited<ReturnType<typeof register>>;
let viewer: Awaited<ReturnType<typeof register>>;
let orgA: string;
let orgB: string;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  service = new StockMediaService({ env: ENV, fetchImpl: fakeFetch(), resolveImpl: RESOLVE });
  app = createApp({ db, jwtSecret: JWT_SECRET, stockMediaService: service });
  owner = await register('stock-owner@contoh.id');
  viewer = await register('stock-viewer@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Stock A');
  orgB = await createOrg(viewer.cookie, 'Org Stock B');
  db.insert(subscriptions)
    .values({ id: 'sub-stock-a', organizationId: orgA, subscriptionTier: 'PRO', totalChannels: 5 })
    .run();
});

afterAll(() => local.close());

async function get(path: string, cookie: string, orgId: string) {
  return app.request(path, { headers: authHeader(cookie, orgId) });
}

describe('Phase 4ad — media stock search (read-only, injeksi fetchImpl tanpa network)', () => {
  test('enam pencarian + related memetakan whitelist tanpa secret/body mentah/URL bertanda', async () => {
    calls.length = 0;
    const photos = (await (await get('/media/stock/photos?query=gunung&page=2&orientation=landscape&color=blue', owner.cookie, orgA)).json()).data;
    expect(photos).toMatchObject({ page: 2, totalPages: 7, configured: true, source: 'unsplash' });
    expect(photos.results).toHaveLength(1);
    expect(photos.results[0]).toMatchObject({
      id: 'u1', url: 'https://images.unsplash.com/photo-u1',
      thumbUrl: 'https://images.unsplash.com/thumb-u1',
      description: 'Pemandangan gunung', author: 'Ada',
      authorUrl: 'https://unsplash.com/@ada', sourceUrl: 'https://unsplash.com/photos/u1',
      source: 'unsplash', width: 4000, height: 3000, color: '#abcdef',
    });
    expect(photos.results[0]).not.toHaveProperty('downloadLocation');
    expect(calls[0].url).toContain('content_filter=high');
    expect(calls[0].headers.authorization).toBe(`Client-ID ${ENV.UNSPLASH_ACCESS_KEY}`);

    const relatedPhoto = (await (await get('/media/stock/photos/u1/related', owner.cookie, orgA)).json()).data;
    expect(relatedPhoto).toMatchObject([{ id: 'u2', source: 'unsplash' }]);
    expect(relatedPhoto[0]).not.toHaveProperty('downloadLocation');

    const videos = (await (await get('/media/stock/videos?query=hutan&orientation=landscape&size=medium', owner.cookie, orgA)).json()).data;
    expect(videos).toMatchObject({ page: 1, totalPages: 3, configured: true, source: 'pexels' });
    expect(videos.results[0]).toMatchObject({
      id: '42', url: 'https://videos.pexels.com/video-42.mp4',
      thumbUrl: 'https://images.pexels.com/video-42.jpg', duration: 15, source: 'pexels',
    });
    expect(videos.results[0]).not.toHaveProperty('video_files');
    expect(calls.find((c) => c.url.startsWith('https://api.pexels.com/videos/search'))!.headers.authorization)
      .toBe(ENV.PEXELS_API_KEY);

    const relatedVideo = (await (await get('/media/stock/videos/42/related', owner.cookie, orgA)).json()).data;
    expect(relatedVideo[0].id).toBe('42');
    expect(calls.some((c) => c.url.includes('query=aerial+forest'))).toBe(true);

    const vectors = (await (await get('/media/stock/vectors?query=pohon', owner.cookie, orgA)).json()).data;
    expect(vectors).toMatchObject({ totalPages: 3, configured: true, source: 'pixabay' });
    expect(vectors.results[0]).toMatchObject({
      id: '99', url: 'https://cdn.pixabay.com/vector.svg',
      attribution: { provider: 'Pixabay', userId: 77 }, source: 'pixabay',
    });
    expect(calls.find((c) => c.url.startsWith('https://pixabay.com/api/'))!.url).toContain('safesearch=true');

    const stickers = (await (await get('/media/stock/stickers?query=senang', owner.cookie, orgA)).json()).data;
    expect(stickers).toMatchObject({ totalPages: 2, configured: true, source: 'giphy' });
    expect(stickers.results[0]).toMatchObject({
      id: 'g1', isSticker: true, mp4Url: 'https://media.giphy.com/g1.mp4',
      attribution: { provider: 'GIPHY' }, source: 'giphy',
    });

    const icons = (await (await get('/media/stock/icons?query=heart', owner.cookie, orgA)).json()).data;
    expect(icons).toMatchObject({ totalPages: 4, configured: true, source: 'iconify' });
    expect(icons.results.map((i: any) => i.id)).toEqual(['lucide:heart', 'mdi:star']);
    expect(icons.results[0]).toMatchObject({ prefix: 'lucide', iconName: 'heart', license: 'ISC', licenseUrl: 'https://opensource.org/licenses/ISC' });
    expect(icons.results[1].license).toBe('Apache-2.0');

    const audio = (await (await get('/media/stock/audio?query=lagu', owner.cookie, orgA)).json()).data;
    expect(audio).toMatchObject({ totalPages: 2, configured: true, source: 'jamendo' });
    expect(audio.results[0]).toMatchObject({
      id: 'j1', name: 'Lagu Senang', duration: 180, author: 'Rani', source: 'jamendo',
      url: 'https://download.jamendo.com/track1.mp3',
      downloadUrl: 'https://download.jamendo.com/track1.mp3',
    });

    // Tidak ada secret/body mentah/URL token yang bocor ke respons.
    const all = JSON.stringify([photos, relatedPhoto, videos, relatedVideo, vectors, stickers, icons, audio]);
    for (const secret of [
      ...Object.values(ENV), 'rahasia-body-', 'ixid=rahasia-token', 'token=rahasia-token',
      'download_location', 'video_files', 'pagination', 'totalHits', 'results_fullcount',
    ]) {
      expect(all).not.toContain(secret);
    }
    expect(STOCK_MAX_RESPONSE_BYTES).toBe(2 * 1024 * 1024);
  });

  test('error provider: SafeFetchError → 502 generik tanpa cause; HTTP non-ok → error generik', async () => {
    const blocking = new StockMediaService({
      env: ENV,
      resolveImpl: RESOLVE,
      fetchImpl: (() => { throw new SafeFetchError('BLOCKED_URL', 'internal detail'); }) as unknown as typeof fetch,
    });
    const blockedApp = createApp({ db, jwtSecret: JWT_SECRET, stockMediaService: blocking });
    const res = await blockedApp.request('/media/stock/icons?query=heart', { headers: authHeader(owner.cookie, orgA) });
    const body = await res.json();
    expect(res.status).toBe(502);
    expect(body.success).toBe(false);
    expect(body.code).toBe('INTERNAL_ERROR');
    expect(body.message).toBe('Layanan stok sementara tidak tersedia.');
    expect(JSON.stringify(body)).not.toContain('internal detail');
    expect(JSON.stringify(body)).not.toContain('BLOCKED_URL');

    const failing = new StockMediaService({
      env: ENV,
      resolveImpl: RESOLVE,
      fetchImpl: (async () => jsonResponse({ detail: 'invalid api key secret' }, 401)) as unknown as typeof fetch,
    });
    const failApp = createApp({ db, jwtSecret: JWT_SECRET, stockMediaService: failing });
    const failRes = await failApp.request('/media/stock/photos?query=x', { headers: authHeader(owner.cookie, orgA) });
    const failBody = await failRes.json();
    expect(failRes.status).toBe(200);
    expect(failBody.data).toMatchObject({
      results: [], page: 1, totalPages: 0, configured: true, source: 'unsplash',
      error: 'Layanan stok sementara tidak tersedia.',
    });
    expect(JSON.stringify(failBody)).not.toContain('invalid api key');
    expect(JSON.stringify(failBody)).not.toContain('401');
  });

  test('guard: 401, billing 402, RBAC media:read 403, Zod strict 400, tanpa env → configured false', async () => {
    expect((await app.request('/media/stock/photos')).status).toBe(401);
    expect((await get('/media/stock/photos', viewer.cookie, orgB)).status).toBe(402);
    expect((await get('/media/stock/photos', viewer.cookie, orgA)).status).toBe(403);
    expect((await get('/media/stock/stickers', viewer.cookie, orgA)).status).toBe(403);
    expect((await get('/media/stock/photos?query=x&page=0', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/media/stock/photos?query=x&orientation=diagonal', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/media/stock/videos?query=x&unknown=1', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/media/stock/photos/bad;id/related', owner.cookie, orgA)).status).toBe(400);
    expect((await get('/media/stock/download', owner.cookie, orgA)).status).toBe(404);

    // Tanpa env key: configured:false, tanpa outbound.
    calls.length = 0;
    const noEnv = new StockMediaService({ env: {}, fetchImpl: fakeFetch(), resolveImpl: RESOLVE });
    const noEnvApp = createApp({ db, jwtSecret: JWT_SECRET, stockMediaService: noEnv });
    const res = await noEnvApp.request('/media/stock/photos?query=x', { headers: authHeader(owner.cookie, orgA) });
    expect((await res.json()).data).toEqual({ results: [], page: 1, totalPages: 0, configured: false, source: 'unsplash' });
    expect(calls).toHaveLength(0);
  });
});
