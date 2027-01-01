import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { APP_NAV_ITEMS } from './navigation';
import { ROUTE_MAP } from './route-map';
import { routeObjects } from './routes';

function protectedRoutes(): typeof routeObjects {
  const group = routeObjects.find(
    (route) =>
      isValidElement(route.element) &&
      (route.element.type as { name?: string }).name === 'ProtectedLayout',
  );
  return group?.children || [];
}

describe('route settings terdaftar di area terproteksi', () => {
  test('/settings, /settings/team, /settings/subscription sesuai route-map', () => {
    const paths = protectedRoutes().map((r) => r.path);
    for (const mapped of ['/settings', '/settings/team', '/settings/subscription']) {
      expect(ROUTE_MAP.some((e) => e.routePath === mapped && e.area === 'app-utama')).toBe(true);
      expect(paths).toContain(mapped.slice(1));
    }
  });

  test('menu shell memuat Pengaturan', () => {
    expect(APP_NAV_ITEMS.some((item) => item.to === '/settings' && item.label === 'Pengaturan')).toBe(
      true,
    );
  });

  test('OrgProvider menyambungkan header org aktif ke apiRequest', async () => {
    const provider = await Bun.file(new URL('../auth/OrgProvider.tsx', import.meta.url)).text();
    const client = await Bun.file(new URL('../api/client.ts', import.meta.url)).text();
    expect(provider).toContain('setActiveOrgHeader');
    expect(provider).toContain('listRecords');
    expect(client).toContain('ORG_HEADER_NAME');
  });
});
