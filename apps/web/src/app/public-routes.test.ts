import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { ROUTE_MAP } from './route-map';
import { routeObjects } from './routes';
import { PUBLIC_META, SHARE_COPY } from './public-content';

function pathsOf(routes: typeof routeObjects, prefix = ''): string[] {
  const paths: string[] = [];
  const visit = (list: typeof routeObjects, base: string) => {
    for (const route of list) {
      if (route.path) {
        const combined = route.path.startsWith('/')
          ? route.path
          : `${base}/${route.path}`.replace(/\/+/g, '/');
        paths.push(combined);
      } else if (route.index) {
        paths.push(base || '/');
      }
      if (route.children) visit(route.children, route.path || base);
    }
  };
  visit(routes, prefix);
  return paths;
}

const publicGroup = routeObjects.find(
  (route) =>
    isValidElement(route.element) &&
    (route.element.type as { name?: string }).name === 'AppShell',
);
const protectedGroup = routeObjects.find(
  (route) =>
    isValidElement(route.element) &&
    (route.element.type as { name?: string }).name === 'ProtectedLayout',
);

describe('halaman publik & share terdaftar di luar ProtectedLayout', () => {
  test('3 path share dari route-map terpasang pada shell publik', () => {
    const sharePaths = ROUTE_MAP.filter((e) => e.area === 'share').map((e) => e.routePath);
    expect(sharePaths).toEqual([
      '/share/analytics/:token',
      '/share/campaign/:token',
      '/share/design/:token',
    ]);
    const publicPaths = pathsOf(publicGroup?.children || []);
    for (const path of sharePaths) expect(publicPaths).toContain(path);
  });

  test('share tidak pernah berada di bawah layout terproteksi', () => {
    const protectedPaths = pathsOf(protectedGroup?.children || []);
    for (const path of pathsOf(publicGroup?.children || []).filter((p) => p.startsWith('/share/'))) {
      expect(protectedPaths).not.toContain(path);
    }
    expect(publicPathsOfRoot()).toContain('/');
    expect(publicPathsOfRoot()).toContain('/tentang');
  });

  test('shell publik tidak memicu AuthBootstrapState', async () => {
    const source = await Bun.file(new URL('../components/AppShell.tsx', import.meta.url)).text();
    expect(source).not.toContain('AuthBootstrapState');
    // Bootstrap sesi tetap dipakai oleh layout terproteksi.
    const protectedSource = await Bun.file(
      new URL('../components/ProtectedLayout.tsx', import.meta.url),
    ).text();
    expect(protectedSource).toContain('AuthBootstrapState');
  });
});

function publicPathsOfRoot(): string[] {
  return pathsOf(publicGroup?.children || []);
}

describe('copy publik tanpa token/path/kode internal', () => {
  test('copy share jujur, berbahasa pengguna, tidak membocorkan token atau path API', () => {
    const allCopy = Object.values(SHARE_COPY)
      .map((c) => `${c.eyebrow} ${c.heading} ${c.description}`)
      .join(' ');
    expect(allCopy).toContain('tidak ditemukan atau tidak tersedia');
    expect(allCopy).not.toMatch(/\/api\/|\/public\/|requestId|token=|http/i);
    for (const value of Object.values(PUBLIC_META)) {
      expect(value.title).toContain('Penglaris AI');
      expect(value.description).not.toMatch(/\/api\/|requestId|VALIDATION_ERROR|UNAUTHORIZED/i);
    }
  });
});
