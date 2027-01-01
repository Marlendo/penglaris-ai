import { afterEach, describe, expect, test } from 'bun:test';
import {
  apiRequest,
  ApiError,
  CSRF_HEADER_NAME,
  mapApiError,
} from './client';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
});

describe('pemetaan error API', () => {
  test('kode dipetakan ke pesan bahasa pengguna tanpa message mentah', () => {
    const mapped = mapApiError('INVALID_CREDENTIALS', 400);
    expect(mapped.message).toContain('Email atau kata sandi tidak sesuai');
    expect(mapped.field).toBe('password');
    expect(mapApiError('EMAIL_ALREADY_EXISTS', 409).field).toBe('email');
    expect(mapApiError('ACCOUNT_NOT_ACTIVATED', 403).kind).toBe('not-activated');
    expect(mapApiError('NETWORK_ERROR', 0).kind).toBe('network');
  });

  test('status tanpa kode dikenali dan fallback tidak bocor detail teknis', () => {
    expect(mapApiError(undefined, 401).kind).toBe('unauthorized');
    expect(mapApiError(undefined, 429).message).toContain('Terlalu banyak percobaan');
    const fallback = mapApiError('SOME_INTERNAL_CODE', 500);
    expect(fallback.message).not.toContain('SOME_INTERNAL_CODE');
    expect(fallback.message).not.toMatch(/stack|exception|\/api\b/i);
  });
});

describe('apiRequest envelope', () => {
  test('mengirim kredensial, /api, dan header CSRF saat mutasi', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init || {} });
      return new Response(
        JSON.stringify({ success: true, data: { user: { email: 'a@b.id' } }, requestId: 'r1' }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;
    const data = await apiRequest<{ user: { email: string } }>('/auth/login', {
      method: 'POST',
      body: { email: 'a@b.id', password: 'rahasia' },
    });
    expect(data.user.email).toBe('a@b.id');
    expect(calls[0]?.url).toBe('/api/auth/login');
    expect(calls[0]?.init.credentials).toBe('include');
    expect((calls[0]?.init.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
  });

  test('envelope gagal dilempar sebagai ApiError berpesan kerja', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_CREDENTIALS',
          message: 'bcrypt compare failed at /internal/path',
          requestId: 'r2',
        }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;

    try {
      await apiRequest('/auth/login', { method: 'POST', body: {} });
      throw new Error('seharusnya gagal');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).message).toContain('Email atau kata sandi tidak sesuai');
      expect((err as ApiError).message).not.toContain('bcrypt');
      expect((err as ApiError).message).not.toContain('/internal/path');
      expect((err as ApiError).code).toBe('INVALID_CREDENTIALS');
    }
  });

  test('kegagalan jaringan dipetakan ke pesan koneksi', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    await expect(apiRequest('/auth/me')).rejects.toThrow(
      'Tidak dapat terhubung ke layanan',
    );
  });
});
