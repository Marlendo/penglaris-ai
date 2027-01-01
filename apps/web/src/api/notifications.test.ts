import { afterEach, describe, expect, test } from 'bun:test';
import { CSRF_HEADER_NAME } from './client';
import {
  categoryLabel,
  normalizeNotification,
  normalizeNotifications,
  notificationApi,
  toNotificationDisplay,
} from './notifications';
import {
  NOTIFICATION_CATEGORIES,
  notificationPreferencesApi,
  normalizePreferences,
} from './notification-preferences';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
});

describe('normalizer notifikasi tanpa id/path tampil', () => {
  test('toNotificationDisplay membuang id, metadata, dan link internal', () => {
    const item = normalizeNotification({
      id: 'notif-secret-1',
      type: 'post_published',
      title: 'Postingan berhasil terbit',
      content: 'Jadwal pagi sudah terbit.',
      read: false,
      createdAt: '2027-03-01T10:00:00.000Z',
      link: '/internal/secret/path',
      metadata: { recipientIds: ['user-secret'], postId: 'post-secret' },
    });
    expect(item).not.toBeNull();
    const display = toNotificationDisplay(item!);
    expect(display.title).toBe('Postingan berhasil terbit');
    expect(display.categoryLabel).toBe('Postingan terbit');
    expect(display.read).toBe(false);
    const serialized = JSON.stringify(display);
    expect(serialized).not.toContain('notif-secret-1');
    expect(serialized).not.toContain('recipientIds');
    expect(serialized).not.toContain('/internal/secret/path');
    expect(serialized).not.toContain('user-secret');
  });

  test('normalizeNotifications membaca total & menolak bentuk rusak', () => {
    const result = normalizeNotifications({
      notifications: [
        { id: 'n1', title: 'Satu', type: 'channels', read: true, createdAt: '2027-03-01T10:00:00Z' },
        { id: 'n2' },
      ],
      total: 7,
    });
    expect(result.items).toHaveLength(1);
    expect(result.total).toBe(7);
    expect(categoryLabel('unknown_category')).toBe('Pembaruan');
    expect(normalizeNotification({ statusCode: 500 })).toBeNull();
  });
});

describe('notificationApi', () => {
  test('list memakai page 0-based & limit, markRead/readAll memakai metode + CSRF', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ success: true, data: { notifications: [], total: 0 } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;

    await notificationApi.list(0, 20);
    await notificationApi.markRead('n1');
    await notificationApi.markAllRead();

    expect(calls[0]?.url).toBe('/api/notifications?page=0&limit=20');
    expect(calls[1]?.url).toBe('/api/notifications/n1/read');
    expect(calls[2]?.url).toBe('/api/notifications/read-all');
    expect(calls.map((c) => c.init?.method)).toEqual(['GET', 'PATCH', 'POST']);
    for (const call of calls.slice(1)) {
      expect((call.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });
});

describe('preferensi 10 kategori + masters', () => {
  test('normalizePreferences mengisi 10 kategori & tiga kanal', () => {
    const prefs = normalizePreferences({
      preferences: {
        masters: { email: true, push: false, inApp: true },
        categories: { agent: { inApp: true } },
        digestFrequency: 'weekly',
      },
    });
    expect(Object.keys(prefs.categories)).toEqual([...NOTIFICATION_CATEGORIES]);
    expect(prefs.masters).toEqual({ email: true, push: false, inApp: true });
    expect(prefs.categories.agent).toEqual({ email: false, push: false, inApp: true });
    expect(prefs.digestFrequency).toBe('weekly');
  });

  test('save mengirim PATCH /notification-preferences dengan body strict', async () => {
    let captured: { url: string; init?: RequestInit } | undefined;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured = { url: String(url), init };
      const body = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({ success: true, data: { preferences: body } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;

    const current = normalizePreferences({});
    await notificationPreferencesApi.save(current);
    expect(captured?.url).toBe('/api/notification-preferences');
    expect(captured?.init?.method).toBe('PATCH');
    expect(Object.keys(JSON.parse(String(captured?.init?.body))).sort()).toEqual([
      'categories',
      'digestFrequency',
      'masters',
    ]);
    expect((captured?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
  });
});
