import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import {
  AiMediaSettingsView,
  type AiMediaSettingsViewProps,
} from '../pages/AiMediaSettingsPage';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  EMPTY_MEDIA_PROVIDER_FORM,
  INHERITED_CREDENTIAL_COPY,
  MEDIA_PROVIDER_HONEST_COPY,
  buildMediaDeletePath,
  buildMediaStorageBody,
  buildMediaUpsertBody,
  buildSetActiveBody,
  mapMediaConfigError,
  mediaProviderConfigsApi,
  normalizeMediaCatalog,
  normalizeMediaConfigs,
  validateMediaProviderForm,
} from './media-provider-configs';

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
  setActiveOrgHeader('org_internal');
  return calls;
}

const FINGERPRINT = 'deadbeef_SECRET_HASH_0123456789';
const RAW_CATALOG = {
  providers: [
    {
      identifier: 'openai', version: 'v1', enabled: true, isActive: true,
      hasCredentials: true, accountFingerprint: FINGERPRINT,
      storageProviderId: 'stor_secret', storageRootFolderId: 'fld_secret', hasExtraConfig: false,
    },
  ],
};
const RAW_CONFIG = {
  providers: [
    {
      id: 'cfg_secret', identifier: 'openai', version: 'v1',
      enabled: true, isActive: true, hasCredentials: true,
      accountFingerprint: FINGERPRINT,
      storageProviderId: 'stor_secret', storageRootFolderId: 'fld_secret',
      hasExtraConfig: true,
      createdAt: '2027-05-01T09:00:00.000Z', updatedAt: '2027-05-02T09:00:00.000Z',
      isConfigured: true, hasExplicitRow: true, inheritedCredentials: false,
      credentials: { apiKey: 'SECRET_API_KEY' },
    },
    {
      id: null, identifier: 'qwen', version: 'v1',
      enabled: true, isActive: false, hasCredentials: false,
      accountFingerprint: null,
      storageProviderId: null, storageRootFolderId: null,
      hasExtraConfig: false,
      createdAt: null, updatedAt: null,
      isConfigured: true, hasExplicitRow: false, inheritedCredentials: true,
    },
  ],
};

const catalog = normalizeMediaCatalog(RAW_CATALOG);
const configs = normalizeMediaConfigs(RAW_CONFIG);

const viewProps: AiMediaSettingsViewProps = {
  providersStatus: 'ready', providersError: null, onProvidersRetry: () => {}, providers: catalog,
  configStatus: 'ready', configError: null, onConfigRetry: () => {}, configs,
  storageStatus: 'ready', storageError: null, onStorageRetry: () => {},
  storageConfigs: [{
    id: 'stor_secret', type: 'r2', version: 'v1', name: 'Penyimpanan Utama',
    region: null, bucket: null, endpoint: null, publicUrl: null, mounted: true,
    quotaBytes: null, lastHealthCheck: null, lastHealthError: null, defaultFolderId: null,
    hasCredentials: true, isLocal: false, canManage: true,
    createdAtLabel: '1 Mei 2027', updatedAtLabel: '2 Mei 2027',
  }],
  foldersStatus: 'ready', foldersError: null, onFoldersRetry: () => {},
  folders: [{ id: 'fld_secret', name: 'Aset Media', fileCount: 0, childCount: 0 }],
  form: EMPTY_MEDIA_PROVIDER_FORM, errors: {}, busy: null,
  actionError: null, actionSuccess: null,
  onFormChange: () => {}, onSave: () => {}, onSetActive: () => {},
  storageTargetIdentifier: null, storageProviderId: '', storageFolderId: '',
  onStartStorage: () => {}, onStorageProviderChange: () => {}, onStorageFolderChange: () => {},
  onCancelStorage: () => {}, onSaveStorage: () => {},
  confirmDeleteIdentifier: null, onConfirmDeleteChange: () => {}, onDelete: () => {},
};

const renderMedia = (extra: Partial<AiMediaSettingsViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><AiMediaSettingsView {...viewProps} {...extra} /></MemoryRouter>);

describe('metadata tanpa fingerprint/secret tampil & badge aktif', () => {
  test('hash dan kredensial tidak dirender; indikator warisan AI manusiawi', () => {
    expect(configs).toHaveLength(2);
    expect(configs[0]?.hasAccountFingerprint).toBe(true);
    expect(configs[1]?.inheritedCredentials).toBe(true);
    expect(JSON.stringify(configs)).not.toContain(FINGERPRINT);
    expect(JSON.stringify(configs)).not.toContain('SECRET_API_KEY');

    const markup = renderMedia({ confirmDeleteIdentifier: 'openai' });
    expect(markup).toContain(MEDIA_PROVIDER_HONEST_COPY);
    expect(markup).toContain('>Aktif<');
    expect(markup).toContain('Sidik akun tersedia');
    expect(markup).toContain('Pengaturan tambahan tersimpan');
    expect(markup).toContain(INHERITED_CREDENTIAL_COPY);
    expect(markup).toContain('Penyimpanan Utama');
    expect(markup).toContain('Aset Media');
    expect(markup).toContain('Hapus konfigurasi openai (v1)?');
    for (const forbidden of [
      FINGERPRINT, 'SECRET_API_KEY', 'accountFingerprint', 'credentials',
      'stor_secret', 'fld_secret', 'cfg_secret', 'hasExplicitRow',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
  });

  test('katalog providers kosong tidak mengarang daftar 46', () => {
    const markup = renderMedia({ providersStatus: 'empty', providers: [] });
    expect(markup).toContain('Belum ada baris konfigurasi provider media');
    expect(markup).toContain('Penyedia media AI');
  });
});

describe('body upsert/storage/set-active & delete path persis BE', () => {
  test('upsert strict tanpa extraConfig; kredensial kosong tidak dikirim', async () => {
    expect(validateMediaProviderForm(EMPTY_MEDIA_PROVIDER_FORM).identifier).toContain('Gunakan huruf');
    const minimal = { ...EMPTY_MEDIA_PROVIDER_FORM, identifier: 'openai' };
    expect(validateMediaProviderForm(minimal)).toEqual({});
    expect(buildMediaUpsertBody(minimal)).toEqual({ enabled: true, version: 'v1' });
    expect('extraConfig' in buildMediaUpsertBody(minimal)).toBe(false);

    const withCreds = {
      ...minimal,
      credentials: [{ key: 'apiKey', value: 'rahasia' }, { key: '', value: '' }],
    };
    expect(validateMediaProviderForm(withCreds)).toEqual({});
    expect(buildMediaUpsertBody(withCreds)).toEqual({
      enabled: true, version: 'v1', credentials: { apiKey: 'rahasia' },
    });

    const u = stubFetch({ success: true, data: { identifier: 'openai', success: true } });
    await mediaProviderConfigsApi.upsert('openai', buildMediaUpsertBody(withCreds));
    expect(u[0]?.url).toBe('/api/settings/media/config/openai');
    expect(u[0]?.init?.method).toBe('PUT');
    expect(JSON.parse(String(u[0]?.init?.body))).toEqual({
      enabled: true, version: 'v1', credentials: { apiKey: 'rahasia' },
    });
    expect((u[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((u[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');

    expect(buildMediaStorageBody('stor_secret', 'fld_secret', 'v1'))
      .toEqual({ storageProviderId: 'stor_secret', storageRootFolderId: 'fld_secret', version: 'v1' });
    expect(buildMediaStorageBody('stor_secret', '', 'v1'))
      .toEqual({ storageProviderId: 'stor_secret', version: 'v1' });
    const s = stubFetch({ success: true, data: { identifier: 'openai', success: true } });
    await mediaProviderConfigsApi.setStorage('openai', buildMediaStorageBody('stor_secret', '', 'v1'));
    expect(s[0]?.url).toBe('/api/settings/media/config/openai/storage');
    expect(s[0]?.init?.method).toBe('PUT');
    expect(JSON.parse(String(s[0]?.init?.body))).toEqual({ storageProviderId: 'stor_secret', version: 'v1' });

    expect(buildSetActiveBody('v1')).toEqual({ version: 'v1' });
    expect(buildSetActiveBody()).toEqual({});
    const a = stubFetch({ success: true, data: { identifier: 'openai', success: true, isActive: true } });
    await mediaProviderConfigsApi.setActive('openai', buildSetActiveBody('v1'));
    expect(a[0]?.url).toBe('/api/settings/media/config/openai/set-active');
    expect(a[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(a[0]?.init?.body))).toEqual({ version: 'v1' });

    expect(buildMediaDeletePath('openai', 'v1')).toBe('/settings/media/config/openai?version=v1');
    const d = stubFetch({ success: true, data: { success: true } });
    await mediaProviderConfigsApi.remove('openai', 'v1');
    expect(d[0]?.url).toBe('/api/settings/media/config/openai?version=v1');
    expect(d[0]?.init?.method).toBe('DELETE');
  });

  test('403 media-config dipetakan manusiawi tanpa kode internal', () => {
    const msg = mapMediaConfigError(new ApiError('FORBIDDEN', 403), 'x');
    expect(msg).toContain('izin');
    expect(msg).toContain('provider media');
    expect(msg).not.toContain('FORBIDDEN');
    expect(msg).not.toContain('media-config');
  });
});

describe('route & tautan ai-media terdaftar', () => {
  test('/settings/content/ai-media di ProtectedLayout dan ditautkan dari settings', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('settings/content/ai-media') as { type: { name?: string } }).type.name).toBe('AiMediaSettingsPage');
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/content/ai-media"');
    const routeMap = await Bun.file(new URL('../app/route-map.ts', import.meta.url)).text();
    expect(routeMap).toContain("'/settings/content/ai-media'");
  });
});
