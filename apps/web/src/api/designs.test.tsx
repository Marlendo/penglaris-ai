import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DesignPreview } from '../components/designs/DesignPreview';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  buildCreateDesignPayload,
  designPreviewSrc,
  designsApi,
  mapDesignError,
  normalizeDesign,
  normalizeDesignsList,
  normalizeDesignVersion,
  toDesignDisplay,
  toProxiedPreviewUrl,
  validateDesignForm,
  validateVersionName,
} from './designs';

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

const RAW_DESIGN = {
  id: 'design_secret',
  name: 'Poster Peluncuran',
  doc: { mode: 'image', layers: ['internal-document'] },
  width: 1080,
  height: 720,
  previewUrl: '/files/file_secret/content',
  previewDataUrl: null,
  hasPreview: true,
  campaignId: 'camp_secret',
  batchId: 'batch_secret',
  mode: 'image',
  organizationId: 'org_secret',
  createdById: 'user_secret',
  createdAt: '2027-05-01T09:00:00.000Z',
  updatedAt: '2027-05-02T09:00:00.000Z',
};

describe('mapping desain tanpa id/internal selain href aksi', () => {
  test('display membuang doc, campaignId, batchId, previewFileId & id internal', () => {
    const item = normalizeDesign(RAW_DESIGN);
    expect(item?.id).toBe('design_secret');
    const display = toDesignDisplay(item!);
    expect(display.dimensionsLabel).toBe('1080 × 720');
    expect(display.previewUrl).toBe('/api/files/file_secret/content');
    const serialized = JSON.stringify(display);
    for (const forbidden of [
      'design_secret',
      'org_secret',
      'user_secret',
      'camp_secret',
      'batch_secret',
      'layers',
      'doc',
      'campaignId',
      'batchId',
      'previewFileId',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
    // previewUrl memang berupa path berkas org-scoped, bukan field previewFileId.
    expect(JSON.parse(serialized).previewFileId).toBeUndefined();
  });

  test('previewUrl berprefiks /api hanya bila belum /api', () => {
    expect(toProxiedPreviewUrl('/files/abc/content')).toBe('/api/files/abc/content');
    expect(toProxiedPreviewUrl('/api/files/abc/content')).toBe('/api/files/abc/content');
    expect(toProxiedPreviewUrl('https://contoh.com/a.png')).toBe('https://contoh.com/a.png');
    expect(toProxiedPreviewUrl(null)).toBeNull();
    expect(designPreviewSrc(normalizeDesign(RAW_DESIGN)!)).toBe('/api/files/file_secret/content');
  });

  test('empty preview jujur: tidak ada <img> karangan', () => {
    const item = normalizeDesign({
      ...RAW_DESIGN,
      previewUrl: null,
      previewDataUrl: null,
      hasPreview: false,
    })!;
    expect(item.hasPreview).toBe(false);
    expect(designPreviewSrc(item)).toBeNull();
    const markup = renderToStaticMarkup(<DesignPreview src={null} name={item.name} />);
    expect(markup).toContain('Belum ada pratinjau');
    expect(markup).not.toContain('<img');
  });

  test('versi metadata tanpa doc/id', () => {
    const version = normalizeDesignVersion({
      id: 'version_secret',
      name: 'Sebelum revisi',
      auto: false,
      width: 1080,
      height: 1080,
      previewDataUrl: null,
      hasPreview: false,
      doc: { rahasia: true },
      createdAt: '2027-05-02T09:00:00.000Z',
    });
    expect(version?.name).toBe('Sebelum revisi');
    expect(version?.previewSrc).toBeNull();
    const serialized = JSON.stringify(version);
    expect(serialized).not.toContain('version_secret');
    expect(serialized).not.toContain('rahasia');
  });

  test('list normalizer memakai total dari BE', () => {
    const state = normalizeDesignsList({ designs: [RAW_DESIGN], total: 27, page: 2, limit: 12 });
    expect(state.total).toBe(27);
    expect(state.page).toBe(2);
    expect(state.items).toHaveLength(1);
  });
});

describe('body create persis BE & validasi per field', () => {
  test('create membawa doc object minimal {} tanpa field ekstra', () => {
    expect(buildCreateDesignPayload({ name: 'Poster', width: 1080, height: 720 })).toEqual({
      name: 'Poster',
      doc: {},
      width: 1080,
      height: 720,
    });
    expect(buildCreateDesignPayload({ name: 'Poster' })).toEqual({ name: 'Poster', doc: {} });
    expect(Object.keys(buildCreateDesignPayload({ name: 'Poster' }))).not.toContain('campaignId');
    expect(Object.keys(buildCreateDesignPayload({ name: 'Poster' }))).not.toContain('previewFileId');
  });

  test('validasi nama 1..200 & dimensi integer 1..20000 per field', () => {
    expect(validateDesignForm({ name: '', width: '', height: '' }).errors.name).toContain('wajib');
    expect(validateDesignForm({ name: 'a'.repeat(201), width: '', height: '' }).errors.name).toContain('200');
    expect(validateDesignForm({ name: 'A', width: '0', height: '' }).errors.width).toContain('1');
    expect(validateDesignForm({ name: 'A', width: '20001', height: '' }).errors.width).toContain('20000');
    expect(validateDesignForm({ name: 'A', width: '10.5', height: '' }).errors.width).toContain('bulat');
    expect(validateDesignForm({ name: 'A', width: '1080', height: '' }).payload).toEqual({
      name: 'A',
      width: 1080,
    });
    expect(validateVersionName('x'.repeat(201))).toContain('200');
    expect(validateVersionName('')).toBeNull();
  });

  test('URL list/create/patch/delete/versions memakai CSRF & X-Org-Id', async () => {
    const calls = stubFetch({ success: true, data: { design: { id: 'd1' } } });
    await designsApi.list({ page: 2, limit: 12, query: 'Poster', sort: 'updated' });
    await designsApi.create({ name: 'Poster', doc: {}, width: 1080 });
    await designsApi.patch('d1', { name: 'Poster ubah' });
    await designsApi.createVersion('d1', 'Versi satu');
    await designsApi.createVersion('d1');
    await designsApi.listVersions('d1');
    await designsApi.remove('d1');

    expect(calls.map((c) => c.url)).toEqual([
      '/api/media/designs?page=2&limit=12&sort=updated&query=Poster',
      '/api/media/designs',
      '/api/media/designs/d1',
      '/api/media/designs/d1/versions',
      '/api/media/designs/d1/versions',
      '/api/media/designs/d1/versions',
      '/api/media/designs/d1',
    ]);
    expect(calls.map((c) => c.init?.method)).toEqual([
      'GET', 'POST', 'PATCH', 'POST', 'POST', 'GET', 'DELETE',
    ]);
    expect(calls[1]?.init?.body).toBe(
      JSON.stringify({ name: 'Poster', doc: {}, width: 1080 }),
    );
    expect(calls[2]?.init?.body).toBe(JSON.stringify({ name: 'Poster ubah' }));
    expect(calls[3]?.init?.body).toBe(JSON.stringify({ name: 'Versi satu' }));
    expect(calls[4]?.init?.body).toBe('{}');
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers[ORG_HEADER_NAME]).toBe('org_internal');
      if (call.init?.method !== 'GET') expect(headers[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });

  test('402/403 dipetakan ke pesan langganan/izin manusiawi', () => {
    expect(mapDesignError(new ApiError('PAYMENT_REQUIRED', 402), 'fallback')).toContain('Langganan');
    expect(mapDesignError(new ApiError('FORBIDDEN', 403), 'fallback')).toContain('izin');
    expect(mapDesignError(new ApiError('PAYMENT_REQUIRED', 402), 'fallback')).not.toContain('PAYMENT_REQUIRED');
  });
});
