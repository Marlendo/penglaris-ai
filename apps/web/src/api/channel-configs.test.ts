import { afterEach, describe, expect, test } from 'bun:test';
import { ApiError, CSRF_HEADER_NAME } from './client';
import {
  buildCreateConfigInput,
  channelConfigApi,
  mapConfigFieldError,
  normalizeConfigs,
  toConfigDisplay,
  validateCreateConfig,
  type ChannelConfig,
  type ChannelConfigDisplay,
} from './channel-configs';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
});

describe('konfigurasi channel org — metadata tanpa secret', () => {
  test('toConfigDisplay hanya menampilkan nama, status, dan indikator tersimpan', () => {
    const display = toConfigDisplay({
      id: 'cfg_secret_1',
      identifier: 'instagram-app',
      name: 'Aplikasi Instagram',
      enabled: true,
      hasClientId: true,
      hasClientSecret: true,
      // Pertahanan berlapis: sekali pun payload mengandung secret, normalizer membuangnya.
      clientId: 'plaintext-id',
      clientSecret: 'plaintext-secret',
    } as unknown as ChannelConfig);
    expect(display).toEqual({
      name: 'Aplikasi Instagram',
      statusText: 'Aktif',
      credentialText: 'ID klien tersimpan · Kunci rahasia tersimpan',
    });
    const serialized = JSON.stringify(display);
    expect(serialized).not.toContain('cfg_secret_1');
    expect(serialized).not.toContain('plaintext-secret');
    expect(serialized).not.toContain('plaintext-id');
    expect(toConfigDisplay({ id: 'cfg-2', identifier: 'x', name: 'X', enabled: false }).statusText).toBe(
      'Nonaktif',
    );
  });

  test('normalizeConfigs toleran envelope dan menolak bentuk rusak', () => {
    const raw = {
      id: 'cfg-1',
      identifier: 'x',
      name: 'Aplikasi X',
      enabled: false,
      hasClientId: false,
      hasClientSecret: false,
    };
    const expected: ChannelConfigDisplay[] = [
      {
        name: 'Aplikasi X',
        statusText: 'Nonaktif',
        credentialText: 'Belum ada kredensial tersimpan',
      },
    ];
    expect(normalizeConfigs({ success: true, data: { configs: [raw] } })).toEqual(expected);
    expect(normalizeConfigs({ configs: [raw] })).toEqual(expected);
    expect(normalizeConfigs([raw])).toEqual(expected);
    expect(normalizeConfigs({ success: false, code: 'UNAUTHORIZED' })).toEqual([]);
  });

  test('body create persis createConfigSchema BE', () => {
    const body = buildCreateConfigInput({
      identifier: ' instagram ',
      name: ' Aplikasi Instagram ',
      clientId: 'id-klien',
      clientSecret: 'kunci-rahasia',
      redirectUri: 'https://contoh.id/callback',
    });
    expect(body).toEqual({
      identifier: 'instagram',
      name: 'Aplikasi Instagram',
      clientId: 'id-klien',
      clientSecret: 'kunci-rahasia',
      redirectUri: 'https://contoh.id/callback',
    });
    expect(Object.keys(body).sort()).toEqual([
      'clientId',
      'clientSecret',
      'identifier',
      'name',
      'redirectUri',
    ]);
  });

  test('validasi per field', () => {
    const errors = validateCreateConfig({
      identifier: '',
      name: '',
      clientId: 'x'.repeat(4097),
      clientSecret: '',
      redirectUri: '',
    });
    expect(errors.identifier).toContain('wajib diisi');
    expect(errors.name).toContain('wajib diisi');
    expect(errors.clientId).toContain('4096');
  });

  test('channelConfigApi.create memakai POST /api/channels/config + CSRF', async () => {
    let captured: { url: string; init?: RequestInit } | undefined;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured = { url: String(url), init };
      return new Response(
        JSON.stringify({
          success: true,
          data: { config: { id: 'cfg-1', name: 'Aplikasi X', hasClientSecret: true } },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;

    await channelConfigApi.create(buildCreateConfigInput({
      identifier: 'x',
      name: 'Aplikasi X',
      clientId: 'id',
      clientSecret: 'secret',
      redirectUri: '',
    }));
    expect(captured?.url).toBe('/api/channels/config');
    expect(captured?.init?.method).toBe('POST');
    expect((captured?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect(mapConfigFieldError(new ApiError('CONFLICT', 409))).toEqual({
      identifier: expect.any(String),
    });
  });
});
