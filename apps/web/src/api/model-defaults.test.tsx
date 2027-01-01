import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import {
  DefaultsSettingsView,
  type DefaultsSettingsViewProps,
} from '../components/model-defaults/DefaultsSettingsPanel';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  AI_OFF_COPY,
  EMPTY_CATALOG_COPY,
  EMPTY_DEFAULT_FORM,
  MEDIA_OFF_COPY,
  buildSetDefaultBody,
  defaultsApi,
  mapDefaultsError,
  normalizeCatalog,
  normalizeDefaultSlots,
  parseSettingsJson,
  selectedProviderLabel,
  slotLabel,
  validateDefaultForm,
} from './model-defaults';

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

const RAW_AI_DEFAULTS = {
  categories: [
    { category: 'low-reasoning', providerId: 'openai', version: 'v1', model: 'gpt-mini', settings: { temperature: 0.2 }, source: 'stored' },
    { category: 'high-reasoning', category_source: undefined, source: null },
    { category: 'vision', source: null },
    { category: 'workflow', source: null },
  ],
};
const RAW_AI_CATALOG = {
  category: 'low-reasoning',
  options: [{ providerId: 'openai', version: 'v1', label: 'openai - OpenAI' }],
};

const RAW_MEDIA_DEFAULTS = {
  categories: [
    'text-to-speech', 'text-to-music', 'text-to-image', 'text-to-video',
    'image-to-image', 'image-to-video', 'image-upscale', 'image-bg-remove',
    'image-inpaint', 'image-outpaint', 'image-focal-point', 'image-slide',
    'video-avatar', 'video-caption', 'video-to-video', 'video-background',
    'video-upscale',
  ].map((category, index) =>
    index === 0
      ? { category, providerId: 'media_provider', version: 'v1', model: 'voice-1', source: 'stored' }
      : { category, source: null },
  ),
};
const RAW_MEDIA_CATALOG = {
  category: 'text-to-speech',
  options: [{ providerId: 'media_provider', version: 'v1', label: 'media_provider' }],
};

const aiSlots = normalizeDefaultSlots(RAW_AI_DEFAULTS, 'ai');
const aiOptions = normalizeCatalog(RAW_AI_CATALOG)!.options;
const mediaSlots = normalizeDefaultSlots(RAW_MEDIA_DEFAULTS, 'media');
const mediaOptions = normalizeCatalog(RAW_MEDIA_CATALOG)!.options;

const makeProps = (overrides: Partial<DefaultsSettingsViewProps> = {}): DefaultsSettingsViewProps => ({
  resource: 'ai',
  title: 'Default model AI',
  description: 'Preferensi lokal.',
  offCopy: AI_OFF_COPY,
  slotsStatus: 'ready', slotsError: null, onSlotsRetry: () => {},
  slots: aiSlots,
  catalogs: {
    status: 'ready',
    entries: Object.fromEntries(aiSlots.map((s) => [s.category, {
      status: 'ready' as const,
      options: s.category === 'low-reasoning' ? aiOptions : [],
      error: null,
    }])),
    allEmpty: false, error: null, retry: () => {}, refetch: async () => {},
  },
  onCatalogsRetry: () => {},
  openCategory: null, form: EMPTY_DEFAULT_FORM, errors: {}, busy: null,
  actionError: null, actionSuccess: null,
  onOpenForm: () => {}, onFormChange: () => {}, onCancelForm: () => {}, onSave: () => {},
  confirmResetCategory: null, onConfirmResetChange: () => {}, onReset: () => {},
  ...overrides,
});

const renderDefaults = (overrides: Partial<DefaultsSettingsViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><DefaultsSettingsView {...makeProps(overrides)} /></MemoryRouter>);

describe('mapping slot tanpa source mentah tampil selain label manusiawi', () => {
  test('4 slot AI & 17 slot media dari respons BE, status manusiawi tanpa source/organizationId', () => {
    expect(aiSlots.map((s) => s.label)).toEqual([
      'Penalaran cepat', 'Penalaran mendalam', 'Analisis gambar', 'Alur kerja otomatis',
    ]);
    expect(mediaSlots).toHaveLength(17);
    expect(aiSlots[0]?.statusLabel).toBe('Sudah diatur');
    expect(aiSlots[1]?.statusLabel).toBe('Belum diatur');
    expect(selectedProviderLabel(aiSlots[0]!, aiOptions)).toBe('openai - OpenAI');
    expect(selectedProviderLabel({ ...aiSlots[0]!, providerId: 'lain' }, aiOptions)).toBe('lain');

    const markup = renderDefaults({
      confirmResetCategory: 'low-reasoning',
      catalogs: {
        status: 'ready',
        entries: Object.fromEntries(aiSlots.map((s) => [s.category, {
          status: 'ready' as const,
          options: s.category === 'low-reasoning' ? aiOptions : [],
          error: null,
        }])),
        allEmpty: false, error: null, retry: () => {}, refetch: async () => {},
      },
    });
    expect(markup).toContain('Penalaran cepat');
    expect(markup).toContain('Sudah diatur');
    expect(markup).toContain('Belum diatur');
    expect(markup).toContain('openai - OpenAI');
    expect(markup).toContain('Atur ulang preferensi Penalaran cepat?');
    for (const forbidden of [
      '>low-reasoning<', '>high-reasoning<', 'source', 'stored', 'organizationId',
      '"temperature":0.2', 'category_source',
    ]) {
      expect(markup).not.toContain(forbidden);
    }

    const mediaMarkup = renderDefaults({
      resource: 'media', title: 'Default media AI', offCopy: MEDIA_OFF_COPY, slots: mediaSlots,
      catalogs: {
        status: 'ready',
        entries: Object.fromEntries(mediaSlots.map((s) => [s.category, {
          status: 'ready' as const,
          options: s.category === 'text-to-speech' ? mediaOptions : [],
          error: null,
        }])),
        allEmpty: false, error: null, retry: () => {}, refetch: async () => {},
      },
    });
    expect(mediaMarkup).toContain('Teks ke suara');
    expect(mediaMarkup).toContain('Peningkatan resolusi video');
    expect(mediaMarkup).toContain('media_provider');
    expect(mediaMarkup).not.toContain('>text-to-speech<');
    expect(mediaMarkup).not.toContain('>stored<');
  });

  test('peta label slot lengkap tanpa judul teknis mentah', () => {
    expect(slotLabel('low-reasoning', 'ai')).toBe('Penalaran cepat');
    expect(slotLabel('image-bg-remove', 'media')).toBe('Hapus latar gambar');
    expect(slotLabel('video-upscale', 'media')).toBe('Peningkatan resolusi video');
  });
});

describe('body PUT persis BE per resource & reset DELETE path persis', () => {
  test('setDefaultSchema identik: {providerId, version?, model?, settings?}', async () => {
    expect(buildSetDefaultBody({ ...EMPTY_DEFAULT_FORM, providerId: 'openai', version: 'v1' }))
      .toEqual({ providerId: 'openai', version: 'v1' });
    expect(buildSetDefaultBody({
      providerId: 'openai', version: 'v1', model: 'gpt', settingsJson: '{"temperature":0.2}',
    })).toEqual({ providerId: 'openai', version: 'v1', model: 'gpt', settings: { temperature: 0.2 } });

    expect(validateDefaultForm({ ...EMPTY_DEFAULT_FORM, providerId: 'openai' }, aiOptions)).toEqual({});
    expect(validateDefaultForm({ ...EMPTY_DEFAULT_FORM, providerId: 'tidak-ada' }, aiOptions).providerId).toContain('Pilih provider');
    expect(validateDefaultForm({ ...EMPTY_DEFAULT_FORM, model: 'm'.repeat(256) }, aiOptions).model).toContain('255');
    expect(parseSettingsJson('[]').error).toContain('objek');
    expect(parseSettingsJson('{').error).toContain('JSON');
    expect(parseSettingsJson(JSON.stringify(Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`k${i}`, i])))).error).toContain('30');
    expect(parseSettingsJson(JSON.stringify({ k: 'x'.repeat(9000) })).error).toContain('besar');

    const ai = stubFetch({ success: true, data: { category: 'low-reasoning', success: true } });
    await defaultsApi('ai').set('low-reasoning', buildSetDefaultBody({
      providerId: 'openai', version: 'v1', model: 'gpt', settingsJson: '{"temperature":0.2}',
    }));
    expect(ai[0]?.url).toBe('/api/settings/ai/defaults/low-reasoning');
    expect(ai[0]?.init?.method).toBe('PUT');
    expect(JSON.parse(String(ai[0]?.init?.body))).toEqual({
      providerId: 'openai', version: 'v1', model: 'gpt', settings: { temperature: 0.2 },
    });
    expect((ai[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((ai[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');

    const media = stubFetch({ success: true, data: { category: 'text-to-speech', success: true } });
    await defaultsApi('media').set('text-to-speech', buildSetDefaultBody({
      ...EMPTY_DEFAULT_FORM, providerId: 'media_provider', version: 'v1',
    }));
    expect(media[0]?.url).toBe('/api/settings/content/media-defaults/text-to-speech');
    expect(media[0]?.init?.method).toBe('PUT');
    expect(JSON.parse(String(media[0]?.init?.body))).toEqual({ providerId: 'media_provider', version: 'v1' });

    const aiDel = stubFetch({ success: true, data: { category: 'low-reasoning', success: true } });
    await defaultsApi('ai').clear('low-reasoning');
    expect(aiDel[0]?.url).toBe('/api/settings/ai/defaults/low-reasoning');
    expect(aiDel[0]?.init?.method).toBe('DELETE');
    expect(aiDel[0]?.init?.body).toBeUndefined();

    const mediaDel = stubFetch({ success: true, data: { category: 'text-to-speech', success: true } });
    await defaultsApi('media').clear('text-to-speech');
    expect(mediaDel[0]?.url).toBe('/api/settings/content/media-defaults/text-to-speech');
    expect(mediaDel[0]?.init?.method).toBe('DELETE');
  });

  test('katalog query persis category', async () => {
    const c = stubFetch({ success: true, data: RAW_AI_CATALOG });
    await defaultsApi('ai').catalog('high-reasoning');
    expect(c[0]?.url).toBe('/api/settings/ai/defaults/catalog?category=high-reasoning');
    const m = stubFetch({ success: true, data: RAW_MEDIA_CATALOG });
    await defaultsApi('media').catalog('text-to-speech');
    expect(m[0]?.url).toBe('/api/settings/content/media-defaults/catalog?category=text-to-speech');
  });
});

describe('katalog kosong jujur & 403 manusiawi per resource', () => {
  test('katalog kosong menampilkan pesan jujur tanpa klaim env', () => {
    const entries = Object.fromEntries(aiSlots.map((s) => [s.category, {
      status: 'ready' as const, options: [], error: null,
    }]));
    const markup = renderDefaults({
      offCopy: AI_OFF_COPY,
      catalogs: {
        status: 'empty', entries, allEmpty: true, error: null,
        retry: () => {}, refetch: async () => {},
      },
    });
    expect(markup).toContain(AI_OFF_COPY);
    expect(markup).toContain(EMPTY_CATALOG_COPY);
    expect(markup).toContain('Belum diatur');
    expect(markup).not.toContain('Atur preferensi');
    expect(markup).not.toContain('env');
    expect(markup).not.toContain('OPENAI_API_KEY');
  });

  test('403 settings vs media-config dipetakan izin manusiawi tanpa kode internal', () => {
    const ai = mapDefaultsError(new ApiError('FORBIDDEN', 403), 'x', 'ai');
    const media = mapDefaultsError(new ApiError('FORBIDDEN', 403), 'x', 'media');
    expect(ai).toContain('model default AI');
    expect(media).toContain('default media');
    expect(ai).not.toContain('FORBIDDEN');
    expect(media).not.toContain('media-config');
    expect(mapDefaultsError(new ApiError('VALIDATION_ERROR', 400), 'x', 'ai')).toContain('Periksa kembali');
  });
});

describe('route & tab terdaftar', () => {
  test('/settings/ai/model-defaults & /settings/content/media-defaults di ProtectedLayout, tab AI & tautan settings', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('settings/ai/model-defaults') as { type: { name?: string } }).type.name).toBe('AiModelDefaultsPage');
    expect((byPath.get('settings/content/media-defaults') as { type: { name?: string } }).type.name).toBe('MediaDefaultsPage');
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    const tabs = await Bun.file(new URL('../components/ai/AiSettingsTabs.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/ai/model-defaults"');
    expect(settings).toContain('to="/settings/content/media-defaults"');
    expect(tabs).toContain("to: '/settings/ai/model-defaults'");
    const routeMap = await Bun.file(new URL('../app/route-map.ts', import.meta.url)).text();
    expect(routeMap).toContain("'/settings/ai/model-defaults'");
    expect(routeMap).toContain("'/settings/content/media-defaults'");
  });
});
