import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import {
  DataExportView,
  type DataExportViewProps,
} from '../pages/DataExportPage';
import { ApiError, setActiveOrgHeader } from './client';
import {
  DATA_EXPORT_HONEST_COPY,
  EXPORT_ERROR_GENERIC_COPY,
  jobKindLabel,
  jobStatusLabel,
  mapPortabilityError,
  normalizeExportJob,
  portabilityApi,
} from './org-portability';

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

const CHECKSUM = 'abcdef0123456789_SECRET_CHECKSUM_99999999';
const RAW_JOBS = [
  {
    id: 'job_secret',
    kind: 'export',
    status: 'completed',
    archiveSha256: CHECKSUM,
    expiresAt: '2027-06-01T09:00:00.000Z',
    error: null,
    createdAt: '2027-05-01T09:00:00.000Z',
    updatedAt: '2027-05-02T09:00:00.000Z',
    progress: { keyWrap: 'WRAPPED_SECRET_KEY' },
    spoolPath: '/private/spool/secret',
    archiveKeyCiphertext: 'CIPHERTEXT_SECRET',
    ownerId: 'owner_secret',
    organizationId: 'org_secret',
  },
  {
    id: 'job_fail',
    kind: 'full',
    status: 'failed',
    archiveSha256: null,
    expiresAt: '2027-06-02T09:00:00.000Z',
    error: 'internal error: /private/spool/secret keyWrap failed',
    createdAt: '2027-05-03T09:00:00.000Z',
    updatedAt: '2027-05-04T09:00:00.000Z',
  },
];

const jobs = RAW_JOBS.map(normalizeExportJob).filter((j): j is NonNullable<typeof j> => j !== null);

const viewProps: DataExportViewProps = {
  jobsStatus: 'ready', jobsError: null, onJobsRetry: () => {}, jobs,
  selectedJobId: 'job_secret', onSelectJob: () => {},
  detailStatus: 'ready', detailError: null, onDetailRetry: () => {}, detail: jobs[0]!,
};

const renderExport = (extra: Partial<DataExportViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><DataExportView {...viewProps} {...extra} /></MemoryRouter>);

describe('status job terpetakan manusiawi & tanpa hash/id internal tampil', () => {
  test('enum BE ke label kerja, hash tidak dirender utuh, error BE generik', () => {
    expect(jobStatusLabel('pending')).toBe('Menunggu');
    expect(jobStatusLabel('processing')).toBe('Sedang diproses');
    expect(jobStatusLabel('completed')).toBe('Selesai');
    expect(jobStatusLabel('failed')).toBe('Gagal');
    expect(jobStatusLabel('expired')).toBe('Kedaluwarsa');
    expect(jobStatusLabel('unknown_state')).toBe('Unknown State');
    expect(jobKindLabel('export')).toBe('Ekspor data organisasi');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]?.hasArchiveChecksum).toBe(true);
    expect(jobs[1]?.errorLabel).toBe(EXPORT_ERROR_GENERIC_COPY);

    const markup = renderExport();
    expect(markup).toContain(DATA_EXPORT_HONEST_COPY);
    expect(markup).toContain('Selesai');
    expect(markup).toContain('Gagal');
    expect(markup).toContain('Sidik arsip tersedia');
    expect(markup).toContain(EXPORT_ERROR_GENERIC_COPY);
    for (const forbidden of [
      CHECKSUM, 'WRAPPED_SECRET_KEY', '/private/spool/secret', 'CIPHERTEXT_SECRET',
      'owner_secret', 'org_secret', 'archiveSha256', 'spoolPath', 'progress',
      'internal error', '>job_secret<',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
  });

  test('tidak ada tombol buat/download/hapus; 4 state terisolasi', () => {
    const markup = renderExport({ jobsStatus: 'empty', selectedJobId: null, detailStatus: 'empty' });
    expect(markup).toContain('Belum ada riwayat ekspor');
    for (const forbidden of ['Buat ekspor', 'Unduh', 'Hapus', 'POST', '/download']) {
      expect(markup).not.toContain(forbidden);
    }
    expect(renderExport({ jobsStatus: 'error', jobsError: 'Gagal', selectedJobId: null })).toContain('Gagal');
  });
});

describe('GET list/detail path persis & 403 berkonteks', () => {
  test('read-only GET tanpa mutasi', async () => {
    const l = stubFetch({ success: true, data: RAW_JOBS });
    const list = await portabilityApi.listJobs();
    expect(list).toHaveLength(2);
    expect(l[0]?.url).toBe('/api/org-portability/jobs');
    expect(l[0]?.init?.method).toBe('GET');
    expect(l[0]?.init?.body).toBeUndefined();

    const d = stubFetch({ success: true, data: RAW_JOBS[0] });
    const detail = await portabilityApi.getJob('job_secret');
    expect(detail?.kindLabel).toBe('Ekspor data organisasi');
    expect(d[0]?.url).toBe('/api/org-portability/jobs/job_secret');
    expect(d[0]?.init?.method).toBe('GET');
    expect(d[0]?.init?.body).toBeUndefined();
  });

  test('403 pemilik/izin pengelolaan organisasi dipetakan manusiawi', () => {
    const msg = mapPortabilityError(new ApiError('FORBIDDEN', 403), 'x');
    expect(msg).toContain('pemilik organisasi');
    expect(msg).toContain('izin pengelolaan organisasi');
    expect(msg).not.toContain('FORBIDDEN');
    expect(msg).not.toContain('organization:manage');
    expect(mapPortabilityError(new ApiError('NOT_AUTHENTICATED', 401), 'x')).toContain('Sesi Anda berakhir');
  });
});

describe('route & tautan data organisasi terdaftar', () => {
  test('/settings/data di ProtectedLayout dan ditautkan dari settings', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('settings/data') as { type: { name?: string } }).type.name).toBe('DataExportPage');
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/data"');
    const routeMap = await Bun.file(new URL('../app/route-map.ts', import.meta.url)).text();
    expect(routeMap).toContain("'/settings/data'");
  });
});
