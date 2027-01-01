import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import {
  analyticsShares,
  analyticsSnapshots,
  applyMigrations,
  campaignItems,
  campaigns,
  createLocalDb,
  designShares,
  designs,
  files,
  integrations,
  organizations,
  posts,
  seedRbacCatalog,
  sets,
  users,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { randomToken } from './lib/crypto';
import { writeBlob } from './lib/media-storage';

const JWT_SECRET = 'pm0001-public-shares-test-jwt-secret-at-least-32-chars';
const MEDIA_DIR = '/Users/marlendo/my-work/tmp/pm0001-public-shares-media';

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;

function createOrg(): { orgId: string; userId: string } {
  const userId = randomToken(16);
  const orgId = randomToken(16);
  db.insert(users)
    .values({ id: userId, email: `pub-${userId}@contoh.id`, providerName: 'LOCAL', password: 'hash' })
    .run();
  db.insert(organizations).values({ id: orgId, name: 'Org Publik' }).run();
  return { orgId, userId };
}

function createIntegration(orgId: string, name: string, providerIdentifier: string): string {
  const id = randomToken(16);
  db.insert(integrations)
    .values({
      id,
      internalId: `ext-${id.slice(0, 8)}`,
      organizationId: orgId,
      name,
      providerIdentifier,
      type: 'social',
      token: 'encrypted',
    })
    .run();
  return id;
}

function assertNoInternalFields(json: unknown): void {
  const serialized = JSON.stringify(json);
  for (const field of ['organizationId', 'userId', 'createdById', 'shareToken', 'shareEnabled', '"token"', 'integrationId', 'entityId', 'previewFileId', 'path']) {
    expect(serialized).not.toContain(field);
  }
}

beforeAll(() => {
  process.env.MEDIA_STORAGE_DIR = MEDIA_DIR;
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
});

afterAll(async () => {
  await rm(MEDIA_DIR, { recursive: true, force: true });
  local.close();
});

describe('Public share endpoints (token-scoped, tanpa auth)', () => {
  test('analytics-report: token aktif → whitelist KPI/seri/channel; token palsu/nonaktif → 404', async () => {
    const { orgId } = createOrg();
    const integrationId = createIntegration(orgId, 'Kanal Alpha', 'x');
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    db.insert(analyticsSnapshots)
      .values([
        { id: randomToken(16), organizationId: orgId, integrationId, metric: 'views', value: 120, date: today },
        { id: randomToken(16), organizationId: orgId, integrationId, metric: 'likes', value: 15, date: today },
      ])
      .run();
    db.insert(analyticsShares)
      .values([
        { id: randomToken(16), organizationId: orgId, token: 'tok-analitik-aktif', enabled: true, config: { rangePreset: '7d' } },
      ])
      .run();
    // Share nonaktif di org lain memastikan token palsu tidak bocor.
    const other = createOrg();
    db.insert(analyticsShares)
      .values({ id: randomToken(16), organizationId: other.orgId, token: 'tok-analitik-mati', enabled: false })
      .run();

    const ok = await app.request('/public/analytics-report/tok-analitik-aktif');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await ok.json();
    assertNoInternalFields(body);
    expect(body.range.from).toBeTruthy();
    expect(body.kpis.map((k: any) => k.metric).sort()).toEqual(['likes', 'views']);
    expect(body.kpis.find((k: any) => k.metric === 'views').total).toBe(120);
    expect(body.series.views).toEqual([{ date: today.toISOString().slice(0, 10), value: 120 }]);
    expect(body.byChannel).toEqual([
      { name: 'Kanal Alpha', identifier: 'x', kpis: body.byChannel[0].kpis },
    ]);
    expect(body.byChannel[0].kpis.find((k: any) => k.metric === 'views').total).toBe(120);

    for (const token of ['tok-tidak-ada', 'tok-analitik-mati']) {
      const res = await app.request(`/public/analytics-report/${token}`);
      expect(res.status).toBe(404);
      expect((await res.json()).code).toBe('NOT_FOUND');
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    }
  });

  test('campaign-report: token aktif → nama/tanggal/item/posts state; tanpa field internal', async () => {
    const { orgId, userId } = createOrg();
    const integrationId = createIntegration(orgId, 'Kanal Beta', 'ig');
    const campaignId = randomToken(16);
    db.insert(campaigns)
      .values({
        id: campaignId,
        organizationId: orgId,
        name: 'Kampanye Publik',
        description: 'Laporan bersama',
        startDate: new Date('2027-10-01T00:00:00.000Z'),
        endDate: new Date('2027-12-31T00:00:00.000Z'),
        shareToken: 'tok-campaign-aktif',
        shareEnabled: true,
        createdById: userId,
      })
      .run();

    const postId = randomToken(16);
    db.insert(posts)
      .values({
        id: postId,
        organizationId: orgId,
        integrationId,
        content: 'Konten publik',
        publishDate: new Date('2027-11-01T00:00:00.000Z'),
        state: 'PUBLISHED',
        group: randomToken(8),
        campaignId,
        lastViews: 200,
        lastLikes: 20,
      })
      .run();
    const setId = randomToken(16);
    db.insert(sets).values({ id: setId, organizationId: orgId, name: 'Template Promo', content: 'Halo' }).run();
    db.insert(campaignItems)
      .values({
        id: randomToken(16),
        campaignId,
        organizationId: orgId,
        entityType: 'SETS',
        entityId: setId,
        createdById: userId,
      })
      .run();
    db.insert(campaigns)
      .values({
        id: randomToken(16),
        organizationId: orgId,
        name: 'Kampanye Nonaktif',
        shareToken: 'tok-campaign-mati',
        shareEnabled: false,
        createdById: userId,
      })
      .run();

    const ok = await app.request('/public/campaign-report/tok-campaign-aktif');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await ok.json();
    assertNoInternalFields(body);
    expect(body.campaign.name).toBe('Kampanye Publik');
    expect(body.campaign.startDate).toBe('2027-10-01T00:00:00.000Z');
    expect(body.stateCounts.PUBLISHED).toBe(1);
    expect(body.itemCounts).toEqual({ post: 1, set: 1 });
    expect(body.itemInventory.set[0].name).toBe('Template Promo');
    expect(body.posts[0].state).toBe('PUBLISHED');
    expect(body.posts[0].integration).toEqual({ name: 'Kanal Beta' });
    expect(body.engagement.totalViews).toBe(200);
    expect(body.channelBreakdown['Kanal Beta'].posts).toBe(1);

    for (const token of ['tok-campaign-salah', 'tok-campaign-mati']) {
      expect((await app.request(`/public/campaign-report/${token}`)).status).toBe(404);
    }
  });

  test('design-share: metadata whitelist + preview blob aman tanpa path/fileId', async () => {
    const { orgId, userId } = createOrg();
    const fileId = randomToken(16);
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
    const key = await writeBlob(orgId, png, 'image/png');
    db.insert(files)
      .values({
        id: fileId,
        name: 'pratinjau.png',
        originalName: 'pratinjau.png',
        path: key,
        organizationId: orgId,
        fileSize: png.byteLength,
        type: 'image/png',
        metadata: { mimeType: 'image/png' },
      })
      .run();
    const designId = randomToken(16);
    db.insert(designs)
      .values({
        id: designId,
        organizationId: orgId,
        name: 'Desain Promo',
        doc: { mode: 'image', outputs: [] },
        previewFileId: fileId,
        createdById: userId,
      })
      .run();
    db.insert(designShares)
      .values([
        {
          id: randomToken(16),
          designId,
          organizationId: orgId,
          token: 'tok-design-aktif',
          enabled: true,
          commentsEnabled: false,
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      ])
      .run();

    const meta = await app.request('/public/design-share/tok-design-aktif');
    expect(meta.status).toBe(200);
    expect(meta.headers.get('Cache-Control')).toBe('private, no-store');
    const metaBody = await meta.json();
    assertNoInternalFields(metaBody);
    expect(metaBody.name).toBe('Desain Promo');
    expect(metaBody.updatedAt).toBeTruthy();

    const preview = await app.request('/public/design-share/tok-design-aktif/preview');
    expect(preview.status).toBe(200);
    expect(preview.headers.get('Content-Type')).toBe('image/png');
    expect(preview.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(preview.headers.get('Cache-Control')).toBe('private, no-store');
    expect(Array.from(new Uint8Array(await preview.arrayBuffer()))).toEqual(Array.from(png));

    // Desain tanpa previewFileId → 404 jujur, bukan gambar palsu.
    const bareId = randomToken(16);
    db.insert(designs)
      .values({ id: bareId, organizationId: orgId, name: 'Tanpa Pratinjau', doc: {}, createdById: userId })
      .run();
    db.insert(designShares)
      .values({
        id: randomToken(16),
        designId: bareId,
        organizationId: orgId,
        token: 'tok-design-tanpa-blob',
        enabled: true,
        expiresAt: new Date(Date.now() + 86_400_000),
      })
      .run();
    expect((await app.request('/public/design-share/tok-design-tanpa-blob/preview')).status).toBe(404);

    // Share kedaluwarsa → 404 pada metadata maupun preview.
    const expiredId = randomToken(16);
    db.insert(designs)
      .values({ id: expiredId, organizationId: orgId, name: 'Kedaluwarsa', doc: {}, createdById: userId })
      .run();
    db.insert(designShares)
      .values({
        id: randomToken(16),
        designId: expiredId,
        organizationId: orgId,
        token: 'tok-design-kedaluwarsa',
        enabled: true,
        expiresAt: new Date(Date.now() - 1000),
      })
      .run();
    expect((await app.request('/public/design-share/tok-design-kedaluwarsa')).status).toBe(404);
    expect((await app.request('/public/design-share/tok-design-aktif/preview/1/2')).status).toBe(404);
  });

  test('rate-limit 30/60s per token+IP; log hanya status + nama endpoint', async () => {
    const originalInfo = console.info;
    const logs: string[] = [];
    console.info = (...args: unknown[]) => {
      logs.push(args.join(' '));
    };
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 31; i += 1) {
        const res = await app.request('/public/design-share/tok-rate-limit');
        statuses.push(res.status);
      }
      expect(statuses.filter((s) => s === 404)).toHaveLength(30);
      expect(statuses[30]).toBe(429);

      // Token lain / IP lain tetap dihitung terpisah.
      expect((await app.request('/public/design-share/tok-rate-limit-lain')).status).toBe(404);
      expect(
        (await app.request('/public/design-share/tok-rate-limit', {
          headers: { 'x-forwarded-for': '203.0.113.9' },
        })).status,
      ).toBe(404);
    } finally {
      console.info = originalInfo;
    }
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) {
      expect(line).toMatch(/^\[public-share\] endpoint=[a-z-]+ status=\d{3}$/);
      expect(line).not.toContain('tok-rate-limit');
    }
    expect(db.select().from(analyticsShares).where(eq(analyticsShares.token, 'tok-rate-limit')).all()).toEqual([]);
  });
});
