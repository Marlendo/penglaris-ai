import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { APP_NAV_ITEMS } from './navigation';
import { ROUTE_MAP } from './route-map';
import { routeObjects } from './routes';

function protectedPaths(): string[] {
  const protectedGroup = routeObjects.find(
    (route) =>
      isValidElement(route.element) &&
      (route.element.type as { name?: string }).name === 'ProtectedLayout',
  );
  return (protectedGroup?.children || []).map((c) => c.path || '');
}

describe('route notifikasi terdaftar di area terproteksi', () => {
  test('/notifications dari route-map & /notifications/preferences terpasang', () => {
    expect(ROUTE_MAP.some((e) => e.routePath === '/notifications' && e.area === 'app-utama')).toBe(
      true,
    );
    expect(protectedPaths()).toContain('notifications');
    expect(protectedPaths()).toContain('notifications/preferences');
  });

  test('menu shell memuat Notifikasi dan Preferensi notifikasi', () => {
    expect(APP_NAV_ITEMS.some((item) => item.to === '/notifications')).toBe(true);
    expect(APP_NAV_ITEMS.some((item) => item.to === '/notifications/preferences')).toBe(true);
  });
});
