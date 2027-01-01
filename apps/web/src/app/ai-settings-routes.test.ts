import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { Navigate } from 'react-router';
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

  test('brand & prompt mengikuti kontrak 4s/4x: alias brands, halaman prompt nyata, model-defaults nyata', () => {
    const children = routeObjects.find(
      (route) =>
        isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    const alias = byPath.get('settings/ai/brands');
    expect(isValidElement(alias) && alias.type === Navigate).toBe(true);
    expect((alias as { props: { to: string } }).props.to).toBe('/brands');
    expect((byPath.get('settings/ai/prompt-templates') as { type: { name?: string } }).type.name).toBe('PromptTemplatesPage');
    expect((byPath.get('settings/ai/prompt-library') as { type: { name?: string } }).type.name).toBe('PromptLibraryPage');
    expect((byPath.get('settings/ai/model-defaults') as { type: { name?: string } }).type.name).toBe('AiModelDefaultsPage');
  });

  test('ditautkan dari tab Pengaturan', async () => {
    expect(APP_NAV_ITEMS.some((item) => item.to === '/settings')).toBe(true);
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/ai"');
  });
});
