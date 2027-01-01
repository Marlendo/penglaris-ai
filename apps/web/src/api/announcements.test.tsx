import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AnnouncementBanner, selectBannerAnnouncement } from '../components/AnnouncementBanner';
import {
  ANNOUNCEMENT_TONE_CLASSES,
  normalizeAnnouncements,
  toAnnouncementDisplay,
} from './announcements';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('mapping announcements tanpa id atau color mentah dirender', () => {
  test('whitelist terbaru, tone dari preset aman, id & color tidak tampil', () => {
    const items = normalizeAnnouncements({
      announcements: [
        {
          id: 'ann_secret',
          title: 'Pemeliharaan terjadwal',
          description: 'Layanan <b>teks biasa</b> akan istirahat.',
          color: 'WARNING',
          createdAt: '2027-05-02T10:00:00.000Z',
          organizationId: 'org_secret',
          audience: 'ALL',
        },
        {
          id: 'ann_2',
          title: 'Pemberitahuan lama',
          description: 'Info sebelumnya',
          color: 'INFO',
          createdAt: '2027-05-01T10:00:00.000Z',
        },
      ],
    });
    expect(items).toHaveLength(2);
    expect(items[0]?.tone).toBe('warning');
    expect(items[1]?.tone).toBe('info');
    expect(items[0]?.dateLabel).toContain('2027');
    const view = toAnnouncementDisplay(items[0]!);
    expect(view).toEqual({
      title: 'Pemeliharaan terjadwal',
      description: 'Layanan <b>teks biasa</b> akan istirahat.',
      dateLabel: items[0]!.dateLabel,
    });
    expect(JSON.stringify(items)).not.toContain('org_secret');
    expect(JSON.stringify(view)).not.toContain('ann_secret');
    expect(JSON.stringify(view)).not.toContain('WARNING');
    expect(ANNOUNCEMENT_TONE_CLASSES.warning).not.toContain('#');
    expect(ANNOUNCEMENT_TONE_CLASSES.warning).toContain('bg-soft');
  });

  test('envelope error atau daftar kosong → kosong, tanpa item', () => {
    expect(normalizeAnnouncements({ success: false, code: 'FORBIDDEN' })).toEqual([]);
    expect(normalizeAnnouncements({ announcements: [] })).toEqual([]);
    expect(normalizeAnnouncements({ announcements: [{ id: 'x' }] })).toEqual([]);
  });
});

describe('banner gagal = tidak tampil (diam, tidak memblokir)', () => {
  test('status error/empty/dismissed menghasilkan null; hanya terbaru yang dipilih', () => {
    const items = normalizeAnnouncements({
      announcements: [
        { id: 'a1', title: 'Terbaru', description: 'Deskripsi', color: 'ERROR', createdAt: '2027-05-02T00:00:00.000Z' },
        { id: 'a0', title: 'Lama', description: 'Deskripsi lama', color: 'INFO', createdAt: '2027-05-01T00:00:00.000Z' },
      ],
    });
    expect(selectBannerAnnouncement('error', items, null)).toBeNull();
    expect(selectBannerAnnouncement('empty', [], null)).toBeNull();
    expect(selectBannerAnnouncement('loading', items, null)).toBeNull();
    expect(selectBannerAnnouncement('ready', items, 'a1')).toBeNull();
    expect(selectBannerAnnouncement('ready', items, null)?.id).toBe('a1');
  });

  test('fetch gagal saat mount → banner tidak merender apa pun', () => {
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const markup = renderToStaticMarkup(<AnnouncementBanner />);
    expect(markup).toBe('');
    expect(markup).not.toContain('Coba lagi');
  });
});
