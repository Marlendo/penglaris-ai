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

describe('route & menu desainer', () => {
  test('/media/designer & /media/designer/view terdaftar sesuai route-map', () => {
    expect(protectedPaths()).toContain('media/designer');
    expect(protectedPaths()).toContain('media/designer/view');
    expect(ROUTE_MAP.some((e) => e.routePath === '/media/designer' && e.area === 'app-utama')).toBe(true);
    expect(ROUTE_MAP.some((e) => e.routePath === '/media/designer/view' && e.area === 'app-utama')).toBe(true);
  });

  test('Desainer sebagai item menu sendiri, detail memakai query designId', async () => {
    expect(APP_NAV_ITEMS.some((item) => item.to === '/media/designer' && item.label === 'Desainer')).toBe(true);
    const detail = await Bun.file(new URL('../pages/DesignerDetailPage.tsx', import.meta.url)).text();
    expect(detail).toContain("searchParams.get('designId')");
    expect(detail).not.toContain('JSON.stringify');
  });
});
