import { afterEach, describe, expect, test } from 'bun:test';
import { ApiError, CSRF_HEADER_NAME, mapApiError } from './client';
import {
  buildCreateIntegrationInput,
  integrationApi,
  makeInternalId,
  mapChannelFieldError,
  normalizeIntegrations,
  normalizeProviderCatalog,
  prettifyProviderIdentifier,
  providerCatalogApi,
  toIntegrationDisplay,
  validateCreateIntegration,
  type IntegrationDisplay,
} from './integrations';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
});

describe('normalizer channel BE 4c tanpa token/id tampil', () => {
  test('toIntegrationDisplay memakai name, fallback providerIdentifier dirapikan, status & token kerja', () => {
    const display = toIntegrationDisplay({
      id: 'int_secret_123',
      internalId: 'int_bisnis_abc',
      name: 'Instagram Bisnis',
      providerIdentifier: 'instagram',
      type: 'social',
      disabled: false,
      hasToken: true,
      hasRefreshToken: false,
    });
    expect(display.label).toBe('Instagram Bisnis');
    expect(display.statusText).toBe('Aktif');
    expect(display.tokenText).toBe('Token tersimpan');
    expect(`${display.label} ${display.statusText} ${display.tokenText}`).not.toContain(
      'int_secret_123',
    );
    expect(`${display.label} ${display.statusText} ${display.tokenText}`).not.toContain(
      'int_bisnis_abc',
    );

    const inactive = toIntegrationDisplay({
      id: 'int-2',
      providerIdentifier: 'custom_provider',
      disabled: true,
      hasToken: false,
    });
    expect(inactive.label).toBe('Custom Provider');
    expect(inactive.statusText).toBe('Nonaktif');
    expect(inactive.tokenText).toBe('Token belum tersimpan');
    expect(toIntegrationDisplay({ id: 'int-3' }).label).toBe('Channel');
    expect(prettifyProviderIdentifier('x')).toBe('X');
  });

  test('toleran terhadap {integrations}, {data:{integrations}}, dan array', () => {
    const item = { id: 'int-1', name: 'Channel Satu', disabled: false, hasToken: true };
    const expected: IntegrationDisplay[] = [
      { id: 'int-1', label: 'Channel Satu', statusText: 'Aktif', tokenText: 'Token tersimpan' },
    ];
    expect(normalizeIntegrations({ success: true, data: { integrations: [item] } })).toEqual(expected);
    expect(normalizeIntegrations({ integrations: [item] })).toEqual(expected);
    expect(normalizeIntegrations([item])).toEqual(expected);
    expect(normalizeIntegrations({ success: false, code: 'UNAUTHORIZED' })).toEqual([]);
    expect(normalizeIntegrations([{ name: 'Tanpa id' }])).toEqual([]);
  });
});

describe('body create integration persis BE 4c', () => {
  test('makeInternalId membuat slug nama + 8 karakter acak ≤128', () => {
    const generated = makeInternalId('Instagram Bisnis #1', 'a1b2c3d4');
    expect(generated).toBe('instagram-bisnis-1-a1b2c3d4');
    expect(makeInternalId('🎉', 'a1b2c3d4')).toBe('channel-a1b2c3d4');
    expect(makeInternalId('x'.repeat(200), 'a1b2c3d4').length).toBeLessThanOrEqual(128);
  });

  test('buildCreateIntegrationInput menghasilkan field strict yang dibutuhkan BE', () => {
    const body = buildCreateIntegrationInput(
      { name: '  Instagram Bisnis  ', providerIdentifier: ' instagram ', token: 'rahasia-token' },
      'instagram-bisnis-a1b2c3d4',
    );
    expect(body).toEqual({
      internalId: 'instagram-bisnis-a1b2c3d4',
      name: 'Instagram Bisnis',
      providerIdentifier: 'instagram',
      token: 'rahasia-token',
      type: 'social',
    });
    expect(Object.keys(body).sort()).toEqual([
      'internalId',
      'name',
      'providerIdentifier',
      'token',
      'type',
    ]);
  });

  test('validasi per field menolak nama, penyedia, atau token kosong', () => {
    const errors = validateCreateIntegration({ name: ' ', providerIdentifier: '', token: '' });
    expect(errors.name).toContain('wajib diisi');
    expect(errors.providerIdentifier).toContain('Pilih atau isi');
    expect(errors.token).toContain('wajib diisi');
  });

  test('integrationApi.create memakai POST /api/integrations + CSRF', async () => {
    let captured: { url: string; init?: RequestInit } | undefined;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured = { url: String(url), init };
      return new Response(
        JSON.stringify({ success: true, data: { integration: { id: 'int-1', name: 'Instagram', hasToken: true } } }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;

    await integrationApi.create({
      internalId: 'instagram-a1b2c3d4',
      name: 'Instagram',
      providerIdentifier: 'instagram',
      token: 'rahasia',
      type: 'social',
    });
    expect(captured?.url).toBe('/api/integrations');
    expect(captured?.init?.method).toBe('POST');
    expect(captured?.init?.credentials).toBe('include');
    expect((captured?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect(captured?.init?.body).not.toContain('int-1');
  });

  test('status 402 (billing) dan CONFLICT dipetakan ke pesan kerja manusiawi', () => {
    const payment = mapApiError('PAYMENT_REQUIRED', 402);
    expect(payment.message).toContain('Langganan aktif');
    expect(payment.message).not.toContain('PAYMENT_REQUIRED');
    expect(mapApiError(undefined, 402)).toEqual(payment);

    const conflict = new ApiError('CONFLICT', 409);
    expect(conflict.message).not.toContain('CONFLICT');
    expect(mapChannelFieldError(conflict)).toEqual({ name: conflict.message });
  });
});

describe('katalog penyedia read-only', () => {
  test('normalizeProviderCatalog hanya mengambil providerId aktif unik', () => {
    expect(
      normalizeProviderCatalog({
        success: true,
        data: {
          providers: [
            { providerId: 'x', domain: 'social', status: 'active' },
            { providerId: 'linkedin', domain: 'social', status: 'active' },
            { providerId: 'x', domain: 'social', status: 'active' },
            { providerId: 'retired-one', domain: 'social', status: 'retired' },
          ],
        },
      }),
    ).toEqual(['x', 'linkedin']);
  });

  test('providerCatalogApi.list memanggil ?domain=social', async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(
        JSON.stringify({ success: true, data: { providers: [{ providerId: 'x', status: 'active' }] } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    expect(await providerCatalogApi.list('social')).toEqual(['x']);
    expect(urls[0]).toBe('/api/providers/catalog?domain=social');
  });
});
