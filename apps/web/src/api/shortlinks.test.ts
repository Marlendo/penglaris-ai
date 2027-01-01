import { afterEach, describe, expect, test } from 'bun:test';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  buildShortlinkConfigPayload,
  mapShortlinkError,
  normalizeShortlinkConfigSummary,
  normalizeShortlinks,
  normalizeShortlinkSnapshots,
  shortlinksApi,
  toShortlinkDisplay,
  validateShortlinkUrl,
} from './shortlinks';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  setActiveOrgHeader(null);
});

function stubFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;
  setActiveOrgHeader('org_internal');
  return calls;
}

describe('mapping config & link tanpa secret internal selain shortUrl publik', () => {
  test('config metadata-only membuang id, fingerprint, version, secret', () => {
    const summary = normalizeShortlinkConfigSummary({
      active: {
        id: 'cfg_secret',
        identifier: 'bitly',
        version: 'v1',
        name: null,
        enabled: true,
        isActive: true,
        customDomain: 'singkat.contoh.id',
        accountFingerprint: 'fp_secret',
        hasCredentials: true,
        hasExtraConfig: true,
        credentials: 'v2:rahasia',
        extraConfig: 'v2:rahasia',
        createdAt: '2027-05-01T00:00:00.000Z',
        updatedAt: '2027-05-01T00:00:00.000Z',
      },
      configs: [],
    });
    expect(summary.active).toEqual({
      identifier: 'bitly',
      label: 'Bitly',
      enabled: true,
      isActive: true,
      customDomain: 'singkat.contoh.id',
      hasCredentials: true,
    });
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain('cfg_secret');
    expect(serialized).not.toContain('fp_secret');
    expect(serialized).not.toContain('v2:rahasia');
    expect(serialized).not.toContain('hasExtraConfig');
  });

  test('link display hanya shortUrl publik + originalUrl, tanpa id/provider/postId', () => {
    const items = normalizeShortlinks({
      shortLinks: [
        {
          id: 'link_secret',
          provider: 'bitly',
          providerVersion: 'v1',
          shortUrl: 'https://app.contoh.id/s/abcdef123456',
          originalUrl: 'https://contoh.com/artikel',
          providerLinkId: 'external_secret',
          postId: 'post_secret',
          createdAt: '2027-05-01T09:00:00.000Z',
          providerRegistered: false,
        },
      ],
    });
    expect(items).toHaveLength(1);
    // id tetap ada hanya pada record internal untuk path aksi.
    expect(items[0]?.id).toBe('link_secret');
    const display = toShortlinkDisplay(items[0]!);
    expect(display.shortUrl).toBe('https://app.contoh.id/s/abcdef123456');
    expect(display.providerRegistered).toBe(false);
    const serialized = JSON.stringify(display);
    expect(serialized).not.toContain('link_secret');
    expect(serialized).not.toContain('external_secret');
    expect(serialized).not.toContain('post_secret');
    expect(serialized).not.toContain('providerVersion');
  });

  test('snapshots whitelist tanggal & klik', () => {
    const snapshots = normalizeShortlinkSnapshots({
      snapshots: [
        { date: '2027-05-01', clicks: 3, shortLinkId: 'link_secret' },
        { date: '2027-05-02', clicks: 5 },
      ],
    });
    expect(snapshots).toEqual([
      { date: '2027-05-01', clicks: 3 },
      { date: '2027-05-02', clicks: 5 },
    ]);
  });
});

describe('body PUT config & POST link persis BE', () => {
  test('buildShortlinkConfigPayload hanya field diterima configSchema', () => {
    expect(
      buildShortlinkConfigPayload({
        apiKey: 'dummy-key',
        customDomain: 'singkat.contoh.id',
        name: 'Bitly Utama',
      }).body,
    ).toEqual({
      credentials: { apiKey: 'dummy-key' },
      customDomain: 'singkat.contoh.id',
      name: 'Bitly Utama',
    });
    expect(
      buildShortlinkConfigPayload({ apiKey: '', customDomain: '', name: '' }).errors.apiKey,
    ).toContain('Isi');
    expect(
      buildShortlinkConfigPayload({ apiKey: '', customDomain: 'http://bad.example', name: '' })
        .errors.customDomain,
    ).toContain('nama domain');
    expect(
      buildShortlinkConfigPayload({ apiKey: 'k'.repeat(2049), customDomain: '', name: '' })
        .errors.apiKey,
    ).toContain('2048');
  });

  test('validasi URL berbahaya ditolak client', () => {
    expect(validateShortlinkUrl('javascript:alert(1)')).toContain('http');
    expect(validateShortlinkUrl('data:text/html,<script>x</script>')).toContain('http');
    expect(validateShortlinkUrl('file:///etc/passwd')).toContain('http');
    expect(validateShortlinkUrl('https://user:pass@contoh.com')).toContain('kata sandi');
    expect(validateShortlinkUrl('')).toContain('wajib');
    expect(validateShortlinkUrl('https://contoh.com/' + 'a'.repeat(2048))).toContain('2048');
    expect(validateShortlinkUrl('https://contoh.com/artikel')).toBeNull();
  });

  test('PUT config, set-active, POST link, DELETE link memakai CSRF & X-Org-Id', async () => {
    const calls = stubFetch({ success: true, data: {} });
    await shortlinksApi.saveConfig('bitly', { credentials: { apiKey: 'dummy' } });
    await shortlinksApi.setActiveConfig('bitly');
    await shortlinksApi.createLink('https://contoh.com/artikel');
    await shortlinksApi.removeLink('link_secret');

    expect(calls.map((c) => c.url)).toEqual([
      '/api/settings/shortlinks/config/bitly',
      '/api/settings/shortlinks/config/bitly/set-active',
      '/api/shortlinks',
      '/api/shortlinks/link_secret',
    ]);
    expect(calls.map((c) => c.init?.method)).toEqual(['PUT', 'POST', 'POST', 'DELETE']);
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ credentials: { apiKey: 'dummy' } }));
    expect(calls[1]?.init?.body).toBe('{}');
    expect(calls[2]?.init?.body).toBe(JSON.stringify({ originalUrl: 'https://contoh.com/artikel' }));
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers[ORG_HEADER_NAME]).toBe('org_internal');
      expect(headers[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });

  test('403 dipetakan ke pesan izin tanpa kode mentah', () => {
    const message = mapShortlinkError(new ApiError('FORBIDDEN', 403), 'fallback');
    expect(message).toContain('izin');
    expect(message).not.toContain('FORBIDDEN');
  });
});
