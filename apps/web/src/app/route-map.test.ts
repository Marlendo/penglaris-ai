import { describe, expect, test } from 'bun:test';
import { ROUTE_MAP, ROUTE_MAP_BY_AREA } from './route-map';

describe('peta rute Phase 5', () => {
  test('memuat seluruh 127 page.tsx lama', () => {
    expect(ROUTE_MAP.length).toBe(127);
  });

  test('tidak ada legacyPath atau routePath duplikat', () => {
    const legacy = ROUTE_MAP.map((e) => e.legacyPath);
    const routes = ROUTE_MAP.map((e) => e.routePath);
    expect(new Set(legacy).size).toBe(legacy.length);
    expect(new Set(routes).size).toBe(routes.length);
  });

  test('semua routePath diawali / dan bebas sintaks Next', () => {
    for (const entry of ROUTE_MAP) {
      expect(entry.routePath.startsWith('/')).toBe(true);
      expect(entry.routePath).not.toMatch(/[\[\]]|\(app\)|\(site\)|\(provider\)|\(extension\)|\(preview\)/);
      expect(entry.area.length).toBeGreaterThan(0);
    }
  });

  test('jumlah per area sama dengan total entri', () => {
    const total = Object.values(ROUTE_MAP_BY_AREA).reduce((a, b) => a + b, 0);
    expect(total).toBe(ROUTE_MAP.length);
  });
});
