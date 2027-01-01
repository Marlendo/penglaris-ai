import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import { Navigate } from 'react-router';
import { BrandDetailView, type BrandDetailViewProps } from '../pages/BrandDetailPage';
import { BrandsView, type BrandsViewProps } from '../pages/BrandsPage';
import { APP_NAV_ITEMS } from '../app/navigation';
import { ROUTE_MAP } from '../app/route-map';
import { routeObjects } from '../app/routes';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  brandsApi,
  buildCreateBrandPayload,
  buildUpdateBrandPayload,
  mapBrandError,
  normalizeBrand,
  normalizeBrands,
  safeHexSwatch,
  toBrandDisplay,
  toBrandEditForm,
  validateBrandCreateForm,
  validateBrandEditForm,
} from './brands';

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

const RAW_BRAND = {
  id: 'brand_secret_1',
  name: 'Merek Utama',
  slug: 'merek-utama',
  organizationId: 'org_secret',
  isDefault: true,
  enabled: true,
  instructions: 'Nada ramah dan ringkas',
  language: 'id-ID',
  platformInstructions: { instagram: 'Singkat' },
  languageProfiles: { 'id-ID': { tone: 'ramah' } },
  enforcement: { hashtags: 2 },
  palette: ['#2563EB', 'bukan-warna', 'red; background:url(x)'],
  fontFamilies: ['Inter', 'Plus Jakarta Sans'],
  logoFileIds: ['file_secret_logo'],
  preferredFormats: ['post', 'story'],
  assets: [{ fileId: 'file_secret_asset', url: 'https://contoh.id/a.png', caption: 'Foto produk' }],
  customFonts: [{ name: 'Kustom' }],
  introFileId: null,
  outroFileId: null,
  createdAt: '2027-05-01T09:00:00.000Z',
  updatedAt: '2027-05-02T09:00:00.000Z',
};

const brand = normalizeBrand(RAW_BRAND)!;

const listProps: BrandsViewProps = {
  status: 'ready',
  errorMessage: null,
  onRetry: () => {},
  cards: [{ href: `/brands/${encodeURIComponent(brand.id)}`, display: toBrandDisplay(brand) }],
  form: { name: 'Merek Baru', paletteLines: ['#2563EB'], instructions: '', language: '', enabled: true },
  fieldErrors: {},
  actionError: null,
  success: null,
  saving: false,
  onChangeForm: () => {},
  onSubmit: () => {},
};

const detailProps: BrandDetailViewProps = {
  status: 'ready',
  errorMessage: null,
  onRetry: () => {},
  brand,
  editing: false,
  onToggleEdit: () => {},
  form: toBrandEditForm(brand),
  fieldErrors: {},
  actionError: null,
  success: null,
  busy: null,
  confirmDelete: false,
  onConfirmDeleteChange: () => {},
  onChangeForm: () => {},
  onSave: () => {},
  onSetDefault: () => {},
  onDelete: () => {},
  onAddLogoId: () => {},
  onRemoveLogoId: () => {},
};

describe('mapping brand tanpa organizationId/id mentah tampil selain href', () => {
  test('display membuang id & organizationId; daftar menautkan id hanya di href', () => {
    expect(normalizeBrands({ brands: [RAW_BRAND] })).toHaveLength(1);
    const display = toBrandDisplay(brand);
    expect(JSON.stringify(display)).not.toContain('brand_secret_1');
    expect(JSON.stringify(display)).not.toContain('org_secret');
    const markup = renderToStaticMarkup(<MemoryRouter><BrandsView {...listProps} /></MemoryRouter>);
    expect(markup).toContain('href="/brands/brand_secret_1"');
    expect(markup).not.toContain('brand_secret_1</');
    expect(markup).not.toContain('org_secret');
    expect(markup).toContain('Default');
  });

  test('detail tidak merender JSON mentah/brand id di mode lihat; logo hanya di src URL', () => {
    const markup = renderToStaticMarkup(<MemoryRouter><BrandDetailView {...detailProps} /></MemoryRouter>);
    expect(markup).toContain('Merek Utama');
    expect(markup).toContain('Default');
    expect(markup).toContain('src="/api/files/file_secret_logo/content"');
    expect(markup).not.toContain('brand_secret_1');
    expect(markup).not.toContain('org_secret');
    expect(markup).not.toContain('"instagram":"Singkat"');
    expect(markup).not.toContain('file_secret_asset');
    expect(markup).toContain('Basis pengetahuan belum diproses otomatis; teks tersimpan tampil di sini.');
  });

  test('copy dialog hapus permanen tanpa klaim dapat dipulihkan', () => {
    const markup = renderToStaticMarkup(
      <MemoryRouter><BrandDetailView {...detailProps} confirmDelete /></MemoryRouter>,
    );
    expect(markup).toContain('Hapus kit merek Merek Utama?');
    expect(markup).toContain('dihapus permanen');
    expect(markup).not.toContain('dapat dipulihkan');
  });
});

describe('palet non-hex aman', () => {
  test('safeHexSwatch hanya menerima hex valid; non-hex jadi teks kecil tanpa CSS', () => {
    expect(safeHexSwatch('#2563EB')).toBe('#2563EB');
    expect(safeHexSwatch('#abc')).toBe('#abc');
    expect(safeHexSwatch('bukan-warna')).toBeNull();
    expect(safeHexSwatch('red; background:url(x)')).toBeNull();
    const markup = renderToStaticMarkup(<MemoryRouter><BrandsView {...listProps} /></MemoryRouter>);
    expect(markup).toContain('background-color:#2563EB');
    expect(markup).not.toContain('background-color:bukan-warna');
    expect(markup).not.toContain('background-color:red');
    expect(markup).toContain('bukan-warna');
  });
});

describe('body create & update persis BE', () => {
  test('create hanya memakai field createBrandSchema, tanpa slug/isDefault/organizationId', () => {
    const form = {
      name: '  Merek Baru  ',
      paletteLines: ['#2563EB', '', '#ABC'],
      instructions: '  Singkat  ',
      language: ' id-ID ',
      enabled: true,
    };
    expect(validateBrandCreateForm(form)).toEqual({});
    expect(buildCreateBrandPayload(form)).toEqual({
      name: 'Merek Baru',
      enabled: true,
      palette: ['#2563EB', '#ABC'],
      instructions: 'Singkat',
      language: 'id-ID',
    });
  });

  test('validasi hex per baris pada create', () => {
    const errors = validateBrandCreateForm({
      name: 'Merek',
      paletteLines: ['#2563EB', 'red; background:url(x)'],
      instructions: '',
      language: '',
      enabled: true,
    });
    expect(errors.paletteLines?.[1]).toContain('hex');
  });

  test('update mengirim field updateBrandSchema & validasi JSON per field', () => {
    const form = toBrandEditForm(brand);
    expect(validateBrandEditForm(form)).toEqual({});
    const payload = buildUpdateBrandPayload(form);
    expect(payload.name).toBe('Merek Utama');
    expect(payload.palette).toEqual(['#2563EB', 'bukan-warna', 'red; background:url(x)']);
    expect(payload.platformInstructions).toEqual({ instagram: 'Singkat' });
    expect(payload.assets).toEqual([{ fileId: 'file_secret_asset', url: 'https://contoh.id/a.png', caption: 'Foto produk' }]);
    expect(payload.customFonts).toEqual([{ name: 'Kustom' }]);
    for (const forbidden of ['id', 'organizationId', 'slug', 'isDefault', 'createdAt', 'updatedAt']) {
      expect(forbidden in payload).toBe(false);
    }
    const broken = { ...form, platformInstructionsJson: '{', assetsJson: '{"url":"x"}' };
    const errors = validateBrandEditForm(broken);
    expect(errors.platformInstructionsJson).toContain('JSON');
    expect(errors.assetsJson).toContain('daftar JSON');
    // Palet non-hex warisan tetap dapat disimpan (BE menerima string <=128).
    expect(validateBrandEditForm({ ...form, paletteLines: ['x'.repeat(129)] }).paletteLines?.[0]).toContain('128');
  });

  test('create / update / default / delete memanggil endpoint & CSRF yang tepat', async () => {
    const created = stubFetch({ success: true, data: { brand: RAW_BRAND } }, 201);
    await brandsApi.create(buildCreateBrandPayload({
      name: 'Merek Baru', paletteLines: ['#2563EB'], instructions: '', language: '', enabled: true,
    }));
    expect(created[0]?.url).toBe('/api/brands');
    expect(created[0]?.init?.method).toBe('POST');
    expect((created[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((created[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');

    const updated = stubFetch({ success: true, data: { brand: RAW_BRAND } });
    await brandsApi.update('brand_secret_1', buildUpdateBrandPayload(toBrandEditForm(brand)));
    expect(updated[0]?.url).toBe('/api/brands/brand_secret_1');
    expect(updated[0]?.init?.method).toBe('PUT');

    const def = stubFetch({ success: true, data: { brand: RAW_BRAND } });
    await brandsApi.setDefault('brand_secret_1');
    expect(def[0]?.url).toBe('/api/brands/brand_secret_1/default');
    expect(def[0]?.init?.method).toBe('POST');

    const removed = stubFetch({ success: true, data: { success: true } });
    await brandsApi.remove('brand_secret_1');
    expect(removed[0]?.url).toBe('/api/brands/brand_secret_1');
    expect(removed[0]?.init?.method).toBe('DELETE');
  });
});

describe('402 kuota & 403 izin manusiawi', () => {
  test('402 create menyebut kuota kit merek tanpa kode internal', () => {
    const msg = mapBrandError(new ApiError('PAYMENT_REQUIRED', 402), 'fallback', 'create');
    expect(msg).toContain('kuota kit merek');
    expect(msg).toContain('langganan');
    expect(msg).not.toContain('PAYMENT_REQUIRED');
    expect(msg).not.toContain('Sections.BRANDS');
    expect(mapBrandError(new ApiError('PAYMENT_REQUIRED', 402), 'fallback', 'read')).toContain('Langganan aktif');
  });

  test('403/404 dipetakan manusiawi', () => {
    expect(mapBrandError(new ApiError('FORBIDDEN', 403), 'fallback')).toContain('izin');
    expect(mapBrandError(new ApiError('NOT_FOUND', 404), 'fallback')).toContain('tidak ditemukan');
  });
});

describe('route alias, menu & tab settings AI', () => {
  test('/brands & /brands/:id nyata; /settings/ai/brands & :id alias; tanpa /brands/:id/kit|voice|knowledge palsu', () => {
    const children = routeObjects.find(
      (route) =>
        isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('brands') as { type: { name?: string } }).type.name).toBe('BrandsPage');
    expect((byPath.get('brands/:id') as { type: { name?: string } }).type.name).toBe('BrandDetailPage');
    const alias = byPath.get('settings/ai/brands');
    expect(isValidElement(alias) && alias.type === Navigate).toBe(true);
    expect((alias as { props: { to: string } }).props.to).toBe('/brands');
    expect((byPath.get('settings/ai/brands/:id') as { type: { name?: string } }).type.name).toBe('BrandSettingsAlias');
    for (const fake of ['brands/:id/kit', 'brands/:id/voice', 'brands/:id/knowledge', 'brands/knowledge']) {
      expect(byPath.has(fake)).toBe(false);
    }
    expect(ROUTE_MAP.some((e) => e.routePath === '/brands')).toBe(true);
    expect(APP_NAV_ITEMS.some((item) => item.to === '/brands' && item.label === 'Merek')).toBe(true);
  });

  test('tab settings AI menautkan template prompt & pustaka prompt', async () => {
    const tabs = await Bun.file(new URL('../components/ai/AiSettingsTabs.tsx', import.meta.url)).text();
    expect(tabs).toContain("to: '/settings/ai/prompt-templates'");
    expect(tabs).toContain("to: '/settings/ai/prompt-library'");
  });
});
