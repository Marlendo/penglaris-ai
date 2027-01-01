import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import {
  StockBrowserView,
  type StockBrowserViewProps,
} from '../pages/StockBrowserPage';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  STOCK_IMPORT_400_COPY,
  STOCK_IMPORT_402_COPY,
  STOCK_IMPORT_403_COPY,
  STOCK_IMPORT_502_COPY,
  STOCK_IMPORT_HONEST_COPY,
  buildStockImportBody,
  mapStockImportError,
  stockImportApi,
} from './stock-import';
import { normalizeStockCard, type StockKind, type StockSource } from './stock-media';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  setActiveOrgHeader(null);
});

function stubFetch(body: unknown, status = 201) {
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

const PHOTO_URL = 'https://images.unsplash.com/photo-full-abc?ixid=SECRET_SIGNED';
const photoCard = normalizeStockCard({
  id: 'ph_1',
  url: PHOTO_URL,
  thumbUrl: 'https://images.unsplash.com/thumb-small',
  description: 'Pemandangan pagi',
  author: 'Siti Foto',
  source: 'unsplash',
  downloadLocation: 'https://api.unsplash.com/photos/ph_1/download?token=SECRET_PING',
}, 'photos')!;

const noUrlCard = { ...photoCard, id: 'ph_no_url', importUrl: null, importSource: null };

const baseProps: StockBrowserViewProps = {
  activeKind: 'photos',
  onSelectKind: () => {},
  filters: { query: '', page: 1, orientation: '', color: '', size: '' },
  onQueryChange: () => {}, onOrientationChange: () => {}, onColorChange: () => {},
  onSizeChange: () => {}, onPageChange: () => {},
  search: { status: 'ready', cards: [photoCard], page: 1, totalPages: 1, error: null },
  onRetry: () => {},
  relatedKind: null, relatedId: null, relatedStatus: 'empty', relatedCards: [], relatedError: null,
  onOpenRelated: () => {}, onCloseRelated: () => {}, onRetryRelated: () => {},
  folderOptions: [{ id: 'fld_secret', name: 'Aset Media', fileCount: 0, childCount: 0 }],
  foldersStatus: 'ready', foldersError: null, onFoldersRetry: () => {},
  importTarget: null, importName: '', importFolderId: '',
  importBusy: false, importError: null, importSuccess: false,
  onStartImport: () => {}, onImportNameChange: () => {}, onImportFolderChange: () => {},
  onCancelImport: () => {}, onConfirmImport: () => {},
};

const renderStock = (extra: Partial<StockBrowserViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><StockBrowserView {...baseProps} {...extra} /></MemoryRouter>);

describe('body import persis BE & URL aset penuh', () => {
  test('source enum 6 & pemilihan field url (bukan thumbUrl) per jenis', () => {
    const expectations: Array<[StockKind, string, StockSource]> = [
      ['photos', 'https://images.unsplash.com/full', 'unsplash'],
      ['videos', 'https://videos.pexels.com/full.mp4', 'pexels'],
      ['vectors', 'https://cdn.pixabay.com/full.svg', 'pixabay'],
      ['stickers', 'https://media.giphy.com/full.gif', 'giphy'],
      ['icons', 'https://api.iconify.design/mdi/home.svg', 'iconify'],
      ['audio', 'https://audio.jamendo.com/track.mp3', 'jamendo'],
    ];
    for (const [kind, url, source] of expectations) {
      const card = normalizeStockCard({ id: `${kind}_1`, url, thumbUrl: 'https://cdn.example/thumb-small.png', source }, kind)!;
      expect(card.importUrl).toBe(url);
      expect(card.importSource).toBe(source);
    }
    expect(photoCard.importUrl).toBe(PHOTO_URL);
    expect(photoCard.defaultName).toBe('Pemandangan pagi');
  });

  test('POST /media/stock/import strict {url,source,name?,folderId?} & tanpa /download', async () => {
    const minimal = buildStockImportBody({ url: PHOTO_URL, source: 'unsplash' });
    expect(minimal).toEqual({ url: PHOTO_URL, source: 'unsplash' });
    const full = buildStockImportBody({
      url: PHOTO_URL, source: 'unsplash', name: '  Foto Pagi  ', folderId: 'fld_secret',
    });
    expect(full).toEqual({
      url: PHOTO_URL, source: 'unsplash', name: 'Foto Pagi', folderId: 'fld_secret',
    });
    expect(buildStockImportBody({ url: 'http://insecure.example/a.jpg', source: 'unsplash' })).toBeNull();
    expect(buildStockImportBody({ url: PHOTO_URL, source: 'unknown' as never })).toBeNull();
    expect(buildStockImportBody({ url: PHOTO_URL, source: 'unsplash', folderId: 'bad/id' })).toEqual({
      url: PHOTO_URL, source: 'unsplash',
    });

    const c = stubFetch({
      success: true,
      data: {
        source: 'unsplash',
        file: { id: 'file_secret', path: '/private/path/secret.jpg', contentUrl: '/api/files/file_secret/content' },
      },
    });
    const result = await stockImportApi.importOne(full!);
    expect(result).toEqual({ imported: true });
    expect(c).toHaveLength(1);
    expect(c[0]?.url).toBe('/api/media/stock/import');
    expect(c[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(c[0]?.init?.body))).toEqual(full);
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((c[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
    expect(c.every((call) => !call.url.includes('/media/stock/download'))).toBe(true);
    expect(JSON.stringify(result)).not.toContain('/private/path');
    const source = await Bun.file(new URL('../pages/StockBrowserPage.tsx', import.meta.url)).text();
    expect(source).not.toContain('stock/download');
  });
});

describe('dialog, sukses & tombol hanya pada kartu ber-URL', () => {
  test('tombol impor hanya bila kartu punya URL; dialog memuat nama & folder', () => {
    const markup = renderStock({
      search: { status: 'ready', cards: [photoCard, noUrlCard], page: 1, totalPages: 1, error: null },
      importTarget: photoCard,
      importName: 'Pemandangan pagi',
      importFolderId: 'fld_secret',
    });
    expect((markup.match(/>Impor ke pustaka<\/div>/g) || []).length).toBe(1);
    expect(markup).toContain(STOCK_IMPORT_HONEST_COPY);
    expect(markup).toContain('id="import-name"');
    expect(markup).toContain('value="Pemandangan pagi"');
    expect(markup).toContain('id="import-folder"');
    expect(markup).toContain('value="fld_secret"');
    expect(markup).toContain('Aset Media');
    expect(markup).not.toContain(PHOTO_URL);
    expect(markup).not.toContain('SECRET_PING');
    expect(markup).not.toContain('Unduh');
  });

  test('sukses menampilkan tautan pustaka tanpa path/URL internal', () => {
    const markup = renderStock({ importSuccess: true, importTarget: null });
    expect(markup).toContain('Aset berhasil disalin ke pustaka media organisasi.');
    expect(markup).toContain('href="/media"');
    expect(markup).toContain('Buka pustaka media');
    expect(markup).not.toContain('/private/path');
    expect(markup).not.toContain(PHOTO_URL);
  });
});

describe('error 400/402/403/502 manusiawi', () => {
  test('pemetaan aman tanpa detail BE, URL, atau kode internal', () => {
    expect(mapStockImportError(new ApiError('VALIDATION_ERROR', 400, 'URL aset tidak diizinkan untuk penyedia ini.')))
      .toBe(STOCK_IMPORT_400_COPY);
    expect(mapStockImportError(new ApiError('PAYMENT_REQUIRED', 402))).toBe(STOCK_IMPORT_402_COPY);
    expect(mapStockImportError(new ApiError('FORBIDDEN', 403))).toBe(STOCK_IMPORT_403_COPY);
    expect(mapStockImportError(new ApiError('INTERNAL_ERROR', 502))).toBe(STOCK_IMPORT_502_COPY);
    expect(mapStockImportError(new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    for (const msg of [
      STOCK_IMPORT_400_COPY, STOCK_IMPORT_402_COPY, STOCK_IMPORT_403_COPY, STOCK_IMPORT_502_COPY,
    ]) {
      expect(msg).not.toContain('VALIDATION_ERROR');
      expect(msg).not.toContain('PAYMENT_REQUIRED');
      expect(msg).not.toContain('FORBIDDEN');
      expect(msg).not.toContain('https://');
      expect(msg).not.toContain('media:create');
    }
    const markup = renderStock({ importTarget: photoCard, importError: STOCK_IMPORT_400_COPY });
    expect(markup).toContain(STOCK_IMPORT_400_COPY);
    expect(markup).not.toContain(PHOTO_URL);
  });
});
