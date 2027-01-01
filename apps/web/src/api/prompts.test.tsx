import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { PromptTemplatesView, type PromptTemplatesViewProps } from '../pages/PromptTemplatesPage';
import { PromptLibraryView, type PromptLibraryViewProps } from '../pages/PromptLibraryPage';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  mapPromptError,
  normalizePromptLibrary,
  normalizePromptTemplates,
  promptLibraryApi,
  promptTemplatesApi,
  toPromptLibraryDisplay,
  toPromptTemplateDisplay,
  validatePromptForm,
} from './prompts';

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

const RAW_TEMPLATES = {
  templates: [
    {
      id: 'tpl_secret',
      key: 'caption.instagram',
      content: 'Tulis caption singkat yang ramah',
      createdAt: '2027-05-01T09:00:00.000Z',
      updatedAt: '2027-05-02T09:00:00.000Z',
    },
  ],
};
const RAW_LIBRARY = {
  items: [
    {
      id: 'lib_secret',
      title: 'Pembukaan peluncuran',
      content: 'Halo, kami meluncurkan produk baru...',
      createdAt: '2027-05-02T09:00:00.000Z',
      updatedAt: '2027-05-02T09:00:00.000Z',
    },
  ],
};

const templates = normalizePromptTemplates(RAW_TEMPLATES);
const library = normalizePromptLibrary(RAW_LIBRARY);

const templatesProps: PromptTemplatesViewProps = {
  status: 'ready',
  errorMessage: null,
  onRetry: () => {},
  items: templates.map(toPromptTemplateDisplay),
  form: { key: 'caption.instagram', content: 'Tulis caption singkat yang ramah' },
  fieldErrors: {},
  actionError: null,
  success: null,
  busy: null,
  confirmKey: null,
  onChangeForm: () => {},
  onSave: () => {},
  onEdit: () => {},
  onConfirmDelete: () => {},
  onDelete: () => {},
};

const libraryProps: PromptLibraryViewProps = {
  status: 'ready',
  errorMessage: null,
  onRetry: () => {},
  items: library.map(toPromptLibraryDisplay),
  form: { key: 'Judul baru', content: 'Isi prompt' },
  fieldErrors: {},
  actionError: null,
  success: null,
  busy: null,
  confirmId: null,
  onChangeForm: () => {},
  onSave: () => {},
  onConfirmDelete: () => {},
  onDelete: () => {},
};

describe('prompt templates & library sesuai kontrak BE', () => {
  test('normalizer hanya mengambil baris org; id tidak tampil di markup', () => {
    expect(templates).toHaveLength(1);
    expect(library).toHaveLength(1);
    const tplMarkup = renderToStaticMarkup(<MemoryRouter><PromptTemplatesView {...templatesProps} /></MemoryRouter>);
    const libMarkup = renderToStaticMarkup(<MemoryRouter><PromptLibraryView {...libraryProps} /></MemoryRouter>);
    expect(tplMarkup).toContain('caption.instagram');
    expect(tplMarkup).not.toContain('tpl_secret');
    expect(libMarkup).toContain('Pembukaan peluncuran');
    expect(libMarkup).not.toContain('lib_secret');
    // Tidak ada daftar template sistem global yang dikarang UI.
    expect(tplMarkup).not.toContain('Template sistem');
  });

  test('PUT template, DELETE template, POST library & DELETE library memakai body/endpoint persis BE', async () => {
    const upsert = stubFetch({ success: true, data: RAW_TEMPLATES.templates[0] });
    await promptTemplatesApi.upsert('caption.instagram', 'Isi baru');
    expect(upsert[0]?.url).toBe('/api/ai/prompt-templates');
    expect(upsert[0]?.init?.method).toBe('PUT');
    expect(JSON.parse(String(upsert[0]?.init?.body))).toEqual({ key: 'caption.instagram', content: 'Isi baru' });
    expect((upsert[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((upsert[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');

    const delTpl = stubFetch({ success: true, data: { success: true } });
    await promptTemplatesApi.remove('caption.instagram');
    expect(delTpl[0]?.url).toBe('/api/ai/prompt-templates/caption.instagram');
    expect(delTpl[0]?.init?.method).toBe('DELETE');

    const create = stubFetch({ success: true, data: RAW_LIBRARY.items[0] }, 201);
    await promptLibraryApi.create('Pembukaan peluncuran', 'Isi prompt');
    expect(create[0]?.url).toBe('/api/ai/prompt-library');
    expect(create[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(create[0]?.init?.body))).toEqual({ title: 'Pembukaan peluncuran', content: 'Isi prompt' });

    const delLib = stubFetch({ success: true, data: { success: true } });
    await promptLibraryApi.remove('lib_secret');
    expect(delLib[0]?.url).toBe('/api/ai/prompt-library/lib_secret');
    expect(delLib[0]?.init?.method).toBe('DELETE');
  });

  test('validasi per field & pemetaan 403 manusiawi', () => {
    expect(validatePromptForm('', '')).toEqual({ key: 'Kunci template wajib diisi.', content: 'Isi wajib diisi.' });
    expect(validatePromptForm('k', 'isi')).toEqual({});
    expect(mapPromptError(new ApiError('FORBIDDEN', 403), 'fallback')).toContain('izin');
    expect(mapPromptError(new ApiError('NOT_FOUND', 404), 'fallback')).toContain('tidak ditemukan');
  });

  test('4 state eksplisit pada kedua halaman', () => {
    const tpl = (status: PromptTemplatesViewProps['status'], errorMessage: string | null = null) =>
      renderToStaticMarkup(
        <MemoryRouter><PromptTemplatesView {...templatesProps} status={status} errorMessage={errorMessage} /></MemoryRouter>,
      );
    const lib = (status: PromptLibraryViewProps['status'], errorMessage: string | null = null) =>
      renderToStaticMarkup(
        <MemoryRouter><PromptLibraryView {...libraryProps} status={status} errorMessage={errorMessage} /></MemoryRouter>,
      );
    for (const render of [tpl, lib]) {
      expect(render('loading')).toContain('aria-label="Memuat halaman"');
      expect(render('empty')).toContain('Belum ada');
      expect(render('error', 'Gagal memuat')).toContain('Coba lagi');
    }
    expect(tpl('ready')).toContain('caption.instagram');
    expect(lib('ready')).toContain('Pembukaan peluncuran');
  });
});
