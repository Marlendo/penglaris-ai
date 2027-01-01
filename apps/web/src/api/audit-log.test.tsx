import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { AuditLogContent, StorageAuditPage } from '../pages/StorageAuditPage';
import { ApiError, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  AUDIT_PAGE_LIMIT,
  AUDIT_UNKNOWN_ACTION,
  auditLogApi,
  auditPagination,
  mapAuditError,
  normalizeAuditLog,
  normalizeAuditLogPage,
  type AuditLogPage,
} from './audit-log';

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

const RAW_LOG = {
  id: 'audit_secret',
  action: 'storage.create',
  entity: 'file',
  entityId: 'entity_secret',
  entityName: 'Laporan.pdf',
  userId: 'user_secret',
  details: 'rahasia internal',
  createdAt: '2027-05-01T09:00:00.000Z',
};

const renderContent = (props: {
  status: 'loading' | 'empty' | 'error' | 'ready';
  page?: AuditLogPage | null;
  error?: ApiError | null;
  pageIndex?: number;
}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <AuditLogContent
        status={props.status}
        page={props.page ?? null}
        error={props.error ?? null}
        pageIndex={props.pageIndex ?? 0}
        onRetry={() => {}}
        onPrev={() => {}}
        onNext={() => {}}
      />
    </MemoryRouter>,
  );

describe('mapping tanpa id/details tampil', () => {
  test('membuang id dari tampilan, entityId, userId, details, organizationId; aksi & aktor manusiawi', () => {
    const item = normalizeAuditLog(RAW_LOG)!;
    expect(item).toEqual({
      id: 'audit_secret',
      actionLabel: 'Dibuat',
      actorLabel: 'Pengguna tim',
      targetLabel: 'Laporan.pdf',
      entityLabel: 'Berkas',
      dateLabel: item.dateLabel,
    });
    const display = { ...item, id: undefined };
    const serialized = JSON.stringify(display);
    for (const forbidden of [
      'audit_secret',
      'entity_secret',
      'user_secret',
      'rahasia internal',
      'storage.create',
      'details',
      'userId',
      'entityId',
      'organizationId',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  test('userId kosong → Sistem; aksi tak dikenal → label generik tanpa kode mentah', () => {
    const item = normalizeAuditLog({ ...RAW_LOG, action: 'storage.custom', userId: null, entityName: null })!;
    expect(item.actorLabel).toBe('Sistem');
    expect(item.actionLabel).toBe(AUDIT_UNKNOWN_ACTION);
    expect(item.targetLabel).toBe('Berkas');
    expect(item.actionLabel).not.toContain('storage.custom');
  });

  test('tabel siap menampilkan label kerja & tidak membocorkan id/details', () => {
    const page = normalizeAuditLogPage({ logs: [RAW_LOG], total: 1 }, 0);
    const markup = renderContent({ status: 'ready', page });
    expect(markup).toContain('Dibuat');
    expect(markup).toContain('Laporan.pdf');
    expect(markup).toContain('Pengguna tim');
    for (const forbidden of [
      'audit_secret',
      'entity_secret',
      'user_secret',
      'rahasia internal',
      'storage.create',
      'details',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
  });
});

describe('pagination offset & total BE', () => {
  test('URL memakai limit/offset dan header org', async () => {
    const calls = stubFetch({ success: true, data: { logs: [], total: 0 } });
    await auditLogApi.list(AUDIT_PAGE_LIMIT, 50);
    expect(calls[0]?.url).toBe('/api/settings/storage/audit-log?limit=25&offset=50');
    expect((calls[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
  });

  test('total menentukan halaman & status tombol Sebelumnya/Berikutnya', () => {
    expect(auditPagination(25, 0, 60, 0)).toEqual({ totalPages: 3, hasPrevious: false, hasNext: true });
    expect(auditPagination(25, 25, 60, 1)).toEqual({ totalPages: 3, hasPrevious: true, hasNext: true });
    expect(auditPagination(25, 50, 60, 2)).toEqual({ totalPages: 3, hasPrevious: true, hasNext: false });
    expect(normalizeAuditLogPage({ logs: [RAW_LOG], total: 60 }, 50).total).toBe(60);
  });

  test('halaman pertama menonaktifkan Sebelumnya, halaman akhir menonaktifkan Berikutnya', () => {
    const page = normalizeAuditLogPage({ logs: [RAW_LOG], total: 60 }, 0);
    const buttonDisabled = (markup: string, label: string) =>
      markup
        .split('<button')
        .some((chunk) => chunk.includes(`>${label}</div>`) && chunk.startsWith(' disabled=""'));
    const first = renderContent({ status: 'ready', page, pageIndex: 0 });
    expect(first).toContain('Halaman 1 dari 3 · 60 catatan');
    expect(buttonDisabled(first, 'Sebelumnya')).toBe(true);
    expect(buttonDisabled(first, 'Berikutnya')).toBe(false);
    const last = renderContent({ status: 'ready', page, pageIndex: 2 });
    expect(last).toContain('Halaman 3 dari 3 · 60 catatan');
    expect(buttonDisabled(last, 'Sebelumnya')).toBe(false);
    expect(buttonDisabled(last, 'Berikutnya')).toBe(true);
  });
});

describe('4 state termasuk 403 manusiawi & route terdaftar', () => {
  test('403 dipetakan ke pesan izin; halaman tidak rusak', () => {
    const markup = renderContent({
      status: 'error',
      error: new ApiError('FORBIDDEN', 403),
    });
    expect(markup).toContain('Anda tidak memiliki izin untuk melihat catatan aktivitas penyimpanan');
    expect(markup).not.toContain('FORBIDDEN');
    expect(markup).toContain('Coba lagi');
    expect(mapAuditError(new ApiError('FORBIDDEN', 403), 'fallback')).toContain('izin');
  });

  test('loading skeleton & empty jujur', () => {
    expect(renderContent({ status: 'loading' })).toContain('Memuat halaman');
    expect(renderContent({ status: 'empty' })).toContain('Belum ada catatan aktivitas');
  });

  test('route terdaftar tanpa halaman storage lain & tautan dari settings', async () => {
    stubFetch({ success: true, data: { logs: [], total: 0 } });
    const shell = renderToStaticMarkup(
      <MemoryRouter>
        <StorageAuditPage />
      </MemoryRouter>,
    );
    expect(shell).toContain('Catatan aktivitas penyimpanan');

    const routes = await import('../app/routes');
    const group = routes.routeObjects.find(
      (route) =>
        route.element &&
        typeof route.element === 'object' &&
        'type' in route.element &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    );
    const paths = (group?.children || []).map((c) => c.path);
    expect(paths).toContain('settings/storage/audit');
    expect(paths).not.toContain('settings/storage');
    expect(paths).not.toContain('settings/storage/providers');
    expect(paths).not.toContain('settings/storage/usage');
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/storage/audit"');
  });
});
