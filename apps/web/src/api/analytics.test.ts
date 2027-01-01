import { afterEach, describe, expect, test } from 'bun:test';
import { ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  analyticsApi,
  analyticsRange,
  normalizeAlertRules,
  normalizeAnalytics,
  normalizePostAnalytics,
} from './analytics';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  setActiveOrgHeader(null);
});

describe('mapping analytics kosong jujur tanpa angka karangan (kontrak aktual 4i)', () => {
  test('empty:true menghasilkan hasData:false tanpa KPI/seri/channel', () => {
    const empty = {
      range: { from: '2027-04-01', to: '2027-04-30' },
      dataSource: 'snapshots',
      empty: true,
      kpis: [],
      series: {},
      byChannel: [],
    };
    const result = normalizeAnalytics({ summary: empty });
    expect(result.hasData).toBe(false);
    expect(result.kpis).toEqual([]);
    expect(result.series).toEqual([]);
    expect(result.channels).toEqual([]);
    expect(result.dataSourceLabel).toBe('Dari data tersimpan');
    expect(JSON.stringify(result)).not.toContain('snapshots');
    expect(normalizePostAnalytics({ analytics: { empty: true, metrics: [], series: {} } }).hasData).toBe(
      false,
    );
  });

  test('kpis/series/byChannel mengikuti field BE tanpa id internal', () => {
    const result = normalizeAnalytics({
      summary: {
        range: { from: '2027-04-01', to: '2027-04-30' },
        dataSource: 'snapshots',
        empty: false,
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
          { metric: 'avg_view_percentage', label: 'Average View Percentage', format: 'percent', total: 42.5 },
        ],
        series: { views: [{ date: '2027-04-01', value: 12 }, { date: '2027-04-02', value: 30 }] },
        byChannel: [
          {
            name: 'Instagram',
            identifier: '@brand_secret',
            kpis: [{ metric: 'views', label: 'Views', total: 40 }],
          },
        ],
      },
    });
    expect(result.hasData).toBe(true);
    expect(result.kpis.map((k) => k.label)).toEqual(['Tayangan', 'Rata-rata persentase tontonan']);
    expect(result.kpis[0]?.displayValue).toBe('1.234');
    expect(result.kpis[0]?.percentageChange).toBe(23.4);
    expect(result.kpis[1]?.displayValue).toBe('42,5%');
    expect(result.series).toHaveLength(2);
    expect(result.series[0]?.metricLabel).toBe('Tayangan');
    expect(result.channels).toEqual([{ name: 'Instagram', value: 40, metricLabel: 'Tayangan' }]);
    expect(JSON.stringify(result)).not.toContain('@brand_secret');
  });

  test('postDetail metrics & alert rules read-only tanpa id', () => {
    const post = normalizePostAnalytics({
      analytics: {
        dataSource: 'snapshots',
        empty: false,
        metrics: [
          {
            metric: 'likes',
            label: 'Likes',
            format: 'number',
            total: 9,
            latest: { date: '2027-04-30', value: 3 },
            snapshots: 2,
          },
        ],
        series: { likes: [{ date: '2027-04-30', value: 3 }] },
      },
    });
    expect(post.hasData).toBe(true);
    expect(post.metrics[0]?.label).toBe('Suka');
    expect(post.metrics[0]?.displayValue).toBe('9');

    const rules = normalizeAlertRules({
      alertRules: [
        {
          id: 'rule_secret',
          metric: 'views',
          label: 'Views',
          comparator: '>',
          threshold: 100,
          direction: 'above',
          enabled: true,
          channelName: 'Instagram',
        },
      ],
    });
    expect(rules).toEqual([
      { label: 'Tayangan', channelName: 'Instagram', threshold: 100, enabled: true },
    ]);
    expect(JSON.stringify(rules)).not.toContain('rule_secret');
  });
});

describe('endpoint canonical /analytics aktual 4i', () => {
  test('preset menghasilkan from < to; path summary/posts/alert-rules + X-Org-Id', async () => {
    const diffDays = Math.round(
      (new Date(`${analyticsRange(7).to}T00:00:00Z`).getTime() -
        new Date(`${analyticsRange(7).from}T00:00:00Z`).getTime()) /
        86400000,
    );
    expect(diffDays).toBe(6);

    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ success: true, data: { summary: { empty: true } } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    setActiveOrgHeader('org_internal');

    await analyticsApi.summary(30, 'int-1,int-2');
    await analyticsApi.post('p1', '2027-04-30');
    await analyticsApi.alertRules(true);

    expect(calls[0]?.url).toContain('/api/analytics/summary?from=');
    expect(calls[0]?.url).toContain('&integrations=int-1%2Cint-2');
    expect(calls[1]?.url).toBe('/api/analytics/posts/p1?date=2027-04-30');
    expect(calls[2]?.url).toBe('/api/analytics/alert-rules?enabled=true');
    for (const call of calls) {
      expect((call.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
    }
  });
});
