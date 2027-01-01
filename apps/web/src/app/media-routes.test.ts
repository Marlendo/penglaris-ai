import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { APP_NAV_ITEMS } from './navigation';
import { routeObjects } from './routes';

describe('route media terdaftar di layout terproteksi', () => {
  test('/media mengikuti route-map dan berada di bawah ProtectedLayout', () => {
    const protectedGroup = routeObjects.find(
      (route) =>
        isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    );
    expect(protectedGroup).toBeDefined();
    const paths = (protectedGroup?.children || []).map((c) => c.path);
    expect(paths).toContain('media');
  });

  test('menu shell memuat tautan Media', () => {
    expect(APP_NAV_ITEMS.some((item) => item.to === '/media')).toBe(true);
  });
});
