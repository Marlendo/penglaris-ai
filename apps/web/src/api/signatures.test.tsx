import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import {
  SignaturesView,
  type SignaturesViewProps,
} from '../pages/SignaturesPage';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  EMPTY_SIGNATURE_FORM,
  SIGNATURES_HONEST_COPY,
  buildSignatureBody,
  mapSignatureError,
  normalizeSignatures,
  signaturesApi,
  validateSignatureForm,
} from './signatures';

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

const RAW_SIGNATURES = [
  {
    id: 'sig_secret',
    name: 'Salam Hangat',
    content: '<b>Halo</b><script>alert(1)</script> terima kasih',
    autoAdd: true,
    channels: ['int_secret'],
    usageCount: 3,
    picture: { id: 'file_secret', path: '/server/secret/path.png' },
    createdAt: '2027-05-01T09:00:00.000Z',
    updatedAt: '2027-05-02T09:00:00.000Z',
    organizationId: 'org_secret',
    userId: 'user_secret',
  },
  {
    id: 'sig_anon',
    name: null,
    content: 'Tanda tangan tanpa nama',
    autoAdd: false,
    channels: [],
    usageCount: 0,
    picture: null,
    createdAt: '2027-05-01T09:00:00.000Z',
    updatedAt: '2027-05-02T09:00:00.000Z',
  },
];

const items = normalizeSignatures(RAW_SIGNATURES);

const viewProps: SignaturesViewProps = {
  listStatus: 'ready', listError: null, onListRetry: () => {}, signatures: items,
  defaultStatus: 'ready', defaultError: null, onDefaultRetry: () => {}, defaultSignature: items[0]!,
  autoStatus: 'ready', autoError: null, onAutoRetry: () => {}, autoSignatures: [items[0]!],
  channelOptions: [{ id: 'int_secret', label: 'Instagram', statusText: 'Aktif', tokenText: 'Token tersimpan' }],
  channelsStatus: 'ready',
  pictureOptions: [{ id: 'file_secret', label: 'Logo.png' }],
  picturesStatus: 'ready',
  form: EMPTY_SIGNATURE_FORM, errors: {}, busy: false,
  actionError: null, actionSuccess: null, editingId: null,
  onFormChange: () => {}, onStartEdit: () => {}, onCancelEdit: () => {}, onSave: () => {},
  confirmDeleteId: null, onConfirmDeleteChange: () => {}, onDelete: () => {},
};

const renderSignatures = (extra: Partial<SignaturesViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><SignaturesView {...viewProps} {...extra} /></MemoryRouter>);

describe('content signature dirender sebagai teks polos', () => {
  test('markup tidak mengandung elemen dari content dan tanpa organizationId/userId/path server', () => {
    expect(items).toHaveLength(2);
    expect(items[0]?.displayName).toBe('Salam Hangat');
    expect(items[1]?.displayName).toBe('Tanda tangan tanpa nama');
    const markup = renderSignatures({ confirmDeleteId: 'sig_secret' });
    expect(markup).toContain(SIGNATURES_HONEST_COPY);
    expect(markup).toContain('Otomatis ditambahkan');
    expect(markup).toContain('Dipakai 3 kali');
    expect(markup).toContain('Hapus tanda tangan Salam Hangat?');
    expect(markup).toContain('&lt;b&gt;Halo&lt;/b&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
    for (const forbidden of [
      '<b>Halo</b>', '<script>alert(1)</script>',
      'org_secret', 'user_secret', '/server/secret/path.png', '>file_secret<', '>int_secret<',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
  });

  test('copy jujur & 4 state section terisolasi', () => {
    const partial = renderSignatures({ defaultStatus: 'empty', channelsStatus: 'empty', picturesStatus: 'empty' });
    expect(partial).toContain('Belum ada tanda tangan yang ditandai otomatis.');
    expect(partial).toContain('Belum ada channel tersedia untuk dipilih');
    expect(partial).toContain('Belum ada gambar di pustaka media');
    expect(partial).toContain('Salam Hangat');
  });
});

describe('body POST/PUT signatures persis BE', () => {
  test('signatureSchema strict: {name?, content, autoAdd, channels?, pictureId?}', async () => {
    expect(validateSignatureForm(EMPTY_SIGNATURE_FORM).content).toContain('wajib');
    expect(validateSignatureForm({ ...EMPTY_SIGNATURE_FORM, content: 'x'.repeat(200_001) }).content).toContain('maksimal');

    const minimal = buildSignatureBody({ ...EMPTY_SIGNATURE_FORM, content: 'Salam', autoAdd: true });
    expect(minimal).toEqual({ content: 'Salam', autoAdd: true });
    const full = buildSignatureBody({
      name: 'Salam', content: 'Halo', autoAdd: false,
      channels: ['int_a'], pictureId: 'file_a',
    });
    expect(full).toEqual({
      name: 'Salam', content: 'Halo', autoAdd: false,
      channels: ['int_a'], pictureId: 'file_a',
    });

    const c = stubFetch({ success: true, data: { id: 'sig_new' } });
    await signaturesApi.create(full);
    expect(c[0]?.url).toBe('/api/signatures');
    expect(c[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(c[0]?.init?.body))).toEqual(full);
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((c[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');

    const u = stubFetch({ success: true, data: { id: 'sig_secret' } });
    await signaturesApi.update('sig_secret', minimal);
    expect(u[0]?.url).toBe('/api/signatures/sig_secret');
    expect(u[0]?.init?.method).toBe('PUT');
    expect(JSON.parse(String(u[0]?.init?.body))).toEqual(minimal);

    const d = stubFetch({ success: true, data: RAW_SIGNATURES[0] });
    await signaturesApi.remove('sig_secret');
    expect(d[0]?.url).toBe('/api/signatures/sig_secret');
    expect(d[0]?.init?.method).toBe('DELETE');
  });

  test('401 sesi dipetakan manusiawi tanpa kode internal', () => {
    const msg = mapSignatureError(new ApiError('NOT_AUTHENTICATED', 401), 'x');
    expect(msg).toContain('Sesi Anda berakhir');
    expect(msg).not.toContain('NOT_AUTHENTICATED');
  });
});

describe('route & tautan signatures terdaftar', () => {
  test('/settings/content/signatures di ProtectedLayout dan ditautkan dari settings', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('settings/content/signatures') as { type: { name?: string } }).type.name).toBe('SignaturesPage');
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/content/signatures"');
    const routeMap = await Bun.file(new URL('../app/route-map.ts', import.meta.url)).text();
    expect(routeMap).toContain("'/settings/content/signatures'");
  });
});
