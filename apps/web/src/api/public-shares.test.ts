import { afterEach, describe, expect, test } from 'bun:test';
import { ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  normalizePublicAnalyticsReport,
  normalizePublicCampaignReport,
  normalizePublicDesignMetadata,
  publicShareApi,
  PUBLIC_SHARE_MESSAGES,
  PublicShareError,
} from './public-shares';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  setActiveOrgHeader(null);
});

describe('mapping ketiga laporan tanpa token/id tampil', () => {
  test('analytics whitelist: KPI, seri, channel tanpa token atau id internal', () => {
    const report = normalizePublicAnalyticsReport({
      range: { from: '2027-04-01', to: '2027-04-30' },
      kpis: [
        {
          metric: 'views',
          label: 'Views',
          format: 'number',
          total: 1234,
          previousTotal: 1000,
          percentageChange: 23.4,
          sparkline: [{ date: '2027-04-01', value: 12 }],
        },
      ],
      series: { views: [{ date: '2027-04-01', value: 12 }] },
      byChannel: [
        {
          name: 'Instagram',
          identifier: '@brand_secret',
          kpis: [{ metric: 'views', label: 'Views', total: 40 }],
        },
      ],
      token: 'token_rahasia',
      organizationId: 'org_secret',
    });
    expect(report.kpis[0]?.label).toBe('Tayangan');
    expect(report.kpis[0]?.displayValue).toBe('1.234');
    expect(report.series).toHaveLength(1);
    expect(report.byChannel[0]?.name).toBe('Instagram');
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('token_rahasia');
    expect(serialized).not.toContain('org_secret');
    expect(serialized).not.toContain('@brand_secret');
    expect(serialized).not.toContain('integrationId');
  });

  test('campaign whitelist: label state manusiawi, konten teks, tanpa id/state mentah', () => {
    const report = normalizePublicCampaignReport({
      campaign: {
        name: 'Peluncuran',
        color: '#ff0000',
        description: 'Kampanye <b>teks biasa</b>',
        startDate: '2027-05-01T00:00:00.000Z',
        endDate: '2027-05-20T00:00:00.000Z',
      },
      stateCounts: { DRAFT: 1, QUEUE: 2, PUBLISHED: 0 },
      itemCounts: { post: 3 },
      itemInventory: { post: [{ name: 'Rahasia', entityType: 'post' }] },
      engagement: { totalViews: 10 },
      goals: [],
      channelBreakdown: {},
      posts: [
        {
          title: 'Judul Uji',
          content: '<script>alert(1)</script> teks user',
          state: 'QUEUE',
          publishDate: '2027-05-05T10:00:00.000Z',
          lastViews: 5,
          lastLikes: 2,
          lastComments: 1,
          integration: { name: 'Channel A' },
        },
      ],
      shareToken: 'token_rahasia',
    });
    expect(report.name).toBe('Peluncuran');
    expect(report.description).toBe('Kampanye <b>teks biasa</b>');
    expect(report.stateSummary).toEqual([
      { label: 'Draf', count: 1 },
      { label: 'Terjadwal', count: 2 },
      { label: 'Terbit', count: 0 },
    ]);
    expect(report.posts[0]?.stateLabel).toBe('Terjadwal');
    expect(report.posts[0]?.content).toBe('<script>alert(1)</script> teks user');
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('token_rahasia');
    expect(serialized).not.toContain('QUEUE');
    expect(serialized).not.toContain('itemInventory');
    expect(serialized).not.toContain('lastViews');
  });

  test('design whitelist tanpa id/path/token/approvedBy', () => {
    const report = normalizePublicDesignMetadata({
      name: 'Poster Uji',
      width: 1080,
      height: 1080,
      updatedAt: '2027-05-01T09:00:00.000Z',
      expiresAt: '2027-06-01T09:00:00.000Z',
      commentsEnabled: true,
      approvedAt: '2027-05-02T09:00:00.000Z',
      approvedBy: 'user_secret',
      id: 'design_secret',
      token: 'token_rahasia',
      previewFileId: 'file_secret',
    });
    expect(report).not.toBeNull();
    expect(report?.name).toBe('Poster Uji');
    expect(report?.width).toBe(1080);
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('design_secret');
    expect(serialized).not.toContain('token_rahasia');
    expect(serialized).not.toContain('file_secret');
    expect(serialized).not.toContain('user_secret');
  });
});

describe('state 404/429 manusiawi & preview 404 jujur', () => {
  test('404 → NOT_FOUND, 429 → RATE_LIMITED tanpa token di pesan', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ success: false, code: 'NOT_FOUND', message: 'Tautan rahasia' }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;
    await expect(publicShareApi.report('analytics', 'token_rahasia')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ success: false, code: 'RATE_LIMITED', message: 'Tautan rahasia' }),
        { status: 429, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;
    await expect(publicShareApi.report('campaign', 'token_rahasia')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });

    expect(PUBLIC_SHARE_MESSAGES.NOT_FOUND).toContain('tidak ditemukan');
    expect(PUBLIC_SHARE_MESSAGES.RATE_LIMITED).toBe('Terlalu banyak permintaan. Coba lagi nanti.');
    expect(JSON.stringify(PUBLIC_SHARE_MESSAGES)).not.toContain('token_rahasia');
    expect(PublicShareError).toBeDefined();
  });

  test('preview 404 → null jujur; tanpa credentials & tanpa X-Org-Id', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(null, { status: 404 });
    }) as unknown as typeof fetch;
    setActiveOrgHeader('org_internal');

    const blob = await publicShareApi.designPreview('token_rahasia');
    expect(blob).toBeNull();
    expect(calls[0]?.url).toBe('/api/public/design-share/token_rahasia/preview');
    expect(calls[0]?.init?.credentials).toBe('omit');
    expect((calls[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBeUndefined();
  });
});
