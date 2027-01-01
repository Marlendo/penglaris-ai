import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { RevealedKeyDialog } from '../components/settings/RevealedKeyDialog';
import { CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  apiKeysApi,
  clearRevealedKey,
  createRevealedKey,
  mapApiKeysError,
  normalizeApiKeys,
  toApiKeyDisplay,
  validateApiKeyForm,
} from './api-keys';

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

describe('mapping daftar kunci tanpa plaintext/hash', () => {
  test('list metadata membuang id/hashedKey/revokedAt, status tegas', () => {
    const items = normalizeApiKeys({
      apiKeys: [
        {
          id: 'key_secret',
          name: 'Integrasi CRM',
          prefix: 'pm_live_abcd',
          status: 'active',
          hashedKey: 'sha256_rahasia',
          plaintext: 'pm_live_should_never_appear',
          createdAt: '2027-05-01T09:00:00.000Z',
          updatedAt: '2027-05-01T09:00:00.000Z',
          lastUsedAt: null,
          expiresAt: null,
          revokedAt: null,
        },
        {
          id: 'key_2',
          name: 'Lama',
          prefix: 'pm_live_wxyz',
          status: 'revoked',
          createdAt: '2027-04-01T09:00:00.000Z',
          revokedAt: '2027-04-10T09:00:00.000Z',
        },
      ],
    });
    expect(items[0]?.id).toBe('key_secret');
    const display = toApiKeyDisplay(items[0]!);
    expect(display).toEqual({
      name: 'Integrasi CRM',
      prefix: 'pm_live_abcd',
      statusLabel: 'Aktif',
      createdAtLabel: display.createdAtLabel,
      lastUsedAtLabel: null,
      expiresAtLabel: null,
    });
    expect(toApiKeyDisplay(items[1]!).statusLabel).toBe('Dicabut');
    const serialized = JSON.stringify(items.map(toApiKeyDisplay));
    expect(serialized).not.toContain('key_secret');
    expect(serialized).not.toContain('sha256_rahasia');
    expect(serialized).not.toContain('pm_live_should_never_appear');
    expect(serialized).not.toContain('revokedAt');
  });

  test('validasi form nama & kedaluwarsa', () => {
    expect(validateApiKeyForm({ name: '', expiresAt: '' }).errors.name).toContain('wajib');
    expect(validateApiKeyForm({ name: 'a'.repeat(101), expiresAt: '' }).errors.name).toContain(
      '100',
    );
    expect(validateApiKeyForm({ name: 'Uji', expiresAt: '2020-01-01' }).errors.expiresAt).toContain(
      'masa depan',
    );
    expect(validateApiKeyForm({ name: 'Uji', expiresAt: 'bukan-tanggal' }).errors.expiresAt).toContain(
      'valid',
    );
    expect(validateApiKeyForm({ name: 'Uji', expiresAt: '' }).payload).toEqual({ name: 'Uji' });
    expect(validateApiKeyForm({ name: 'Uji', expiresAt: '2099-01-01' }).payload).toEqual({
      name: 'Uji',
      expiresAt: '2099-01-01',
    });
  });
});

describe('plaintext kunci hanya sekali tampil & hilang setelah tutup dialog', () => {
  const PLAIN = 'pm_live_once_secret_value';

  test('createRevealedKey menangkap plaintext sekali, clearRevealedKey menghapus', () => {
    const revealed = createRevealedKey({
      plaintext: PLAIN,
      prefix: 'pm_live_onc',
      name: 'Integrasi',
    });
    expect(revealed).toEqual({
      plaintext: PLAIN,
      prefix: 'pm_live_onc',
      name: 'Integrasi',
    });
    expect(clearRevealedKey()).toBeNull();
    expect(createRevealedKey({ apiKey: null })).toBeNull();
  });

  test('dialog merender plaintext tepat satu kali bila ada, kosong setelah ditutup', () => {
    const revealed = createRevealedKey({
      plaintext: PLAIN,
      prefix: 'pm_live_onc',
      name: 'Integrasi',
    });
    const openMarkup = renderToStaticMarkup(
      <RevealedKeyDialog revealed={revealed} onClose={() => {}} />,
    );
    expect(openMarkup.split(PLAIN).length - 1).toBe(1);
    expect(openMarkup).toContain('tidak akan ditampilkan lagi');

    const closedMarkup = renderToStaticMarkup(
      <RevealedKeyDialog revealed={clearRevealedKey()} onClose={() => {}} />,
    );
    expect(closedMarkup).toBe('');
    expect(closedMarkup).not.toContain(PLAIN);
  });

  test('body POST create, rotate, DELETE revoke persis BE', async () => {
    const calls = stubFetch(
      { success: true, data: { apiKey: { plaintext: PLAIN, prefix: 'pm_live_onc', name: 'Uji' } } },
      201,
    );
    await apiKeysApi.create({ name: 'Uji', expiresAt: '2099-01-01' });
    await apiKeysApi.rotate('key_secret');
    await apiKeysApi.revoke('key_secret');

    expect(calls.map((c) => c.url)).toEqual([
      '/api/user/api-keys',
      '/api/user/api-keys/key_secret/rotate',
      '/api/user/api-keys/key_secret',
    ]);
    expect(calls.map((c) => c.init?.method)).toEqual(['POST', 'POST', 'DELETE']);
    expect(calls[0]?.init?.body).toBe(
      JSON.stringify({ name: 'Uji', expiresAt: '2099-01-01' }),
    );
    expect(calls[1]?.init?.body).toBe('{}');
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers[ORG_HEADER_NAME]).toBe('org_internal');
      expect(headers[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
    expect(mapApiKeysError(new Error('raw'), 'fallback')).toBe('fallback');
  });
});
