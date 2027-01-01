import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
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

describe('route halaman autopost terdaftar', () => {
  test('/settings/autopost sesuai route-map & ditautkan dari tab settings', async () => {
    expect(protectedPaths()).toContain('settings/autopost');
    expect(
      ROUTE_MAP.some(
        (e) => e.routePath === '/settings/autopost' && e.area === 'app-utama',
      ),
    ).toBe(true);
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/autopost"');
  });
});
