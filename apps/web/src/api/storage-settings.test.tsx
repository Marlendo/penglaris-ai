import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import { StorageSettingsView, type StorageSettingsViewProps } from '../pages/StorageSettingsPage';
import { StorageProvidersView, type StorageProvidersViewProps } from '../pages/StorageProvidersPage';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  EMPTY_STORAGE_CREATE_FORM,
  EMPTY_STORAGE_FORM,
  LOCAL_STORAGE_LABEL,
  STORAGE_ACTIVE_COPY,
  buildCreateStoragePayload,
  buildSetDefaultFolderBody,
  buildUpdateStoragePayload,
  lifecycleLabel,
  mapStorageError,
  normalizeStorageAdapters,
  normalizeStorageConfigs,
  storageSettingsApi,
  toStorageConfigDisplay,
  validateStorageCreateForm,
  validateStorageUpdateForm,
} from './storage-settings';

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

const RAW_ADAPTERS = {
  adapters: [
    { type: 'LOCAL', providerId: 'local', label: 'Local Storage', implementation: 'local', status: 'active', featured: false, sortOrder: null },
    { type: 'S3', providerId: 's3', label: 'AWS S3', implementation: 's3-factory', status: 'active', featured: true, sortOrder: 1 },
    { type: 'MEDIALOCKER', providerId: 'medialocker', label: 'MediaLocker', implementation: 'bespoke', status: 'preview', featured: false, sortOrder: null },
  ],
};
const adapters = normalizeStorageAdapters(RAW_ADAPTERS);

const RAW_CONFIGS = {
  configs: [
    {
      id: '__virtual_local__',
      type: 'LOCAL',
      version: 'v1',
      name: 'Local Storage',
      region: null,
      bucket: null,
      endpoint: null,
      publicUrl: null,
      mounted: false,
      quotaBytes: null,
      lastHealthCheck: null,
      lastHealthError: null,
      defaultFolderId: null,
      accountFingerprint: null,
      createdAt: '1970-01-01T00:00:00.000Z',
      updatedAt: '1970-01-01T00:00:00.000Z',
    },
    {
      id: 'cfg_secret_1',
      type: 'S3',
      version: 'v1',
      name: 'Bucket Utama',
      region: 'ap-southeast-1',
      bucket: 'rahasia-bucket',
      endpoint: 'https://s3.example/secret',
      publicUrl: 'https://cdn.example/secret',
      mounted: true,
      quotaBytes: 1024,
      lastHealthCheck: null,
      lastHealthError: null,
      defaultFolderId: 'folder_secret',
      accountFingerprint: 'sha256_rahasia_fingerprint',
      createdAt: '2027-05-01T09:00:00.000Z',
      updatedAt: '2027-05-02T09:00:00.000Z',
    },
  ],
};
const configs = normalizeStorageConfigs(RAW_CONFIGS);

const baseView: StorageSettingsViewProps = {
  status: 'ready',
  errorMessage: null,
  onRetry: () => {},
  adapters,
  configs,
  folders: [{ id: 'folder_secret', name: 'Kampanye Juni', fileCount: 3, childCount: 0 }],
  folderStatus: 'ready',
  onFolderRetry: () => {},
  createForm: EMPTY_STORAGE_CREATE_FORM,
  createErrors: {},
  createBusy: false,
  createError: null,
  createSuccess: null,
  onCreateFormChange: () => {},
  onCreate: () => {},
  editingId: null,
  editForm: EMPTY_STORAGE_FORM,
  editErrors: {},
  editBusy: false,
  onEditFormChange: () => {},
  onStartEdit: () => {},
  onCancelEdit: () => {},
  onSaveEdit: () => {},
  confirmDeleteId: null,
  deleteBusy: false,
  onConfirmDeleteChange: () => {},
  onDelete: () => {},
  folderSelection: {},
  folderErrors: {},
  folderBusyId: null,
  onFolderSelectionChange: () => {},
  onSaveDefaultFolder: () => {},
  actionError: null,
  actionSuccess: null,
};

const providersView: StorageProvidersViewProps = {
  status: 'ready',
  errorMessage: null,
  onRetry: () => {},
  adapters,
};

const renderSettings = (extra: Partial<StorageSettingsViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><StorageSettingsView {...baseView} {...extra} /></MemoryRouter>);
const renderProviders = (extra: Partial<StorageProvidersViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><StorageProvidersView {...providersView} {...extra} /></MemoryRouter>);

describe('mapping config tanpa credential/id tampil', () => {
  test('display membuang id, fingerprint, endpoint mentah; kredensial tampil sebagai indikator', () => {
    expect(configs).toHaveLength(2);
    expect(configs[0]?.isLocal).toBe(true);
    expect(configs[0]?.canManage).toBe(false);
    expect(configs[1]?.hasCredentials).toBe(true);
    const display = toStorageConfigDisplay(configs[1]!, adapters);
    expect(display.typeLabel).toBe('AWS S3');
    expect(display.mounted).toBe(true);
    expect(display.hasCredentials).toBe(true);
    expect(JSON.stringify(display)).not.toContain('cfg_secret_1');
    expect(JSON.stringify(display)).not.toContain('sha256_rahasia_fingerprint');
    expect(JSON.stringify(display)).not.toContain('secret');
  });

  test('markup tidak menampilkan id/secret/fingerprint/istilah virtual; LOCAL & mounted jujur', () => {
    const markup = renderSettings();
    expect(markup).toContain(LOCAL_STORAGE_LABEL);
    expect(markup).toContain('AWS S3');
    expect(markup).toContain('Terpasang');
    expect(markup).toContain('Belum terpasang');
    expect(markup).toContain('Kredensial tersimpan');
    expect(markup).toContain(STORAGE_ACTIVE_COPY);
    for (const forbidden of ['cfg_secret_1', '__virtual_local__', 'sha256_rahasia_fingerprint', 's3.example/secret', 'cdn.example/secret', 'virtual']) {
      expect(markup.toLowerCase()).not.toContain(forbidden.toLowerCase());
    }
  });

  test('copy dialog hapus menyebut nama config & batasan LOCAL/terpasang', () => {
    const markup = renderSettings({ confirmDeleteId: 'cfg_secret_1' });
    expect(markup).toContain('Hapus konfigurasi Bucket Utama?');
    expect(markup).toContain('Penyimpanan lokal dan penyimpanan yang masih terpasang tidak dapat dihapus');
  });
});

describe('katalog dari BE aktual', () => {
  test('read-only: label, unggulan & status non-active tampil jujur; tanpa tombol pasang/uji', () => {
    expect(adapters).toHaveLength(3);
    const markup = renderProviders();
    expect(markup).toContain('AWS S3');
    expect(markup).toContain('MediaLocker');
    expect(markup).toContain('Unggulan');
    expect(markup).toContain(lifecycleLabel('preview'));
    expect(markup).toContain('href="/settings/storage"');
    expect(markup).not.toContain('Pasang');
    expect(markup).not.toContain('Uji koneksi');
    expect(markup).not.toContain('s3-factory');
  });

  test('4 state katalog', () => {
    expect(renderProviders({ status: 'loading' })).toContain('aria-label="Memuat halaman"');
    expect(renderProviders({ status: 'empty' })).toContain('belum tersedia');
    expect(renderProviders({ status: 'error', errorMessage: 'Gagal' })).toContain('Coba lagi');
  });
});

describe('body create/update & set-default-folder persis BE', () => {
  test('create strict field commonFields + type + credentials generik', () => {
    const form = {
      ...EMPTY_STORAGE_CREATE_FORM,
      type: 'S3',
      name: '  Bucket Utama  ',
      region: 'ap-southeast-1',
      bucket: 'bucket-utama',
      endpoint: 'https://s3.example',
      publicUrl: 'https://cdn.example',
      quotaBytes: '1024',
      version: 'v1',
      credentials: [
        { key: 'accessKeyId', value: 'AKIA_SECRET' },
        { key: 'secretAccessKey', value: 'rahasia-secret' },
        { key: '', value: '' },
      ],
    };
    expect(validateStorageCreateForm(form, adapters.map((a) => a.type))).toEqual({});
    expect(buildCreateStoragePayload(form)).toEqual({
      type: 'S3',
      name: 'Bucket Utama',
      region: 'ap-southeast-1',
      bucket: 'bucket-utama',
      endpoint: 'https://s3.example',
      publicUrl: 'https://cdn.example',
      quotaBytes: 1024,
      version: 'v1',
      credentials: { accessKeyId: 'AKIA_SECRET', secretAccessKey: 'rahasia-secret' },
    });
    expect(validateStorageCreateForm({ ...form, type: 'UNKNOWN' }, adapters.map((a) => a.type)).type).toBeDefined();
    expect(validateStorageCreateForm({ ...form, version: '2' }, adapters.map((a) => a.type)).version).toBeDefined();
    expect(validateStorageCreateForm({ ...form, credentials: [{ key: 'accessKeyId', value: '' }] }, adapters.map((a) => a.type)).credentials?.[0]).toContain('wajib');
  });

  test('update tidak mengirim type & mengosongkan kredensial berarti tidak diubah', () => {
    const form = { ...EMPTY_STORAGE_FORM, name: 'Bucket Utama', credentials: [] };
    expect(validateStorageUpdateForm(form)).toEqual({});
    const payload = buildUpdateStoragePayload(form);
    expect(payload).toEqual({ name: 'Bucket Utama' });
    expect('type' in payload).toBe(false);
    expect('credentials' in payload).toBe(false);
  });

  test('endpoint create/update/delete/set-default-folder & CSRF', async () => {
    const created = stubFetch({ success: true, data: { config: RAW_CONFIGS.configs[1] } }, 201);
    await storageSettingsApi.create(buildCreateStoragePayload(EMPTY_STORAGE_CREATE_FORM));
    expect(created[0]?.url).toBe('/api/settings/storage');
    expect(created[0]?.init?.method).toBe('POST');
    expect((created[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((created[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');

    const updated = stubFetch({ success: true, data: { config: RAW_CONFIGS.configs[1] } });
    await storageSettingsApi.update('cfg_secret_1', buildUpdateStoragePayload(EMPTY_STORAGE_FORM));
    expect(updated[0]?.url).toBe('/api/settings/storage/cfg_secret_1');
    expect(updated[0]?.init?.method).toBe('PUT');

    const folder = stubFetch({ success: true, data: { config: RAW_CONFIGS.configs[1] } });
    await storageSettingsApi.setDefaultFolder('cfg_secret_1', 'folder_secret');
    expect(folder[0]?.url).toBe('/api/settings/storage/cfg_secret_1/set-default-folder');
    expect(folder[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(folder[0]?.init?.body))).toEqual({ folderId: 'folder_secret' });
    expect(buildSetDefaultFolderBody(null)).toEqual({ folderId: null });

    const removed = stubFetch({ success: true, data: { success: true } });
    await storageSettingsApi.remove('cfg_secret_1');
    expect(removed[0]?.url).toBe('/api/settings/storage/cfg_secret_1');
    expect(removed[0]?.init?.method).toBe('DELETE');
  });
});

describe('402 BYO, 400 delete & 403 izin manusiawi', () => {
  test('402 khusus BYO & 403 storage-config:manage tanpa kode internal', () => {
    const byo = mapStorageError(new ApiError('PAYMENT_REQUIRED', 402), 'fallback', 'create');
    expect(byo).toContain('langganan');
    expect(byo).toContain('penyimpanan sendiri');
    expect(byo).not.toContain('PAYMENT_REQUIRED');
    expect(byo).not.toContain('BYO');
    expect(mapStorageError(new ApiError('FORBIDDEN', 403), 'fallback')).toContain('izin');
  });

  test('400 delete LOCAL/mounted & folder dipetakan manusiawi', () => {
    const del = mapStorageError(new ApiError('VALIDATION_ERROR', 400), 'fallback', 'delete');
    expect(del).toContain('Penyimpanan lokal');
    expect(del).toContain('terpasang');
    expect(del).not.toContain('VALIDATION_ERROR');
    expect(mapStorageError(new ApiError('VALIDATION_ERROR', 400), 'fallback', 'folder')).toContain('Folder tidak ditemukan');
  });
});

describe('route terdaftar & tautan settings', () => {
  test('/settings/storage & /settings/storage/providers nyata; /settings/storage/usage tidak dipasang', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) && (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('settings/storage') as { type: { name?: string } }).type.name).toBe('StorageSettingsPage');
    expect((byPath.get('settings/storage/providers') as { type: { name?: string } }).type.name).toBe('StorageProvidersPage');
    expect(byPath.has('settings/storage/usage')).toBe(false);
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/storage"');
  });
});
