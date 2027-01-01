import { afterEach, describe, expect, test } from 'bun:test';
import { integrationApi, normalizeIntegrations, toIntegrationDisplay } from './integrations';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('normalizer channel untuk picker', () => {
  test('toIntegrationDisplay hanya memakai label manusiawi, bukan id/internalId', () => {
    const display = toIntegrationDisplay({
      id: 'int_secret_123',
      name: 'Instagram Bisnis',
      providerIdentifier: 'instagram',
    });
    expect(display.label).toBe('Instagram Bisnis');
    expect(display.label).not.toContain('int_secret_123');
    expect(toIntegrationDisplay({ id: 'int-2', providerIdentifier: 'x' }).label).toBe('x');
    expect(toIntegrationDisplay({ id: 'int-3' }).label).toBe('Channel');
  });

  test('toleran terhadap {integrations}, {data:{integrations}}, dan array', () => {
    const item = { id: 'int-1', name: 'Channel Satu' };
    expect(normalizeIntegrations({ success: true, data: { integrations: [item] } })).toEqual([
      { id: 'int-1', label: 'Channel Satu' },
    ]);
    expect(normalizeIntegrations({ integrations: [item] })).toEqual([
      { id: 'int-1', label: 'Channel Satu' },
    ]);
    expect(normalizeIntegrations([item])).toEqual([
      { id: 'int-1', label: 'Channel Satu' },
    ]);
    expect(normalizeIntegrations({ success: false, code: 'UNAUTHORIZED' })).toEqual([]);
    expect(normalizeIntegrations([{ name: 'Tanpa id' }])).toEqual([]);
  });
});

describe('integrationApi.list', () => {
  test('memanggil /api/integrations dengan kredensial dan mengembalikan label', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({
          success: true,
          data: { integrations: [{ id: 'int-1', name: 'Instagram', providerIdentifier: 'instagram' }] },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const result = await integrationApi.list();
    expect(result).toEqual([{ id: 'int-1', label: 'Instagram' }]);
    expect(calls[0]?.url).toBe('/api/integrations');
    expect(calls[0]?.init?.credentials).toBe('include');
  });

  test('envelope kosong menghasilkan daftar kosong', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ success: true, data: { integrations: [] } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    expect(await integrationApi.list()).toEqual([]);
  });
});
