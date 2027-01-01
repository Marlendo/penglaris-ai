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

describe('route campaigns terdaftar di area terproteksi', () => {
  test('path list & detail sesuai route-map', () => {
    const mapped = ROUTE_MAP.filter((e) => e.routePath.startsWith('/campaigns')).map(
      (e) => e.routePath,
    );
    expect(mapped).toEqual(['/campaigns/:id', '/campaigns/:id/report', '/campaigns']);
    expect(protectedPaths()).toContain('campaigns');
    expect(protectedPaths()).toContain('campaigns/:id');
  });

  test('menu shell memuat Kampanye', () => {
    expect(APP_NAV_ITEMS.some((item) => item.to === '/campaigns' && item.label === 'Kampanye')).toBe(
      true,
    );
  });

  test('proxy Vite /api melepas prefiks agar cocok dengan route root BE 4e', async () => {
    const config = await Bun.file(new URL('../../vite.config.ts', import.meta.url)).text();
    expect(config).toContain("rewrite: (requestPath: string) => requestPath.replace(/^\\/api/, '')");
  });
});
