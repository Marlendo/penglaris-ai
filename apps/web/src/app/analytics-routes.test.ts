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

describe('route analytics terdaftar di area terproteksi', () => {
  test('/analytics dan /posts/post/:id sesuai route-map', () => {
    for (const mapped of ['/analytics', '/posts/post/:id']) {
      expect(ROUTE_MAP.some((e) => e.routePath === mapped && e.area === 'app-utama')).toBe(true);
      expect(protectedPaths()).toContain(mapped.slice(1));
    }
  });

  test('menu shell memuat Analitik', () => {
    expect(APP_NAV_ITEMS.some((item) => item.to === '/analytics' && item.label === 'Analitik')).toBe(
      true,
    );
  });

  test('detail postingan memasang section performa & komentar', async () => {
    const source = await Bun.file(new URL('../pages/PostDetailPage.tsx', import.meta.url)).text();
    expect(source).toContain('PostPerformanceSection');
    expect(source).toContain('PostCommentsSection');
  });
});
