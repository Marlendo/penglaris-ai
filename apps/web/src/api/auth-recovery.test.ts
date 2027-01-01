import { afterEach, describe, expect, test } from 'bun:test';
import { CSRF_HEADER_NAME, type ApiError } from './client';
import {
  authRecoveryApi,
  FORGOT_GENERIC_NOTICE,
  mapRecoveryError,
  RESEND_ACTIVATION_GENERIC_NOTICE,
  validateEmailField,
} from './auth-recovery';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
});

describe('body auth recovery persis BE 4e', () => {
  test('forgot & resend-activation mengirim strict { email }', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ success: true, data: { success: true, message: 'Generik' } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;

    await authRecoveryApi.forgot('  Admin@Contoh.ID ');
    await authRecoveryApi.resendActivation('admin@contoh.id');

    expect(calls.map((c) => c.url)).toEqual(['/api/auth/forgot', '/api/auth/resend-activation']);
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ email: 'admin@contoh.id' }));
    expect(calls[1]?.init?.body).toBe(JSON.stringify({ email: 'admin@contoh.id' }));
    for (const call of calls) {
      expect((call.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });

  test('reset-password mengirim { token, password, repeatPassword }', async () => {
    let captured: { url: string; init?: RequestInit } | undefined;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured = { url: String(url), init };
      return new Response(
        JSON.stringify({ success: true, data: { success: true } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    await authRecoveryApi.resetPassword({
      token: 'token-dari-url',
      password: 'KataSandiBaru1',
      repeatPassword: 'KataSandiBaru1',
    });
    expect(captured?.url).toBe('/api/auth/reset-password');
    expect(captured?.init?.body).toBe(
      JSON.stringify({
        token: 'token-dari-url',
        password: 'KataSandiBaru1',
        repeatPassword: 'KataSandiBaru1',
      }),
    );
  });

  test('activate mengirim strict { code }', async () => {
    let captured: { url: string; init?: RequestInit } | undefined;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured = { url: String(url), init };
      return new Response(
        JSON.stringify({ success: true, data: { activated: true } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    await authRecoveryApi.activate('kode-aktivasi-123');
    expect(captured?.url).toBe('/api/auth/activate');
    expect(captured?.init?.body).toBe(JSON.stringify({ code: 'kode-aktivasi-123' }));
  });
});

describe('pemetaan error & copy generik', () => {
  test('token/kode kedaluwarsa atau palsu dipetakan jelas tanpa pesan backend mentah', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ success: false, code: 'VALIDATION_ERROR', message: 'Tautan asli rahasia' }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;

    let mapped: ApiError | null = null;
    try {
      await authRecoveryApi.resetPassword({ token: 'x', password: 'y', repeatPassword: 'y' });
    } catch (e) {
      mapped = mapRecoveryError(e, 'token');
    }
    expect(mapped?.code).toBe('AUTH_TOKEN_INVALID');
    expect(mapped?.message).toContain('tidak valid atau sudah kedaluwarsa');
    expect(mapped?.message).not.toContain('Tautan asli rahasia');
    expect(mapped?.message).not.toContain('VALIDATION_ERROR');
  });

  test('error email tetap dipetakan humans; copy generik tidak mengklaim email terkirim', () => {
    expect(validateEmailField('bukan-email')).toContain('valid');
    expect(validateEmailField('user@contoh.id')).toBeNull();
    expect(FORGOT_GENERIC_NOTICE).toContain('Jika akun memenuhi syarat');
    expect(RESEND_ACTIVATION_GENERIC_NOTICE).toContain('Jika akun memenuhi syarat');
    expect(`${FORGOT_GENERIC_NOTICE} ${RESEND_ACTIVATION_GENERIC_NOTICE}`).not.toMatch(
      /email (telah|berhasil) (dikirim|terkirim)/i,
    );
  });
});
