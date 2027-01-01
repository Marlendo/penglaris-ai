import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { AutopostSettingsPage } from '../pages/AutopostSettingsPage';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  AUTOPOST_NOT_RUNNING_COPY,
  AUTOPOST_OPTION_LABELS,
  autopostApi,
  buildAutopostPayload,
  mapAutopostError,
  normalizeAutoposts,
  toAutopostDisplay,
  validateAutopostForm,
  validateAutopostUrl,
  type AutopostFormValues,
} from './autopost';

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

const VALID_FORM: AutopostFormValues = {
  title: 'Feed artikel',
  url: 'https://contoh.com/feed.xml',
  onSlot: true,
  syncLast: false,
  addPicture: true,
  generateContent: false,
  active: true,
  selectedChannelIds: ['int_1'],
};

const RAW_AUTOPOST = {
  id: 'post_secret',
  title: 'Feed artikel',
  url: 'https://contoh.com/feed.xml',
  content: 'teks internal',
  lastUrl: 'server_managed_last_url',
  onSlot: true,
  syncLast: false,
  active: true,
  addPicture: true,
  generateContent: false,
  integrations: [{ id: 'int_1' }],
  organizationId: 'org_secret',
  createdAt: '2027-05-01T09:00:00.000Z',
  updatedAt: '2027-05-02T09:00:00.000Z',
};

describe('mapping tanpa id internal tampil', () => {
  test('display membuang id, lastUrl, organizationId, content', () => {
    const items = normalizeAutoposts({ autoPosts: [RAW_AUTOPOST] });
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe('post_secret');
    const display = toAutopostDisplay(items[0]!, new Map([['int_1', 'Instagram Utama']]));
    expect(display).toEqual({
      title: 'Feed artikel',
      url: 'https://contoh.com/feed.xml',
      hostLabel: 'contoh.com',
      activeLabel: 'Aktif',
      channelLabels: ['Instagram Utama'],
      createdAtLabel: display.createdAtLabel,
    });
    const serialized = JSON.stringify(display);
    for (const forbidden of [
      'post_secret',
      'org_secret',
      'int_1',
      'server_managed_last_url',
      'lastUrl',
      'organizationId',
      'teks internal',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  test('envelope error → kosong', () => {
    expect(normalizeAutoposts({ success: false, code: 'FORBIDDEN' })).toEqual([]);
  });
});

describe('body create persis BE & validasi URL client', () => {
  test('POST berisi semua boolean wajib & integrations [{id}], tanpa lastUrl/content', () => {
    const body = buildAutopostPayload(VALID_FORM);
    expect(body).toEqual({
      title: 'Feed artikel',
      url: 'https://contoh.com/feed.xml',
      onSlot: true,
      syncLast: false,
      addPicture: true,
      generateContent: false,
      active: true,
      integrations: [{ id: 'int_1' }],
    });
    expect(Object.keys(body!)).not.toContain('lastUrl');
    expect(Object.keys(body!)).not.toContain('content');
    const { errors } = validateAutopostForm({ ...VALID_FORM, title: '', selectedChannelIds: [] });
    expect(errors.title).toContain('wajib');
    expect(errors.channels).toContain('minimal satu');
    expect(validateAutopostForm({ ...VALID_FORM, title: 'a'.repeat(201) }).errors.title).toContain('200');
  });

  test('validasi URL berbahaya ditolak client', () => {
    for (const bad of [
      'http://contoh.com/feed.xml',
      'javascript:alert(1)',
      'https://user:pass@contoh.com/feed.xml',
      'https://localhost/feed.xml',
      'https://127.0.0.1/feed.xml',
      'https://10.0.0.1/feed.xml',
      'https://192.168.1.1/feed.xml',
      'https://172.16.0.1/feed.xml',
      '',
    ]) {
      expect(validateAutopostUrl(bad)).toBeTruthy();
    }
    expect(validateAutopostUrl('https://contoh.com/feed.xml')).toBeNull();
  });

  test('POST/PATCH/active/DELETE memakai CSRF & X-Org-Id', async () => {
    const calls = stubFetch({ success: true, data: {} });
    await autopostApi.create(buildAutopostPayload(VALID_FORM)!);
    await autopostApi.patch('post_secret', buildAutopostPayload(VALID_FORM)!);
    await autopostApi.setActive('post_secret', false);
    await autopostApi.remove('post_secret');

    expect(calls.map((c) => c.url)).toEqual([
      '/api/autopost',
      '/api/autopost/post_secret',
      '/api/autopost/post_secret/active',
      '/api/autopost/post_secret',
    ]);
    expect(calls.map((c) => c.init?.method)).toEqual(['POST', 'PATCH', 'POST', 'DELETE']);
    expect(calls[2]?.init?.body).toBe(JSON.stringify({ active: false }));
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers[ORG_HEADER_NAME]).toBe('org_internal');
      expect(headers[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });

  test('402/403 dipetakan ke pesan langganan/izin manusiawi', () => {
    expect(mapAutopostError(new ApiError('PAYMENT_REQUIRED', 402), 'fallback')).toContain('Langganan');
    expect(mapAutopostError(new ApiError('FORBIDDEN', 403), 'fallback')).toContain('izin');
    expect(mapAutopostError(new ApiError('VALIDATION_ERROR', 400), 'fallback', 'url')).toContain('HTTPS');
  });
});

describe('banner jujur eksekusi belum berjalan selalu tampil', () => {
  test('tetap tampil walau fetch gagal; tanpa istilah internal', () => {
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const markup = renderToStaticMarkup(
      <MemoryRouter>
        <AutopostSettingsPage />
      </MemoryRouter>,
    );
    expect(markup).toContain(AUTOPOST_NOT_RUNNING_COPY);
    expect(markup).toContain('Otomatisasi feed belum berjalan');
    expect(markup).not.toContain('Inngest');
    expect(markup).not.toContain('akan terbit');
    expect(Object.values(AUTOPOST_OPTION_LABELS).every((label) => !label.includes('Inngest'))).toBe(true);
  });
});
