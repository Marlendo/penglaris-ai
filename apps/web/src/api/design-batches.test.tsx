import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import {
  DesignBatchesPanelView,
  type DesignBatchesPanelViewProps,
} from '../components/design-batches/DesignBatchesPanel';
import { ApiError, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  DESIGN_BATCHES_HONEST_COPY,
  designBatchesApi,
  mapDesignBatchError,
  normalizeBatchCard,
  normalizeBatchDetail,
} from './design-batches';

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

const RAW_BATCH = {
  id: 'bat_secret',
  name: 'Kampanye Musim Panas',
  sourceName: 'Template Liburan',
  count: 2,
  previewUrl: '/files/file_secret/content',
  createdAt: '2027-05-01T09:00:00.000Z',
  updatedAt: '2027-05-02T09:00:00.000Z',
  mode: 'image',
  organizationId: 'org_secret',
  createdById: 'usr_secret',
  jobId: 'job_secret',
  doc: { secret: 'DOC_SECRET' },
};

const RAW_DETAIL = {
  ...RAW_BATCH,
  designs: [
    {
      id: 'dsn_secret',
      name: 'Desain Pertama',
      updatedAt: '2027-05-01T10:00:00.000Z',
      previewUrl: '/files/file_dsn/content',
      mode: 'image',
      previewDataUrl: 'data:image/png;base64,SECRET_DATA_URL',
    },
  ],
};

const batch = normalizeBatchCard(RAW_BATCH)!;
const detail = normalizeBatchDetail(RAW_DETAIL)!;

const viewProps: DesignBatchesPanelViewProps = {
  status: 'ready', error: null, onRetry: () => {},
  batches: [batch], total: 14, page: 1, limit: 12, onPageChange: () => {},
  selectedBatchId: 'bat_secret', onSelectBatch: () => {}, onCloseDetail: () => {},
  detailStatus: 'ready', detail, detailError: null, onDetailRetry: () => {},
};

const renderPanel = (extra: Partial<DesignBatchesPanelViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><DesignBatchesPanelView {...viewProps} {...extra} /></MemoryRouter>);

describe('mapping kartu tanpa id tampil selain href & previewUrl bukan teks path', () => {
  test('whitelist BE: path hanya src proksi, id hanya href detail desain', () => {
    expect(batch).toEqual({
      id: 'bat_secret',
      name: 'Kampanye Musim Panas',
      sourceName: 'Template Liburan',
      count: 2,
      previewSrc: '/api/files/file_secret/content',
      updatedAtLabel: expect.any(String),
    });
    expect(detail.designs).toHaveLength(1);
    expect(detail.designs[0]?.previewSrc).toBe('/api/files/file_dsn/content');
    expect(JSON.stringify([batch, detail])).not.toContain('SECRET');
    expect(JSON.stringify([batch, detail])).not.toContain('org_secret');
    expect(JSON.stringify([batch, detail])).not.toContain('usr_secret');
    expect(JSON.stringify([batch, detail])).not.toContain('job_secret');

    const markup = renderPanel();
    expect(markup).toContain(DESIGN_BATCHES_HONEST_COPY);
    expect(markup).toContain('Kampanye Musim Panas');
    expect(markup).toContain('Sumber: Template Liburan');
    expect(markup).toContain('2 desain');
    expect(markup).toContain('src="/api/files/file_secret/content"');
    expect(markup).toContain('src="/api/files/file_dsn/content"');
    expect(markup).toContain('href="/media/designer/view?designId=dsn_secret"');
    for (const forbidden of [
      'bat_secret', '>dsn_secret<', '>/files/file_secret/content<', '>/files/file_dsn/content<',
      'org_secret', 'usr_secret', 'job_secret', 'DOC_SECRET', 'SECRET_DATA_URL',
      'previewUrl', 'previewDataUrl',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
  });

  test('detail kosong tampil jujur', () => {
    const emptyDetail = { ...detail, designs: [] };
    const markup = renderPanel({ detail: emptyDetail });
    expect(markup).toContain('Batch ini belum memiliki desain aktif.');
    expect(markup).not.toContain('designId=');
  });
});

describe('pagination BE & read-only total', () => {
  test('total/page/limit dari BE; tanpa tombol buat/render/ekspor/ulang', () => {
    const markup = renderPanel();
    expect(markup).toContain('Halaman 1 dari 2 · 14 batch');
    const buttons = [...markup.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1] || '');
    expect(buttons.some((b) => b.includes('Lihat detail'))).toBe(true);
    expect(buttons.some((b) => b.includes('Tutup'))).toBe(true);
    expect(buttons.some((b) => b.includes('Berikutnya'))).toBe(true);
    expect(buttons.some((b) => b.includes('Sebelumnya'))).toBe(true);
    for (const forbidden of ['Buat', 'Render', 'Ekspor', 'Ulang', 'Jalankan', 'Hapus']) {
      expect(markup).not.toMatch(new RegExp(`<button[^>]*>[^<]*${forbidden}`));
    }
  });

  test('4 state terisolasi antara daftar dan detail', () => {
    const markup = renderPanel({ status: 'empty', batches: [], selectedBatchId: null, detailStatus: 'empty' });
    expect(markup).toContain('Belum ada batch desain');
    expect(markup).not.toContain('Detail batch');
    const failed = renderPanel({ status: 'error', error: 'Gagal', detailStatus: 'error', detailError: 'Detail gagal' });
    expect(failed).toContain('Gagal');
    expect(failed).toContain('Detail gagal');
  });
});

describe('GET paths persis & 402/403 manusiawi', () => {
  test('list & detail GET', async () => {
    const l = stubFetch({ success: true, data: { batches: [RAW_BATCH], total: 14, page: 2, limit: 12 } });
    const list = await designBatchesApi.list(2, 12);
    expect(l[0]?.url).toBe('/api/media/designs/batches?page=2&limit=12');
    expect(l[0]?.init?.method).toBe('GET');
    expect((l[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
    expect(list).toEqual({ batches: [batch], total: 14, page: 2, limit: 12 });

    const d = stubFetch({ success: true, data: RAW_DETAIL });
    const result = await designBatchesApi.get('bat_secret');
    expect(d[0]?.url).toBe('/api/media/designs/batches/bat_secret');
    expect(d[0]?.init?.method).toBe('GET');
    expect(result?.designs[0]?.name).toBe('Desain Pertama');
  });

  test('402 langganan media & 403 izin media tanpa kode/kontrak internal', () => {
    const payment = mapDesignBatchError(new ApiError('PAYMENT_REQUIRED', 402), 'x');
    expect(payment).toContain('Langganan aktif');
    expect(payment).toContain('batch desain');
    expect(payment).not.toContain('PAYMENT_REQUIRED');
    const forbidden = mapDesignBatchError(new ApiError('FORBIDDEN', 403), 'x');
    expect(forbidden).toContain('izin');
    expect(forbidden).toContain('batch desain');
    expect(forbidden).not.toContain('FORBIDDEN');
    expect(forbidden).not.toContain('media:read');
    expect(mapDesignBatchError(new ApiError('NOT_AUTHENTICATED', 401), 'x')).toContain('Sesi Anda berakhir');
  });
});

describe('penempatan panel di area designer existing', () => {
  test('DesignerListPage memasang DesignBatchesPanel; route-map /media/designer ada', async () => {
    const designer = await Bun.file(new URL('../pages/DesignerListPage.tsx', import.meta.url)).text();
    expect(designer).toContain('<DesignBatchesPanel />');
    expect(designer).toContain('<DesignTemplatesPanel />');
    const routeMap = await Bun.file(new URL('../app/route-map.ts', import.meta.url)).text();
    expect(routeMap).toContain("'/media/designer'");
  });
});
