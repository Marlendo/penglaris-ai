import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import {
  StockBrowserView,
  type StockBrowserViewProps,
} from '../pages/StockBrowserPage';
import { ApiError, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  EMPTY_STOCK_FILTERS,
  STOCK_EMPTY_COPY,
  STOCK_UNAVAILABLE_COPY,
  STOCK_UNCONFIGURED_COPY,
  buildStockParams,
  mapStockError,
  normalizeStockCard,
  stockMediaApi,
} from './stock-media';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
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
  setActiveOrgHeader('org_internal');
  return calls;
}

const RAW_PHOTO = {
  id: 'ph_secret',
  url: 'https://images.example/photo-full.jpg?token=SECRET',
  thumbUrl: 'https://images.example/photo-thumb.jpg',
  description: 'Pemandangan pagi',
  author: 'Siti Foto',
  authorUrl: 'https://provider.example/users/siti',
  sourceUrl: 'https://provider.example/photos/ph_secret',
  source: 'unsplash',
  width: 4000,
  height: 3000,
  color: '#ffffff',
  downloadLocation: 'https://api.example/download?token=SECRET_DOWNLOAD',
  apiKey: 'SECRET_SERVER_KEY',
  attribution: { provider: 'Unsplash' },
};

const RAW_AUDIO = {
  id: 'au_secret',
  url: 'https://audio.example/track.mp3',
  downloadUrl: 'https://audio.example/track.mp3?token=SECRET_AUDIO',
  name: 'Lagu Santai',
  duration: 125,
  author: 'Seniman Audio',
  source: 'jamendo',
};

const photoCard = normalizeStockCard(RAW_PHOTO, 'photos')!;
const audioCard = normalizeStockCard(RAW_AUDIO, 'audio')!;

const baseProps: StockBrowserViewProps = {
  activeKind: 'photos',
  onSelectKind: () => {},
  filters: EMPTY_STOCK_FILTERS,
  onQueryChange: () => {},
  onOrientationChange: () => {},
  onColorChange: () => {},
  onSizeChange: () => {},
  onPageChange: () => {},
  search: {
    status: 'ready', cards: [photoCard], page: 2, totalPages: 5, error: null,
  },
  onRetry: () => {},
  relatedKind: null,
  relatedId: null,
  relatedStatus: 'empty',
  relatedCards: [],
  relatedError: null,
  onOpenRelated: () => {},
  onCloseRelated: () => {},
  onRetryRelated: () => {},
  folderOptions: [{ id: 'fld_1', name: 'Aset Media', fileCount: 0, childCount: 0 }],
  foldersStatus: 'ready', foldersError: null, onFoldersRetry: () => {},
  importTarget: null, importName: '', importFolderId: '',
  importBusy: false, importError: null, importSuccess: false,
  onStartImport: () => {}, onImportNameChange: () => {}, onImportFolderChange: () => {},
  onCancelImport: () => {}, onConfirmImport: () => {},
};

const renderStock = (extra: Partial<StockBrowserViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><StockBrowserView {...baseProps} {...extra} /></MemoryRouter>);

describe('mapping kartu tanpa field di luar whitelist', () => {
  test('hanya field whitelist yang masuk kartu; URL download/token tidak dirender', () => {
    expect(photoCard).toEqual({
      id: 'ph_secret',
      imageSrc: 'https://images.example/photo-thumb.jpg',
      audioSrc: null,
      importUrl: 'https://images.example/photo-full.jpg?token=SECRET',
      importSource: 'unsplash',
      defaultName: 'Pemandangan pagi',
      title: 'Pemandangan pagi',
      credit: 'Siti Foto',
      license: null,
      attributionLabel: 'Sumber: Unsplash',
      duration: null,
      hasRelated: true,
    });
    expect(audioCard.imageSrc).toBeNull();
    expect(audioCard.audioSrc).toBe('https://audio.example/track.mp3');
    expect(audioCard.title).toBe('Lagu Santai');
    expect(audioCard.hasRelated).toBe(false);
    expect(JSON.stringify([photoCard, audioCard])).not.toContain('SECRET_DOWNLOAD');
    expect(JSON.stringify([photoCard, audioCard])).not.toContain('SECRET_AUDIO');
    expect(JSON.stringify([photoCard, audioCard])).not.toContain('SECRET_SERVER_KEY');

    const markup = renderStock();
    expect(markup).toContain('src="https://images.example/photo-thumb.jpg"');
    expect(markup).toContain('Pemandangan pagi');
    expect(markup).toContain('Siti Foto');
    expect(markup).toContain('Sumber: Unsplash');
    expect(markup).toContain('Halaman 2 dari 5');
    expect(markup).toContain('Lihat hasil terkait');
    expect(markup).toContain('Impor ke pustaka');
    for (const forbidden of [
      'SECRET', 'downloadLocation', 'apiKey', 'authorUrl', 'sourceUrl',
      'downloadUrl', 'photo-full.jpg', '>ph_secret<', 'Unduh', 'Simpan',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
  });

  test('audio memakai pemutar native tanpa klaim unduh', () => {
    const markup = renderStock({
      activeKind: 'audio',
      search: { status: 'ready', cards: [audioCard], page: 1, totalPages: 1, error: null },
    });
    expect(markup).toContain('<audio');
    expect(markup).toContain('src="https://audio.example/track.mp3"');
    expect(markup).toContain('125 detik');
    expect(markup).not.toContain('Unduh');
    expect(markup).not.toContain('SECRET_AUDIO');
  });
});

describe('configured=false & 4 state per tab', () => {
  test('belum dikonfigurasi → pesan jujur tanpa form pencarian', () => {
    const markup = renderStock({
      search: { status: 'unconfigured', cards: [], page: 1, totalPages: 0, error: null },
    });
    expect(markup).toContain(STOCK_UNCONFIGURED_COPY);
    expect(markup).not.toContain('id="stock-query"');
    expect(markup).not.toContain('Cari foto');
  });

  test('empty/error/loading terisolasi & tidak ada tombol mutasi', () => {
    const empty = renderStock({ search: { status: 'empty', cards: [], page: 1, totalPages: 0, error: null } });
    expect(empty).toContain(STOCK_EMPTY_COPY);
    const err = renderStock({ search: { status: 'error', cards: [], page: 1, totalPages: 0, error: STOCK_UNAVAILABLE_COPY } });
    expect(err).toContain(STOCK_UNAVAILABLE_COPY);
    expect(err).toContain('Coba lagi');
    for (const forbidden of ['Buat', 'Unduh', 'Impor', 'Simpan', 'Favorit']) {
      expect(err).not.toContain(forbidden);
    }
  });
});

describe('param query persis schema per jenis', () => {
  const filters = {
    query: 'alam', page: 3, orientation: 'portrait' as const,
    color: 'blue' as const, size: 'large' as const,
  };
  const parseParams = (raw: string) => new URLSearchParams(raw);

  test('photos & vectors menerima orientation+color, bukan size', () => {
    expect([...parseParams(buildStockParams('photos', filters)).entries()]).toEqual([
      ['query', 'alam'], ['page', '3'], ['orientation', 'portrait'], ['color', 'blue'],
    ]);
    expect([...parseParams(buildStockParams('vectors', filters)).entries()]).toEqual([
      ['query', 'alam'], ['page', '3'], ['orientation', 'portrait'], ['color', 'blue'],
    ]);
  });

  test('videos menerima orientation+size, bukan color', () => {
    expect([...parseParams(buildStockParams('videos', filters)).entries()]).toEqual([
      ['query', 'alam'], ['page', '3'], ['orientation', 'portrait'], ['size', 'large'],
    ]);
  });

  test('stickers/icons/audio hanya query+page; nilai tidak valid dibuang', () => {
    for (const kind of ['stickers', 'icons', 'audio'] as const) {
      expect([...parseParams(buildStockParams(kind, filters)).entries()]).toEqual([
        ['query', 'alam'], ['page', '3'],
      ]);
    }
    expect(buildStockParams('photos', {
      ...filters, query: 'x'.repeat(300), orientation: 'invalid' as never,
      color: 'invalid' as never, page: 0,
    })).toBe(`query=${'x'.repeat(200)}&page=1`);
  });
});

describe('pagination totalPages, related & pemetaan error', () => {
  test('search & related GET path persis; error field BE dipetakan generik', async () => {
    const c = stubFetch({ success: true, data: { results: [RAW_PHOTO], page: 2, totalPages: 7, configured: true } });
    const result = await stockMediaApi.search('photos', { ...EMPTY_STOCK_FILTERS, query: 'alam', page: 2 });
    expect(c[0]?.url).toBe('/api/media/stock/photos?query=alam&page=2');
    expect(c[0]?.init?.method).toBe('GET');
    expect((c[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
    expect(result.totalPages).toBe(7);
    expect(result.page).toBe(2);
    expect(result.status).toBe('ready');

    const r = stubFetch({ success: true, data: [RAW_PHOTO] });
    const related = await stockMediaApi.related('photos', 'ph_secret');
    expect(r[0]?.url).toBe('/api/media/stock/photos/ph_secret/related');
    expect(related).toHaveLength(1);

    const v = stubFetch({ success: true, data: [RAW_AUDIO] });
    await stockMediaApi.related('videos', 'vid_1');
    expect(v[0]?.url).toBe('/api/media/stock/videos/vid_1/related');

    stubFetch({ success: true, data: { results: [], page: 1, totalPages: 0, configured: true, error: 'internal safeFetch cause /secret' } });
    const failed = await stockMediaApi.search('audio', EMPTY_STOCK_FILTERS);
    expect(failed.status).toBe('error');
    expect(failed.error).toBe(STOCK_UNAVAILABLE_COPY);
  });

  test('402, 403, 502 & 401 manusiawi tanpa kode mentah', () => {
    expect(mapStockError(new ApiError('PAYMENT_REQUIRED', 402))).toContain('Langganan aktif');
    expect(mapStockError(new ApiError('FORBIDDEN', 403))).toContain('izin');
    expect(mapStockError(new ApiError('INTERNAL_ERROR', 502))).toBe(STOCK_UNAVAILABLE_COPY);
    expect(mapStockError(new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    for (const code of ['PAYMENT_REQUIRED', 'FORBIDDEN', 'INTERNAL_ERROR', 'NOT_AUTHENTICATED']) {
      expect(mapStockError(new ApiError(code, 402))).not.toContain(code);
    }
  });
});

describe('route & penempatan berdasar route-map', () => {
  test('/media/stock + 6 alias route-map terdaftar dan ditautkan dari /media', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('media/stock') as { type: { name?: string } }).type.name).toBe('StockBrowserPage');
    for (const legacy of ['media/stock-photos', 'media/stock-videos', 'media/stock-vectors', 'media/stock-stickers', 'media/stock-icons', 'media/stock-audio']) {
      expect(byPath.has(legacy)).toBe(true);
    }
    const media = await Bun.file(new URL('../pages/MediaPage.tsx', import.meta.url)).text();
    expect(media).toContain('to="/media/stock"');
    const routeMap = await Bun.file(new URL('../app/route-map.ts', import.meta.url)).text();
    for (const legacy of ['/media/stock-photos', '/media/stock-videos', '/media/stock-vectors', '/media/stock-stickers', '/media/stock-icons', '/media/stock-audio']) {
      expect(routeMap).toContain(`'${legacy}'`);
    }
  });
});
