import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import {
  DesignTemplatesPanelView,
  INITIAL_TEMPLATE_FILTER,
  TEMPLATE_LIBRARY_COPY,
  toTemplateListFilter,
  type DesignTemplatesPanelViewProps,
} from '../components/design-templates/DesignTemplatesPanel';
import {
  TemplateDetailView,
} from '../components/design-templates/TemplateDetailPanel';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  DESIGN_TEMPLATE_LIMIT,
  buildCreateFolderPayload,
  buildCreateTemplatePayload,
  buildDeleteFolderPath,
  buildMoveTemplateBody,
  buildUpdateFolderPayload,
  buildUpdateTemplatePayload,
  buildTemplateListQuery,
  designTemplatesApi,
  flattenTemplateFolders,
  isFolderNotEmptyError,
  mapDesignTemplateError,
  normalizeDesignTemplate,
  normalizeDesignTemplateList,
  normalizeTemplateFolders,
  toDesignTemplateDisplay,
  toTemplateDetailDisplay,
} from './design-templates';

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

const RAW_ORG_TEMPLATE = {
  id: 'tpl_org_secret',
  name: 'Kartu Promosi',
  category: 'promosi',
  doc: { type: 'designer' },
  thumbnailFileId: 'file_secret',
  isSystem: false,
  folderId: 'fld_secret',
  brandProfileId: null,
  organizationId: 'org_internal_secret',
  createdById: 'user_secret',
  createdAt: '2027-05-01T09:00:00.000Z',
  updatedAt: '2027-05-02T09:00:00.000Z',
};

const RAW_SYSTEM_TEMPLATE = {
  id: 'tpl_system_secret',
  name: 'Template Sistem Bawaan',
  category: 'sistem',
  doc: { type: 'designer' },
  thumbnailFileId: null,
  isSystem: true,
  folderId: null,
  brandProfileId: null,
  organizationId: null,
  createdById: null,
  createdAt: '2026-01-01T09:00:00.000Z',
  updatedAt: '2026-01-02T09:00:00.000Z',
};

const RAW_FOLDERS = {
  folders: [
    {
      id: 'fld_secret',
      name: 'Kampanye',
      parentId: null,
      createdAt: '2027-05-01T09:00:00.000Z',
      updatedAt: '2027-05-01T09:00:00.000Z',
      _count: { templates: 2, children: 1 },
      children: [
        {
          id: 'fld_child_secret',
          name: 'Sub Kampanye',
          parentId: 'fld_secret',
          createdAt: '2027-05-01T09:00:00.000Z',
          updatedAt: '2027-05-01T09:00:00.000Z',
          _count: { templates: 0, children: 0 },
          children: [],
        },
      ],
    },
  ],
};

const templates = [
  normalizeDesignTemplate(RAW_ORG_TEMPLATE)!,
  normalizeDesignTemplate(RAW_SYSTEM_TEMPLATE)!,
];
const folders = normalizeTemplateFolders(RAW_FOLDERS);

const panelView: DesignTemplatesPanelViewProps = {
  templatesStatus: 'ready', templatesError: null, onTemplatesRetry: () => {},
  templates, total: 2, page: 1, totalPages: 1, onPageChange: () => {},
  foldersStatus: 'ready', foldersError: null, onFoldersRetry: () => {}, folders,
  filter: INITIAL_TEMPLATE_FILTER, knownCategories: ['promosi', 'sistem'],
  onFilterChange: () => {}, onApplySearch: () => {},
  actionError: null, actionSuccess: null, busy: null,
  createForm: { name: '', category: '', thumbnailFileId: '' },
  createErrors: {}, onCreateFormChange: () => {}, onCreateSubmit: () => {},
  editTargetId: null, editForm: { name: '', category: '', thumbnailFileId: '' },
  editErrors: {}, onStartEdit: () => {}, onEditFormChange: () => {},
  onCancelEdit: () => {}, onEditSubmit: () => {},
  moveTargetId: null, moveFolderId: '', onStartMove: () => {},
  onMoveFolderIdChange: () => {}, onCancelMove: () => {}, onMoveSubmit: () => {},
  confirmDeleteTemplateId: null, onConfirmDeleteTemplateChange: () => {}, onDeleteTemplate: () => {},
  folderForm: { name: '', parentId: '' }, folderErrors: {},
  onFolderFormChange: () => {}, onCreateFolder: () => {},
  renameFolderId: null, renameFolderName: '', onStartRenameFolder: () => {},
  onRenameFolderNameChange: () => {}, onCancelRenameFolder: () => {}, onRenameFolderSubmit: () => {},
  confirmDeleteFolderId: null, forceDeletePrompt: false,
  onConfirmDeleteFolderChange: () => {}, onDeleteFolder: () => {},
  onForceDeleteFolder: () => {}, onCancelDeleteFolder: () => {},
};

const renderPanel = (extra: Partial<DesignTemplatesPanelViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><DesignTemplatesPanelView {...panelView} {...extra} /></MemoryRouter>);

describe('mapping template & folder tanpa organizationId/createdById tampil', () => {
  test('normalizer membuang organizationId, createdById, doc mentah & id tidak tampil sebagai teks', () => {
    const list = normalizeDesignTemplateList({ templates: [RAW_ORG_TEMPLATE, RAW_SYSTEM_TEMPLATE], total: 2 });
    expect(list.templates).toHaveLength(2);
    expect(list.templates[0]?.docSummary).toBe('Dokumen template tersimpan');
    for (const forbidden of ['organizationId', 'createdById', 'org_internal_secret', 'user_secret']) {
      expect(JSON.stringify(list.templates)).not.toContain(forbidden);
    }
    const detail = toTemplateDetailDisplay(list.templates[0]!);
    expect(detail.createdAtLabel).not.toBe('Tanggal tidak tersedia');
    expect(detail.thumbnailSrc).toBe('/api/files/file_secret/content');
    expect(toDesignTemplateDisplay(list.templates[1]!).thumbnailSrc).toBeNull();

    const markup = renderPanel();
    expect(markup).toContain(TEMPLATE_LIBRARY_COPY);
    expect(markup).toContain('Kartu Promosi');
    expect(markup).toContain('Template Sistem Bawaan');
    expect(markup).toContain('Template sistem');
    expect(markup).toContain('2 template · 1 subfolder');
    expect(markup).toContain('Dokumen template tersimpan');
    for (const forbidden of [
      'organizationId', 'createdById', 'org_internal_secret', 'user_secret',
      '"type":"designer"', '>tpl_org_secret<', '>fld_secret<',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
  });

  test('pratinjau detail menampilkan metadata manusiawi tanpa doc JSON mentah', () => {
    const markup = renderToStaticMarkup(
      <MemoryRouter>
        <TemplateDetailView status="ready" errorMessage={null} onRetry={() => {}} item={templates[1]!} />
      </MemoryRouter>,
    );
    expect(markup).toContain('Template Sistem Bawaan');
    expect(markup).toContain('Template sistem');
    expect(markup).toContain('sistem');
    expect(markup).toContain('Dibuat');
    expect(markup).toContain('Belum ada pratinjau template');
    expect(markup).not.toContain('"type":"designer"');
    expect(markup).not.toContain('organizationId');
  });
});

describe('scope=org persis & aksi template sistem disembunyikan', () => {
  test('toggle cakupan memetakan scope=org hanya bila dipilih', () => {
    const all = buildTemplateListQuery(toTemplateListFilter(INITIAL_TEMPLATE_FILTER));
    expect(all.get('scope')).toBeNull();
    expect(all.get('folderId')).toBeNull();
    expect(all.get('limit')).toBe(String(DESIGN_TEMPLATE_LIMIT));

    const org = buildTemplateListQuery(toTemplateListFilter({ ...INITIAL_TEMPLATE_FILTER, scopeOrg: true }));
    expect(org.get('scope')).toBe('org');
    expect([...org.keys()].filter((k) => k === 'scope')).toEqual(['scope']);

    const folder = buildTemplateListQuery(toTemplateListFilter({ ...INITIAL_TEMPLATE_FILTER, folderId: 'none' }));
    expect(folder.get('folderId')).toBe('none');
    expect(folder.get('scope')).toBeNull();

    const full = buildTemplateListQuery(toTemplateListFilter({
      ...INITIAL_TEMPLATE_FILTER,
      appliedQuery: 'Kartu',
      category: 'promosi',
      folderId: 'fld_x',
      sort: 'name',
      page: 2,
    }));
    expect(Object.fromEntries(full.entries())).toEqual({
      query: 'Kartu', category: 'promosi', folderId: 'fld_x', sort: 'name', page: '2', limit: String(DESIGN_TEMPLATE_LIMIT),
    });
  });

  test('tombol ubah/pindah/hapus hanya untuk template organisasi', () => {
    const markup = renderPanel({ confirmDeleteTemplateId: 'tpl_org_secret', moveTargetId: null });
    expect(markup).toContain('Ubah');
    expect(markup).toContain('Pindah');
    expect(markup).toContain('Ya, hapus template');
    const systemOnly = renderPanel({ templates: [templates[1]!], total: 1, folders: [], foldersStatus: 'empty' });
    expect(systemOnly).toContain('Template sistem');
    expect(systemOnly).toContain('Lihat detail');
    expect(systemOnly).not.toContain('>Ubah<');
    expect(systemOnly).not.toContain('>Pindah<');
    expect(systemOnly).not.toContain('>Hapus<');
    expect(systemOnly).not.toContain('Ya, hapus template');
  });
});

describe('folder force hanya sesudah konfirmasi kedua', () => {
  test('error persis BE "Folder is not empty" memicu dialog konfirmasi kedua & ?force=true', async () => {
    const err = new ApiError('VALIDATION_ERROR', 400, 'Folder is not empty');
    expect(isFolderNotEmptyError(err)).toBe(true);
    expect(isFolderNotEmptyError(new ApiError('VALIDATION_ERROR', 400, 'Lain'))).toBe(false);
    expect(mapDesignTemplateError(err, 'x')).toContain('Folder masih berisi');
    expect(buildDeleteFolderPath('fld_secret', false)).toBe('/media/design-templates/folders/fld_secret');
    expect(buildDeleteFolderPath('fld_secret', true)).toBe('/media/design-templates/folders/fld_secret?force=true');

    const first = stubFetch({ success: false, code: 'VALIDATION_ERROR', message: 'Folder is not empty' }, 400);
    const caught = await designTemplatesApi.deleteFolder('fld_secret', false).catch((e) => e);
    expect(isFolderNotEmptyError(caught)).toBe(true);
    expect(first[0]?.url).toBe('/api/media/design-templates/folders/fld_secret');
    expect(first[0]?.init?.method).toBe('DELETE');

    const second = stubFetch({ success: true, data: { success: true } });
    await designTemplatesApi.deleteFolder('fld_secret', true);
    expect(second[0]?.url).toBe('/api/media/design-templates/folders/fld_secret?force=true');
    expect((second[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');

    const confirmFirst = renderPanel({ confirmDeleteFolderId: 'fld_secret', forceDeletePrompt: false });
    expect(confirmFirst).toContain('Ya, hapus folder');
    expect(confirmFirst).not.toContain('beserta isinya');
    const confirmSecond = renderPanel({ confirmDeleteFolderId: 'fld_secret', forceDeletePrompt: true });
    expect(confirmSecond).toContain('Ya, hapus folder beserta isinya');
    expect(confirmSecond).toContain(' dilepaskan ke daftar utama, bukan dihapus');
  });

  test('pohon folder, buat/ubah folder payload persis BE', () => {
    const flat = flattenTemplateFolders(folders);
    expect(flat.map((f) => f.path)).toEqual(['Kampanye', 'Kampanye / Sub Kampanye']);
    expect(buildCreateFolderPayload('Baru', 'fld_secret')).toEqual({ name: 'Baru', parentId: 'fld_secret' });
    expect(buildCreateFolderPayload('Baru', null)).toEqual({ name: 'Baru' });
    expect(buildUpdateFolderPayload('Ubah')).toEqual({ name: 'Ubah' });
  });
});

describe('body create/update/move persis BE & 402 manusiawi', () => {
  test('create memakai doc kosong minimal, update tanpa folderId, move body persis', async () => {
    expect(buildCreateTemplatePayload({ name: 'Baru', category: 'promosi', thumbnailFileId: '' }, null))
      .toEqual({ name: 'Baru', category: 'promosi', doc: {} });
    expect(buildCreateTemplatePayload({ name: 'Baru', category: 'promosi', thumbnailFileId: 'file_x' }, 'fld_secret'))
      .toEqual({ name: 'Baru', category: 'promosi', doc: {}, thumbnailFileId: 'file_x', folderId: 'fld_secret' });
    expect(buildUpdateTemplatePayload({ name: 'Ubah', category: 'promosi', thumbnailFileId: '' }))
      .toEqual({ name: 'Ubah', category: 'promosi' });
    expect(buildMoveTemplateBody(null)).toEqual({ folderId: null });
    expect(buildMoveTemplateBody('fld_secret')).toEqual({ folderId: 'fld_secret' });

    const c = stubFetch({ success: true, data: { template: RAW_ORG_TEMPLATE } });
    await designTemplatesApi.create(buildCreateTemplatePayload({ name: 'Baru', category: 'promosi', thumbnailFileId: '' }, null));
    expect(c[0]?.url).toBe('/api/media/design-templates');
    expect(c[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(c[0]?.init?.body))).toEqual({ name: 'Baru', category: 'promosi', doc: {} });
    expect((c[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');

    const u = stubFetch({ success: true, data: { template: RAW_ORG_TEMPLATE } });
    await designTemplatesApi.update('tpl_org_secret', buildUpdateTemplatePayload({ name: 'Ubah', category: 'promosi', thumbnailFileId: '' }));
    expect(u[0]?.url).toBe('/api/media/design-templates/tpl_org_secret');
    expect(u[0]?.init?.method).toBe('PUT');
    expect(JSON.parse(String(u[0]?.init?.body))).toEqual({ name: 'Ubah', category: 'promosi' });

    const m = stubFetch({ success: true, data: { template: RAW_ORG_TEMPLATE } });
    await designTemplatesApi.move('tpl_org_secret', null);
    expect(m[0]?.url).toBe('/api/media/design-templates/tpl_org_secret/move');
    expect(m[0]?.init?.method).toBe('PUT');
    expect(JSON.parse(String(m[0]?.init?.body))).toEqual({ folderId: null });
    expect('name' in JSON.parse(String(m[0]?.init?.body))).toBe(false);
  });

  test('402 Sections.MEDIA & 403 media dipetakan pesan manusiawi tanpa kode internal', () => {
    const pay = mapDesignTemplateError(new ApiError('PAYMENT_REQUIRED', 402), 'x');
    const perm = mapDesignTemplateError(new ApiError('FORBIDDEN', 403), 'x');
    expect(pay).toContain('Langganan aktif');
    expect(pay).toContain('pustaka template');
    expect(perm).toContain('izin');
    expect(pay).not.toContain('PAYMENT_REQUIRED');
    expect(pay).not.toContain('Sections.MEDIA');
    expect(panelView.templates.length).toBe(2);
  });
});

describe('penempatan panel pada basis route designer existing', () => {
  test('panel dipasang di /media/designer & detail ?templateId= di /media/designer/view', async () => {
    const listPage = await Bun.file(new URL('../pages/DesignerListPage.tsx', import.meta.url)).text();
    const detailPage = await Bun.file(new URL('../pages/DesignerDetailPage.tsx', import.meta.url)).text();
    const routeMap = await Bun.file(new URL('../app/route-map.ts', import.meta.url)).text();
    expect(listPage).toContain('<DesignTemplatesPanel />');
    expect(detailPage).toContain("get('templateId')");
    expect(detailPage).toContain('<DesignTemplateDetailPanel templateId={templateId} />');
    expect(routeMap).toContain("'/media/designer'");
    expect(routeMap).toContain("'/media/designer/view'");
  });
});
