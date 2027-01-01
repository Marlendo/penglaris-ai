import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { APP_NAV_ITEMS } from './navigation';
import { ROUTE_MAP } from './route-map';
import { routeObjects } from './routes';

function protectedPaths(): string[] {
  const group = routeObjects.find(
    (route) =>
      isValidElement(route.element) &&
      (route.element.type as { name?: string }).name === 'ProtectedLayout',
  );
  return (group?.children || []).map((c) => c.path || '');
}

describe('route sets terdaftar di area terproteksi', () => {
  test('/settings/content/sets sesuai route-map', () => {
    expect(
      ROUTE_MAP.some(
        (e) => e.routePath === '/settings/content/sets' && e.area === 'app-utama',
      ),
    ).toBe(true);
    expect(protectedPaths()).toContain('settings/content/sets');
  });

  test('tanpa item menu mandiri; diakses lewat Pengaturan', async () => {
    expect(APP_NAV_ITEMS.some((item) => item.to === '/settings')).toBe(true);
    expect(APP_NAV_ITEMS.some((item) => item.to.includes('sets'))).toBe(false);
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/content/sets"');
  });
});
