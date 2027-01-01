import { isValidElement } from 'react';
import { describe, expect, test } from 'bun:test';
import { Navigate } from 'react-router';
import { routeObjects } from './routes';

function protectedRoutes() {
  const group = routeObjects.find(
    (route) =>
      isValidElement(route.element) &&
      (route.element.type as { name?: string }).name === 'ProtectedLayout',
  );
  return group?.children ?? [];
}

function aliasTarget(path: string): string | null {
  const route = protectedRoutes().find((c) => c.path === path);
  if (!route?.element || !isValidElement(route.element)) return null;
  if (route.element.type !== Navigate) return null;
  const props = route.element.props as { to?: unknown; replace?: unknown };
  expect(props.replace).toBe(true);
  return typeof props.to === 'string' ? props.to : null;
}

describe('alias route legacy aman di grup ProtectedLayout', () => {
  test('/files polos & /files/* → /media', () => {
    expect(aliasTarget('files')).toBe('/media');
    expect(aliasTarget('files/*')).toBe('/media');
  });

  test('/posts/post → /posts', () => {
    expect(aliasTarget('posts/post')).toBe('/posts');
  });

  test('/user/me & per-tab yang punya padanan nyata', () => {
    expect(aliasTarget('user/me')).toBe('/settings');
    expect(aliasTarget('user/me/profile')).toBe('/settings');
    expect(aliasTarget('user/me/notifications')).toBe('/notifications/preferences');
  });

  test('semua alias memakai <Navigate replace> tanpa fetch/mutasi', () => {
    for (const path of [
      'files',
      'files/*',
      'posts/post',
      'user/me',
      'user/me/profile',
      'user/me/notifications',
    ]) {
      const route = protectedRoutes().find((c) => c.path === path);
      expect(isValidElement(route?.element)).toBe(true);
      expect((route?.element as { type: unknown }).type).toBe(Navigate);
      expect((route?.element as { props: { replace: boolean } }).props.replace).toBe(true);
    }
  });
});

describe('route SKIP tidak dipasang alias', () => {
  test('profile/:id, integrations/social/:provider, user/me/security & user/me/* tidak dialihkan', () => {
    for (const path of [
      'profile/:id',
      'integrations/social/:provider',
      'user/me/security',
      'user/me/*',
    ]) {
      expect(aliasTarget(path)).toBeNull();
      expect(protectedRoutes().some((c) => c.path === path)).toBe(false);
    }
  });

  test('/replies dipasang halaman nyata, bukan alias', () => {
    expect(aliasTarget('replies')).toBeNull();
    const route = protectedRoutes().find((c) => c.path === 'replies');
    expect((route?.element as { type: { name?: string } })?.type.name).toBe('RepliesPage');
  });
});
