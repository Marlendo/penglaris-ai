import { afterEach, describe, expect, test } from 'bun:test';
import { CSRF_HEADER_NAME, mapApiError } from './client';
import { normalizeOrganizations, orgApi, toOrgDisplay } from './organizations';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
});

describe('envelope organizations → tampilan tanpa id', () => {
  test('toOrgDisplay hanya menyimpan name dan slug', () => {
    const display = toOrgDisplay({
      id: 'org_secret_123',
      name: 'Tim Pemasaran',
      slug: 'tim-pemasaran',
    });
    expect(display).toEqual({ name: 'Tim Pemasaran', slug: 'tim-pemasaran' });
    expect(JSON.stringify(display)).not.toContain('org_secret_123');
    expect(toOrgDisplay({ id: 'org_secret_123', name: 'Tim A' })).toEqual({
      name: 'Tim A',
    });
  });

  test('normalizeOrganizations menolak bentuk bukan array dan membuang id', () => {
    const result = normalizeOrganizations({
      success: true,
      data: {
        organizations: [
          { id: 'id-1', name: 'Organisasi Satu' },
          { id: 'id-2', name: 'Organisasi Dua', slug: 'organisasi-dua' },
          { id: 'id-3' },
        ],
      },
    });
    expect(result).toEqual([
      { name: 'Organisasi Satu' },
      { name: 'Organisasi Dua', slug: 'organisasi-dua' },
    ]);
    expect(JSON.stringify(result)).not.toContain('id-1');
    expect(normalizeOrganizations({ statusCode: 500 })).toEqual([]);
  });
});

describe('orgApi', () => {
  test('list memanggil /api/organizations dengan kredensial', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({
          success: true,
          data: [{ id: 'org-1', name: 'Ruang Utama' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const orgs = await orgApi.list();
    expect(orgs).toEqual([{ name: 'Ruang Utama' }]);
    expect(calls[0]?.url).toBe('/api/organizations');
    expect(calls[0]?.init?.credentials).toBe('include');
  });

  test('create mengirim body {name} lewat /api/organizations', async () => {
    let captured: { url: string; init?: RequestInit } | undefined;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured = { url: String(url), init };
      return new Response(
        JSON.stringify({ success: true, data: { id: 'org-2', name: 'Tim Baru' } }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;
    await orgApi.create('Tim Baru');
    expect(captured?.url).toBe('/api/organizations');
    expect(captured?.init?.method).toBe('POST');
    expect(captured?.init?.body).toBe(JSON.stringify({ name: 'Tim Baru' }));
    expect((captured?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
  });
});

describe('pemetaan error organisasi', () => {
  test('error nama dipetakan ke field name tanpa pesan mentah', () => {
    const mapped = mapApiError('ORG_NAME_REQUIRED', 400);
    expect(mapped.field).toBe('name');
    expect(mapped.message).toContain('Nama organisasi wajib diisi');
    const fallback = mapApiError('ORG_INTERNAL_DB_ERROR', 500);
    expect(fallback.message).not.toContain('ORG_INTERNAL_DB_ERROR');
  });
});
