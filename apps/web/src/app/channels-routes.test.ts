import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { APP_NAV_ITEMS } from './navigation';
import { routeObjects } from './routes';

describe('route channels terdaftar di layout terproteksi', () => {
  test('/settings/channels mengikuti route-map dan berada di bawah ProtectedLayout', () => {
    const protectedGroup = routeObjects.find(
      (route) =>
        isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    );
    expect(protectedGroup).toBeDefined();
    const paths = (protectedGroup?.children || []).map((c) => c.path);
    expect(paths).toContain('settings/channels');
  });

  test('menu shell memuat tautan Channel', () => {
    expect(APP_NAV_ITEMS.some((item) => item.to === '/settings/channels')).toBe(true);
  });
});
