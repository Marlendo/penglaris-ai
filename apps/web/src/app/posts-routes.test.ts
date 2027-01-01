import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { APP_NAV_ITEMS } from './navigation';
import { routeObjects } from './routes';
import { resolveGuardDecision } from '../auth/guard';

function protectedGroup() {
  return routeObjects.find(
    (route) =>
      isValidElement(route.element) &&
      (route.element.type as { name?: string }).name === 'ProtectedLayout',
  );
}

describe('route posts/calendar terdaftar di layout terproteksi', () => {
  test('/posts dan /posts/post/:id ada di bawah ProtectedLayout', () => {
    const paths = (protectedGroup()?.children || []).map((c) => c.path);
    expect(paths).toContain('posts');
    expect(paths).toContain('posts/post/:id');
  });

  test('menu shell memuat Postingan dan guard unauthenticated tetap mengarah ke login', () => {
    expect(APP_NAV_ITEMS.some((item) => item.to === '/posts')).toBe(true);
    expect(resolveGuardDecision('unauthenticated')).toBe('redirect');
    expect(resolveGuardDecision('authenticated')).toBe('render');
  });
});
