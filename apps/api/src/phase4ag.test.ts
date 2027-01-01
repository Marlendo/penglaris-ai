import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { applyMigrations, createLocalDb, seedRbacCatalog, type LocalDbClient } from '@penglaris/db';
import { createApp } from './app';
import {
  STUDIO_DESCRIPTOR_CATALOG,
  type StudioDescriptorEntry,
} from './lib/studio-descriptor-registry';

/**
 * Sumber kebenaran test = modul statis runtime stack baru
 * `lib/studio-descriptor-registry.ts:STUDIO_DESCRIPTOR_CATALOG` (34 studio,
 * 71 tab, 398 field descriptor). Sebelum Phase 6b, isi modul ini diverifikasi
 * byte-identik terhadap gabungan
 * `libraries/nestjs-libraries/src/ai/defaults/studio-descriptor-fields.generated.ts`
 * (tabs) + `libraries/providers/<id>/src/v1/metadata.ts` (displayName,
 * mediaCategories); kedua folder legacy kini dihapus, sehingga test tidak lagi
 * membaca filesystem legacy sama sekali.
 *
 * Empat studio bespoke (`deepgram`, `heygen`, `pika`, `replicate`) memang tidak
 * masuk katalog descriptor dan tetap ditunda (kontrak 4ag).
 */
const REGISTRY: ReadonlyMap<string, StudioDescriptorEntry> = new Map(
  STUDIO_DESCRIPTOR_CATALOG.map((entry) => [entry.provider, entry]),
);
const EXPECTED_IDS = [...REGISTRY.keys()].sort();
const EXPECTED_BESPOKE_ABSENT = ['deepgram', 'heygen', 'pika', 'replicate'] as const;

const JWT_SECRET = 'pm0001-phase4ag-test-jwt-secret-at-least-32-chars-long';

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
    method: 'POST', headers: { 'Content-Type': 'application/json' },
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
  app = createApp({ db, jwtSecret: JWT_SECRET });
  user = await register('studio-catalog@contoh.id');
});

afterAll(() => local.close());

function auth(cookie: string) {
  return { Authorization: `Bearer ${accessFromCookie(cookie)}` };
}

function expectedForCategory(category: string): string[] {
  return EXPECTED_IDS.filter((id) => REGISTRY.get(id)!.mediaCategories.includes(category));
}

describe('Phase 4ag — studio descriptor catalog (read-only)', () => {
  test('katalog cocok dengan modul statis runtime (34 studio, 71 tab, 398 field, bentuk field, 4 bespoke absen)', async () => {
    expect(EXPECTED_IDS).toHaveLength(34);
    expect(STUDIO_DESCRIPTOR_CATALOG.reduce((n, s) => n + s.tabs.length, 0)).toBe(71);
    expect(STUDIO_DESCRIPTOR_CATALOG.reduce((n, s) => n + s.tabs.reduce((m, t) => m + t.fields.length, 0), 0)).toBe(398);

    const res = await app.request('/media/studios/catalog', { headers: auth(user.cookie) });
    expect(res.status).toBe(200);
    const body = (await res.json()).data;
    expect(body.total).toBe(EXPECTED_IDS.length);
    expect(body.studios.map((s: any) => s.provider)).toEqual(EXPECTED_IDS);

    for (const studio of body.studios) {
      const meta = REGISTRY.get(studio.provider)!;
      expect(meta).toBeDefined();
      expect(studio.displayName).toBe(meta.displayName);
      expect(studio.mediaCategories).toEqual(meta.mediaCategories);
      expect(studio.tabs).toEqual(meta.tabs);
      for (const tab of studio.tabs) {
        expect(['video', 'image', 'audio']).toContain(tab.operation);
        for (const field of tab.fields) {
          expect(Object.keys(field).sort()).toEqual(['name', 'type']);
          expect(typeof field.name).toBe('string');
          expect(typeof field.type).toBe('string');
        }
      }
    }
    for (const bespoke of EXPECTED_BESPOKE_ABSENT) {
      expect(EXPECTED_IDS).not.toContain(bespoke);
      expect(body.studios.some((s: any) => s.provider === bespoke)).toBe(false);
    }
    const serialized = JSON.stringify(body);
    for (const forbidden of ['apiKey', 'clientSecret', 'token', 'authorization', 'credentialFields']) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  test('detail studio cocok sumber; filter query/category/operation dari data sumber; Zod strict 400', async () => {
    const klingMeta = REGISTRY.get('kling')!;
    const kling = (await (await app.request('/media/studios/catalog/kling', { headers: auth(user.cookie) })).json()).data;
    expect(kling).toMatchObject({
      provider: 'kling',
      displayName: klingMeta.displayName,
      mediaCategories: klingMeta.mediaCategories,
      tabs: klingMeta.tabs,
    });
    expect(JSON.stringify(kling)).not.toContain('apiKey');

    expect((await app.request('/media/studios/catalog/tidak-ada', { headers: auth(user.cookie) })).status).toBe(404);
    expect((await app.request('/media/studios/catalog/bad;id', { headers: auth(user.cookie) })).status).toBe(400);

    // Filter ekspektasi dihitung dari modul statis runtime yang sama.
    const category = klingMeta.mediaCategories.find((c) => c === 'text-to-video')!;
    const byCategory = (await (await app.request(`/media/studios/catalog?category=${category}`, { headers: auth(user.cookie) })).json()).data;
    expect(byCategory.studios.map((s: any) => s.provider).sort())
      .toEqual(expectedForCategory(category));

    const byOperation = (await (await app.request('/media/studios/catalog?operation=audio', { headers: auth(user.cookie) })).json()).data;
    expect(byOperation.studios.map((s: any) => s.provider).sort())
      .toEqual(EXPECTED_IDS.filter((id) => REGISTRY.get(id)!.tabs.some((t) => t.operation === 'audio')));

    const byQuery = (await (await app.request('/media/studios/catalog?query=kling', { headers: auth(user.cookie) })).json()).data;
    expect(byQuery.studios.map((s: any) => s.provider))
      .toEqual(EXPECTED_IDS.filter((id) =>
        id.toLowerCase().includes('kling') || REGISTRY.get(id)!.displayName.toLowerCase().includes('kling')));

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
