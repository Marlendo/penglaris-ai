import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import {
  StudioCatalogView,
  type StudioCatalogViewProps,
} from '../pages/StudioCatalogPage';
import { ApiError } from './client';
import {
  EMPTY_STUDIO_FILTERS,
  STUDIO_CATALOG_HONEST_COPY,
  STUDIO_PARAMETERS_HONEST_COPY,
  buildCatalogParams,
  mapStudioCatalogError,
  normalizeStudioDetail,
  normalizeStudioSummary,
  studioCatalogApi,
} from './studio-catalog';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

function stubFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  return calls;
}

const RAW_STUDIO = {
  provider: 'azure',
  displayName: 'Studio Citra Azure',
  mediaCategories: ['text-to-image', 'image-slide'],
  credentials: { apiKey: 'SECRET_KEY' },
  tabs: [
    {
      key: 'text-to-image',
      operation: 'image',
      model: 'dall-e-3',
      fields: [
        { name: 'prompt', type: 'prompt', label: 'Karangan Label', required: true, default: 'Karangan Default' },
        { name: 'size', type: 'select', options: ['1024x1024'] },
      ],
    },
  ],
};

const summary = normalizeStudioSummary(RAW_STUDIO)!;
const detail = normalizeStudioDetail(RAW_STUDIO)!;

const viewProps: StudioCatalogViewProps = {
  filters: EMPTY_STUDIO_FILTERS,
  onFiltersChange: () => {},
  categoriesStatus: 'ready', categories: ['text-to-image', 'image-slide'], categoriesError: null, onCategoriesRetry: () => {},
  listStatus: 'ready', listError: null, onListRetry: () => {},
  studios: [summary], total: 34,
  selectedProvider: 'azure',
  detailStatus: 'ready', detail, detailError: null, onDetailRetry: () => {}, onCloseDetail: () => {},
};

const renderCatalog = (extra: Partial<StudioCatalogViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><StudioCatalogView {...viewProps} {...extra} /></MemoryRouter>);

describe('mapping kartu dari displayName BE tanpa provider mentah sebagai judul', () => {
  test('judul displayName, provider hanya href, kategori & jumlah tab dari BE', () => {
    expect(summary).toEqual({
      provider: 'azure',
      displayName: 'Studio Citra Azure',
      mediaCategories: ['text-to-image', 'image-slide'],
      tabCount: 1,
    });
    expect(JSON.stringify([summary, detail])).not.toContain('SECRET_KEY');
    expect(JSON.stringify([summary, detail])).not.toContain('Karangan');
    expect(detail.tabs[0]?.fields).toEqual([
      { name: 'prompt', type: 'prompt' },
      { name: 'size', type: 'select' },
    ]);

    const markup = renderCatalog();
    expect(markup).toContain(STUDIO_CATALOG_HONEST_COPY);
    expect(markup).toContain('Studio Citra Azure');
    expect(markup).toContain('1 tab');
    expect(markup).toContain('text-to-image');
    expect(markup).toContain('href="/media/ai-designer?studio=azure"');
    for (const forbidden of [
      '>azure<', 'SECRET_KEY', 'Karangan Label', 'Karangan Default',
      'options', 'required', 'credentials',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
  });
});

describe('filter query persis schema BE', () => {
  test('hanya query/category/operation yang diizinkan; operation selain video|image|audio dibuang', () => {
    expect(new URLSearchParams(buildCatalogParams({
      query: 'studio', category: 'text-to-image', operation: 'image',
    })).toString()).toBe('query=studio&category=text-to-image&operation=image');
    expect(buildCatalogParams(EMPTY_STUDIO_FILTERS)).toBe('');
    expect(buildCatalogParams({
      query: 'x'.repeat(200), category: 'y'.repeat(120), operation: 'pdf' as never,
    })).toBe(`query=${'x'.repeat(120)}&category=${'y'.repeat(80)}`);
  });

  test('GET list & detail path persis', async () => {
    const l = stubFetch({ success: true, data: { studios: [RAW_STUDIO], total: 34 } });
    const list = await studioCatalogApi.list({ query: 'citra', category: 'text-to-image', operation: 'image' });
    expect(l[0]?.url).toBe('/api/media/studios/catalog?query=citra&category=text-to-image&operation=image');
    expect(l[0]?.init?.method).toBe('GET');
    expect(list.studios).toHaveLength(1);
    expect(list.total).toBe(34);

    const d = stubFetch({ success: true, data: RAW_STUDIO });
    const result = await studioCatalogApi.get('azure');
    expect(d[0]?.url).toBe('/api/media/studios/catalog/azure');
    expect(result?.displayName).toBe('Studio Citra Azure');
  });
});

describe('detail tabs/fields {name,type} tanpa tombol generate', () => {
  test('tabel metadata polos & copy jujur; tidak ada tombol jalankan/generate/unggah', () => {
    const markup = renderCatalog();
    expect(markup).toContain(STUDIO_PARAMETERS_HONEST_COPY);
    expect(markup).toContain('text-to-image');
    expect(markup).toContain('dall-e-3');
    expect(markup).toContain('Nama parameter');
    expect(markup).toContain('prompt');
    expect(markup).toContain('Tipe');
    expect(markup).toContain('>prompt<');
    expect(markup).toContain('>select<');
    expect(markup).not.toContain('Karangan Label');
    expect(markup).not.toContain('Karangan Default');

    const buttons = [...markup.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1] || '');
    expect(buttons.some((b) => b.includes('Tutup'))).toBe(true);
    for (const forbidden of ['Generate', 'Jalankan', 'Unggah', 'Buat', 'Ekspor']) {
      expect(markup).not.toMatch(new RegExp(`<button[^>]*>[^<]*${forbidden}`));
    }
  });

  test('404 & 401 manusiawi; state katalog terisolasi', () => {
    expect(mapStudioCatalogError(new ApiError('NOT_FOUND', 404), 'x')).toContain('tidak ditemukan');
    expect(mapStudioCatalogError(new ApiError('NOT_AUTHENTICATED', 401), 'x')).toContain('Sesi Anda berakhir');
    expect(mapStudioCatalogError(new ApiError('NOT_FOUND', 404), 'x')).not.toContain('NOT_FOUND');
    const markup = renderCatalog({
      categoriesStatus: 'error', categoriesError: 'Kategori gagal',
      detailStatus: 'error', detailError: 'Studio tidak ditemukan di katalog ini.',
    });
    expect(markup).toContain('Kategori gagal');
    expect(markup).toContain('Studio tidak ditemukan di katalog ini.');
    expect(markup).toContain('Studio Citra Azure');
  });
});

describe('route /media/ai-designer berdasar route-map', () => {
  test('terdaftar di ProtectedLayout, ada di route-map, dan ditautkan dari /media', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('media/ai-designer') as { type: { name?: string } }).type.name).toBe('StudioCatalogPage');
    const routeMap = await Bun.file(new URL('../app/route-map.ts', import.meta.url)).text();
    expect(routeMap).toContain("'/media/ai-designer'");
    const media = await Bun.file(new URL('../pages/MediaPage.tsx', import.meta.url)).text();
    expect(media).toContain('to="/media/ai-designer"');
  });
});
