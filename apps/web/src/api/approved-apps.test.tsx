import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import {
  ApprovedAppsView,
  type ApprovedAppsViewProps,
} from '../pages/ApprovedAppsPage';
import { ApiError, CSRF_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  approvedAppsApi,
  mapApprovedAppsError,
  normalizeApprovedApps,
  normalizeFederationGrants,
} from './approved-apps';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  setActiveOrgHeader(null);
});

function stubFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;
  return calls;
}

const RAW_APPS = [
  {
    id: 'auth_secret',
    oauthApp: {
      id: 'client_secret',
      name: 'Aplikasi Catatan',
      description: 'Membaca daftar catatan',
      picture: { id: 'file_secret', path: '/server/picture.png' },
      clientSecret: 'CLIENT_SECRET_XYZ',
    },
    scope: 'posts:read posts:write',
    createdAt: '2027-05-01T09:00:00.000Z',
    accessToken: 'SECRET_ACCESS_TOKEN',
    refreshToken: 'SECRET_REFRESH_TOKEN',
    userId: 'user_secret',
  },
  {
    id: 'auth_noname',
    oauthApp: { id: 'client_2', name: '', description: null, picture: null },
    scope: 'posts:read',
    createdAt: '2027-05-02T09:00:00.000Z',
    accessToken: 'SECRET_TOKEN_2',
    userId: 'user_secret',
  },
];

const RAW_FEDERATION = [
  {
    id: 'grant_secret',
    client: { name: 'Penglaris AI Template Store', audience: 'penglaris-template-store' },
    organization: { id: 'org_secret', name: 'Studio Kreatif' },
    scope: 'templates:read',
    createdAt: '2027-05-03T09:00:00.000Z',
    accessToken: 'SECRET_FED_TOKEN',
    userId: 'user_secret',
  },
];

const apps = normalizeApprovedApps(RAW_APPS);
const grants = normalizeFederationGrants(RAW_FEDERATION);

const viewProps: ApprovedAppsViewProps = {
  appsStatus: 'ready', appsError: null, onAppsRetry: () => {}, apps,
  federationStatus: 'ready', federationError: null, onFederationRetry: () => {}, grants,
  confirmRevokeAppId: null, confirmRevokeFederationId: null, busy: false,
  actionError: null, actionSuccess: null,
  onConfirmRevokeAppChange: () => {}, onConfirmRevokeFederationChange: () => {},
  onRevokeApp: () => {}, onRevokeFederation: () => {},
};

const renderApps = (extra: Partial<ApprovedAppsViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><ApprovedAppsView {...viewProps} {...extra} /></MemoryRouter>);

describe('mapping tanpa token/hash/id tampil selain href/value', () => {
  test('whitelist OAuth & federation tanpa token, clientId, secret, userId', () => {
    expect(apps).toHaveLength(2);
    expect(apps[0]?.appName).toBe('Aplikasi Catatan');
    expect(apps[1]?.appName).toBe('Aplikasi tanpa nama');
    expect(apps[0]?.pictureSrc).toBe('/api/files/file_secret/content');
    expect(grants).toHaveLength(1);
    expect(grants[0]?.organizationName).toBe('Studio Kreatif');
    expect(JSON.stringify([apps, grants])).not.toContain('SECRET_');
    expect(JSON.stringify([apps, grants])).not.toContain('client_secret');
    expect(JSON.stringify([apps, grants])).not.toContain('user_secret');
    expect(JSON.stringify([apps, grants])).not.toContain('org_secret');

    const markup = renderApps({ confirmRevokeAppId: 'auth_secret' });
    expect(markup).toContain('Aplikasi Catatan');
    expect(markup).toContain('Membaca daftar catatan');
    expect(markup).toContain('Akses: posts:read posts:write');
    expect(markup).toContain('Penglaris AI Template Store');
    expect(markup).toContain('Studio Kreatif');
    expect(markup).toContain('Cabut akses Aplikasi Catatan?');
    expect(markup).toContain('Akun Anda sendiri tetap ada dan tidak dihapus');
    for (const forbidden of [
      'SECRET_ACCESS_TOKEN', 'SECRET_REFRESH_TOKEN', 'SECRET_FED_TOKEN',
      'CLIENT_SECRET_XYZ', 'client_secret', '/server/picture.png',
      '>user_secret<', '>org_secret<', '>auth_secret<', '>grant_secret<',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
  });

  test('section terisolasi & empty state jujur per daftar', () => {
    const markup = renderApps({ appsStatus: 'empty', federationStatus: 'error', federationError: 'Gagal' });
    expect(markup).toContain('Belum ada aplikasi terhubung.');
    expect(markup).toContain('Gagal');
    expect(markup).toContain('Federasi akun');
  });
});

describe('revoke hanya per item sendiri + dialog', () => {
  test('DELETE path persis, CSRF, tanpa X-Org-Id & dialog per item', async () => {
    const c = stubFetch({ success: true, data: { success: true } });
    await approvedAppsApi.revokeApp('auth_secret');
    expect(c[0]?.url).toBe('/api/user/approved-apps/auth_secret');
    expect(c[0]?.init?.method).toBe('DELETE');
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect('X-Org-Id' in (c[0]?.init?.headers as Record<string, string>)).toBe(false);

    const f = stubFetch({ success: true, data: { success: true } });
    await approvedAppsApi.revokeFederation('grant_secret');
    expect(f[0]?.url).toBe('/api/user/approved-apps/federation/grant_secret');
    expect(f[0]?.init?.method).toBe('DELETE');

    const dialog = renderApps({ confirmRevokeFederationId: 'grant_secret' });
    expect(dialog).toContain('Cabut akses federasi Penglaris AI Template Store?');
    expect(dialog).toContain('Ya, cabut akses');
    expect(dialog).not.toContain('Hapus akun');
  });

  test('401 sesi & 404 dipetakan manusiawi', () => {
    expect(mapApprovedAppsError(new ApiError('NOT_AUTHENTICATED', 401), 'x')).toContain('Sesi Anda berakhir');
    expect(mapApprovedAppsError(new ApiError('NOT_FOUND', 404), 'x')).toContain('telah dicabut');
    expect(mapApprovedAppsError(new ApiError('NOT_AUTHENTICATED', 401), 'x')).not.toContain('NOT_AUTHENTICATED');
  });
});

describe('route & penempatan tautan user lintas org', () => {
  test('/settings/approved-apps terdaftar & ditautkan dari tab profil user', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('settings/approved-apps') as { type: { name?: string } }).type.name).toBe('ApprovedAppsPage');
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/approved-apps"');
    expect(settings).toContain('initialTab === \'profile\'');
    expect(settings).toContain('berlaku lintas organisasi');
    const routeMap = await Bun.file(new URL('../app/route-map.ts', import.meta.url)).text();
    expect(routeMap).toContain("'/settings/approved-apps'");
  });
});
