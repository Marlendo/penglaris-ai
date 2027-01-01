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

describe('route pengaturan AI terdaftar tanpa route palsu', () => {
  test('/settings/ai & /settings/ai/llm-providers ada di ProtectedLayout', () => {
    expect(protectedPaths()).toContain('settings/ai');
    expect(protectedPaths()).toContain('settings/ai/llm-providers');
    expect(
      ROUTE_MAP.some(
        (e) => e.routePath === '/settings/ai' && e.area === 'app-utama',
      ),
    ).toBe(true);
    expect(
      ROUTE_MAP.some(
        (e) => e.routePath === '/settings/ai/llm-providers' && e.area === 'app-utama',
      ),
    ).toBe(true);
  });

  test('tidak ada route palsu brands/prompt-library/model-defaults', () => {
    const paths = protectedPaths();
    for (const fake of [
      'settings/ai/brands',
      'settings/ai/prompt-library',
      'settings/ai/prompt-templates',
      'settings/ai/model-defaults',
    ]) {
      expect(paths).not.toContain(fake);
    }
  });

  test('ditautkan dari tab Pengaturan', async () => {
    expect(APP_NAV_ITEMS.some((item) => item.to === '/settings')).toBe(true);
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/ai"');
  });
});
