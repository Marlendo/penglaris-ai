import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { BroadcastView } from '../pages/BroadcastSettingsPage';
import {
  ANNOUNCEMENT_COLOR_OPTIONS,
  announcementsApi,
  buildCreateAnnouncementPayload,
  mapAnnouncementError,
  normalizeAnnouncements,
  toAnnouncementDisplay,
  validateAnnouncementForm,
} from './announcements';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';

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

const RAW_ANNOUNCEMENT = {
  id: 'ann_secret',
  title: 'Pemeliharaan terjadwal',
  description: 'Layanan akan dipelihara pada akhir pekan.',
  color: 'WARNING',
  createdAt: '2027-05-01T09:00:00.000Z',
};

const renderView = (props: Partial<Parameters<typeof BroadcastView>[0]> = {}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <BroadcastView
        status="ready"
        items={normalizeAnnouncements({ announcements: [RAW_ANNOUNCEMENT] })}
        error={null}
        saving={false}
        actionError={null}
        success={null}
        onCreate={async () => {}}
        onDelete={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
        {...props}
      />
    </MemoryRouter>,
  );

describe('mapping tanpa id tampil & color preset aman', () => {
  test('display membuang id; tone dari enum BE tanpa kode mentah', () => {
    const items = normalizeAnnouncements({ announcements: [RAW_ANNOUNCEMENT] });
    expect(items).toHaveLength(1);
    expect(items[0]?.tone).toBe('warning');
    const display = toAnnouncementDisplay(items[0]!);
    expect(display).toEqual({
      title: 'Pemeliharaan terjadwal',
      description: 'Layanan akan dipelihara pada akhir pekan.',
      dateLabel: display.dateLabel,
    });
    const markup = renderView();
    expect(markup).toContain('Pemeliharaan terjadwal');
    expect(markup).toContain('Informasi');
    expect(markup).toContain('Peringatan');
    expect(markup).toContain('Galat');
    const visibleText = markup.replace(/<[^>]*>/g, ' ');
    for (const forbidden of ['ann_secret', 'WARNING', 'INFO', 'ERROR']) {
      expect(visibleText).not.toContain(forbidden);
    }
    expect(markup).not.toContain('bg-[#');
    // Kode enum hanya dipakai sebagai value radio/body BE, bukan label tampil.
    expect(markup).toContain('value="WARNING"');
  });

  test('tiga opsi warna mengikuti enum ANNOUNCEMENT_COLORS dengan label manusiawi', () => {
    expect(ANNOUNCEMENT_COLOR_OPTIONS.map((o) => o.color)).toEqual(['INFO', 'WARNING', 'ERROR']);
    expect(ANNOUNCEMENT_COLOR_OPTIONS.map((o) => o.label)).toEqual([
      'Informasi',
      'Peringatan',
      'Galat',
    ]);
  });
});

describe('body create persis BE & validasi per field', () => {
  test('POST membawa {title, description, color} dan tidak ada field ekstra', () => {
    expect(
      buildCreateAnnouncementPayload({
        title: 'Pembaruan',
        description: 'Fitur baru tersedia.',
        color: 'INFO',
      }),
    ).toEqual({ title: 'Pembaruan', description: 'Fitur baru tersedia.', color: 'INFO' });
    expect(
      buildCreateAnnouncementPayload({ title: 'Pembaruan', description: 'Isi', color: 'ERROR' }),
    ).toEqual({ title: 'Pembaruan', description: 'Isi', color: 'ERROR' });
    const { errors } = validateAnnouncementForm({ title: '', description: '', color: 'INFO' });
    expect(errors.title).toContain('wajib');
    expect(errors.description).toContain('wajib');
    expect(validateAnnouncementForm({ title: 'a'.repeat(201), description: 'x', color: 'INFO' }).errors.title).toContain('200');
    expect(validateAnnouncementForm({ title: 'x', description: 'd'.repeat(2001), color: 'INFO' }).errors.description).toContain('2000');
  });

  test('POST/DELETE memakai CSRF & X-Org-Id', async () => {
    const calls = stubFetch({ success: true, data: {} });
    await announcementsApi.create({ title: 'Pembaruan', description: 'Isi', color: 'INFO' });
    await announcementsApi.remove('ann_secret');
    expect(calls.map((c) => c.url)).toEqual(['/api/announcements', '/api/announcements/ann_secret']);
    expect(calls.map((c) => c.init?.method)).toEqual(['POST', 'DELETE']);
    expect(calls[0]?.init?.body).toBe(
      JSON.stringify({ title: 'Pembaruan', description: 'Isi', color: 'INFO' }),
    );
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers[ORG_HEADER_NAME]).toBe('org_internal');
      expect(headers[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });
});

describe('403 manusiawi & daftar read-only tetap tampil', () => {
  test('403 create/delete dipetakan ke pesan admin platform tanpa kode error mentah', () => {
    const msg = mapAnnouncementError(new ApiError('FORBIDDEN', 403), 'fallback');
    expect(msg).toBe('Hanya admin platform yang dapat mengelola pengumuman.');
    expect(msg).not.toContain('FORBIDDEN');
  });

  test('form ditolak 403 → pesan tampil, form & daftar pengumuman tetap terlihat', () => {
    const markup = renderView({
      actionError: mapAnnouncementError(new ApiError('FORBIDDEN', 403), 'fallback'),
    });
    expect(markup).toContain('Hanya admin platform yang dapat mengelola pengumuman.');
    expect(markup).toContain('Buat pengumuman');
    expect(markup).toContain('Daftar pengumuman');
    expect(markup).toContain('Pemeliharaan terjadwal');
    expect(markup).toContain('Hapus');
    expect(markup).not.toContain('ann_secret');
  });

  test('empty jujur & skeleton', () => {
    expect(renderView({ status: 'empty', items: [] })).toContain('Belum ada pengumuman');
    expect(renderView({ status: 'loading', items: [] })).toContain('Memuat halaman');
  });
});

describe('route terdaftar', () => {
  test('/settings/broadcast di ProtectedLayout & ditautkan dari settings', async () => {
    const routes = await import('../app/routes');
    const group = routes.routeObjects.find(
      (route) =>
        route.element &&
        typeof route.element === 'object' &&
        'type' in route.element &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    );
    expect((group?.children || []).map((c) => c.path)).toContain('settings/broadcast');
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/broadcast"');
  });
});
