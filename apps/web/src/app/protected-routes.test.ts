import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { APP_NAV_ITEMS, UNAUTHENTICATED_REDIRECT } from './navigation';
import { routeObjects } from './routes';
import { resolveGuardDecision } from '../auth/guard';

describe('route terproteksi dan guard', () => {
  test('guard mengarahkan unauthenticated ke /auth/login tanpa flash', () => {
    expect(UNAUTHENTICATED_REDIRECT).toBe('/auth/login');
    expect(resolveGuardDecision('unauthenticated')).toBe('redirect');
    expect(resolveGuardDecision('loading')).toBe('bootstrap');
    expect(resolveGuardDecision('error')).toBe('bootstrap');
    expect(resolveGuardDecision('authenticated')).toBe('render');
  });

  test('/dashboard dan /organizations berada di bawah layout terproteksi yang sama', () => {
    const protectedGroup = routeObjects.find(
      (route) =>
        isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    );
    expect(protectedGroup).toBeDefined();
    const childPaths = (protectedGroup?.children || []).map((c) => c.path);
    expect(childPaths).toContain('dashboard');
    expect(childPaths).toContain('organizations');
  });

  test('satu konfigurasi menu hanya berisi route terproteksi yang sudah terpasang', () => {
    const protectedGroup = routeObjects.find(
      (route) =>
        isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    );
    const registered = (protectedGroup?.children || []).map(
      (c) => `/${c.path}`.replace(/\/+/g, '/'),
    );
    expect(APP_NAV_ITEMS.length).toBeGreaterThan(0);
    for (const item of APP_NAV_ITEMS) {
      expect(registered).toContain(item.to);
    }
  });
});
