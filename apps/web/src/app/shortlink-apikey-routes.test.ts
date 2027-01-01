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

describe('path final shortlink & kunci API', () => {
  test('/settings/shortlinks terdaftar sesuai route-map', () => {
    expect(protectedPaths()).toContain('settings/shortlinks');
    expect(
      ROUTE_MAP.some(
        (e) => e.routePath === '/settings/shortlinks' && e.area === 'app-utama',
      ),
    ).toBe(true);
  });

  test('kunci API sebagai section di /settings, tanpa route api-keys palsu', async () => {
    const paths = protectedPaths();
    expect(paths).not.toContain('settings/api-keys');
    expect(paths).not.toContain('settings/apikey');
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('<ApiKeysSection />');
    expect(settings).toContain('to="/settings/shortlinks"');
    expect(APP_NAV_ITEMS.some((item) => item.to === '/settings')).toBe(true);
    const section = await Bun.file(
      new URL('../components/settings/ApiKeysSection.tsx', import.meta.url),
    ).text();
    expect(section).toContain('<RevealedKeyDialog');
    expect(section).not.toContain('console.');
    expect(section).not.toContain('localStorage');
  });
});
