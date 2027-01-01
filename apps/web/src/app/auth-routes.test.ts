import { describe, expect, test } from 'bun:test';
import { ROUTE_MAP } from './route-map';
import { routeObjects } from './routes';

function collectPaths(): string[] {
  const paths: string[] = [];
  const visit = (routes: typeof routeObjects, prefix: string) => {
    for (const route of routes) {
      if (route.path) {
        const combined =
          route.path.startsWith('/') ? route.path : `${prefix}/${route.path}`.replace(/\/+/g, '/');
        paths.push(combined);
      }
      if (route.children) visit(route.children, route.path || prefix);
    }
  };
  visit(routeObjects, '');
  return paths;
}

describe('route auth terdaftar', () => {
  const registered = collectPaths();
  const authPaths = ROUTE_MAP.filter((e) => e.area === 'auth').map((e) => e.routePath);

  test('seluruh 7 path auth dari route-map terpasang di React Router', () => {
    expect(authPaths.length).toBe(7);
    for (const path of authPaths) {
      expect(registered).toContain(path);
    }
  });

  test('halaman contoh Phase 1 tetap ada tanpa regresi', () => {
    expect(registered).toContain('/');
    expect(registered).toContain('/tentang');
  });
});
