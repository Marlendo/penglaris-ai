import { ApiError, apiRequest } from './client';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function dateLabel(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Tanggal tidak tersedia'
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

export const DESIGN_TEMPLATE_LIMIT = 24;

/** `id`, `folderId`, `brandProfileId`, `thumbnailFileId` hanya untuk aksi/src, bukan teks. */
export interface DesignTemplateItem {
  id: string;
  name: string;
  category: string;
  doc: Record<string, unknown>;
  docSummary: string;
  thumbnailFileId: string | null;
  isSystem: boolean;
  folderId: string | null;
  brandProfileId: string | null;
  createdAtLabel: string;
  updatedAtLabel: string;
}

export interface DesignTemplateDisplay {
  name: string;
  category: string;
  isSystem: boolean;
  docSummary: string;
  thumbnailSrc: string | null;
  updatedAtLabel: string;
}

export interface TemplateFolderNode {
  id: string;
  name: string;
  parentId: string | null;
  templateCount: number;
  childCount: number;
  children: TemplateFolderNode[];
}

export interface DesignTemplateListFilter {
  scope?: 'org';
  query?: string;
  category?: string;
  folderId?: string | null;
  sort?: 'name' | 'newest' | 'recent';
  page?: number;
  limit?: number;
}

export interface DesignTemplateListPage {
  templates: DesignTemplateItem[];
  total: number;
  page: number;
  limit: number;
}

export function normalizeDesignTemplate(payload: unknown): DesignTemplateItem | null {
  const r = record(payload);
  if (!r || typeof r.id !== 'string' || typeof r.name !== 'string' || typeof r.category !== 'string') {
    return null;
  }
  const doc = record(r.doc) || {};
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    doc,
    docSummary: Object.keys(doc).length > 0 ? 'Dokumen template tersimpan' : 'Dokumen template kosong',
    thumbnailFileId: stringOrNull(r.thumbnailFileId),
    isSystem: r.isSystem === true,
    folderId: stringOrNull(r.folderId),
    brandProfileId: stringOrNull(r.brandProfileId),
    createdAtLabel: dateLabel(r.createdAt),
    updatedAtLabel: dateLabel(r.updatedAt),
  };
}

export function normalizeDesignTemplateList(payload: unknown, filter: DesignTemplateListFilter = {}): DesignTemplateListPage {
  const r = record(payload) || {};
  return {
    templates: (Array.isArray(r.templates) ? r.templates : [])
      .map(normalizeDesignTemplate)
      .filter((t): t is DesignTemplateItem => t !== null),
    total: typeof r.total === 'number' ? r.total : 0,
    page: filter.page ?? 1,
    limit: filter.limit ?? DESIGN_TEMPLATE_LIMIT,
  };
}

export function toDesignTemplateDisplay(item: DesignTemplateItem): DesignTemplateDisplay {
  return {
    name: item.name,
    category: item.category,
    isSystem: item.isSystem,
    docSummary: item.docSummary,
    thumbnailSrc: item.thumbnailFileId
      ? `/api/files/${encodeURIComponent(item.thumbnailFileId)}/content`
      : null,
    updatedAtLabel: item.updatedAtLabel,
  };
}

/** Mode lihat tidak merender JSON doc mentah; cukup ringkasan jujur. */
export function toTemplateDetailDisplay(item: DesignTemplateItem) {
  return {
    ...toDesignTemplateDisplay(item),
    createdAtLabel: item.createdAtLabel,
  };
}

function normalizeFolderNode(payload: unknown): TemplateFolderNode | null {
  const r = record(payload);
  if (!r || typeof r.id !== 'string' || typeof r.name !== 'string') return null;
  const count = record(r._count) || {};
  return {
    id: r.id,
    name: r.name,
    parentId: stringOrNull(r.parentId),
    templateCount: typeof count.templates === 'number' ? count.templates : 0,
    childCount: typeof count.children === 'number' ? count.children : 0,
    children: (Array.isArray(r.children) ? r.children : [])
      .map(normalizeFolderNode)
      .filter((n): n is TemplateFolderNode => n !== null),
  };
}

export function normalizeTemplateFolders(payload: unknown): TemplateFolderNode[] {
  const r = record(payload) || {};
  return (Array.isArray(r.folders) ? r.folders : [])
    .map(normalizeFolderNode)
    .filter((n): n is TemplateFolderNode => n !== null);
}

export function flattenTemplateFolders(
  nodes: readonly TemplateFolderNode[],
  depth = 0,
): Array<TemplateFolderNode & { depth: number; path: string }> {
  return nodes.flatMap((node) => [
    { ...node, depth, path: node.name },
    ...flattenTemplateFolders(node.children, depth + 1).map((child) => ({
      ...child,
      path: `${node.name} / ${child.path}`,
    })),
  ]);
}

/** Parameter persis listQuerySchema BE; scope=org hanya bila toggle dipilih. */
export function buildTemplateListQuery(filter: DesignTemplateListFilter): URLSearchParams {
  const params = new URLSearchParams();
  if (filter.scope === 'org') params.set('scope', 'org');
  if (filter.query?.trim()) params.set('query', filter.query.trim());
  if (filter.category?.trim()) params.set('category', filter.category.trim());
  if (filter.folderId === 'none') params.set('folderId', 'none');
  else if (filter.folderId) params.set('folderId', filter.folderId);
  if (filter.sort) params.set('sort', filter.sort);
  if (filter.page) params.set('page', String(filter.page));
  if (filter.limit) params.set('limit', String(filter.limit));
  return params;
}

export interface TemplateFormValues {
  name: string;
  category: string;
  thumbnailFileId: string;
}

export const EMPTY_TEMPLATE_FORM: TemplateFormValues = {
  name: '',
  category: '',
  thumbnailFileId: '',
};

export interface TemplateFieldErrors {
  name?: string;
  category?: string;
  thumbnailFileId?: string;
  folderName?: string;
}

export function validateTemplateForm(form: TemplateFormValues): TemplateFieldErrors {
  const errors: TemplateFieldErrors = {};
  if (!form.name.trim()) errors.name = 'Nama template wajib diisi.';
  if (form.name.trim().length > 200) errors.name = 'Nama maksimal 200 karakter.';
  if (!form.category.trim()) errors.category = 'Kategori wajib diisi.';
  if (form.category.trim().length > 100) errors.category = 'Kategori maksimal 100 karakter.';
  if (form.thumbnailFileId.trim().length > 128) {
    errors.thumbnailFileId = 'Berkas thumbnail maksimal 128 karakter.';
  }
  return errors;
}

/** createTemplateSchema mewajibkan `doc` objek; BE 4w tidak menjalankan editor validator,
 *  sehingga `{}` adalah dokumen kosong minimal yang diterima BE. */
export function buildCreateTemplatePayload(
  form: TemplateFormValues,
  folderId?: string | null,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: form.name.trim(),
    category: form.category.trim(),
    doc: {},
  };
  if (form.thumbnailFileId.trim()) payload.thumbnailFileId = form.thumbnailFileId.trim();
  if (folderId) payload.folderId = folderId;
  return payload;
}

/** updateTemplateSchema BE tidak menerima folderId; pindah memakai /move. */
export function buildUpdateTemplatePayload(form: TemplateFormValues): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: form.name.trim(),
    category: form.category.trim(),
  };
  if (form.thumbnailFileId.trim()) payload.thumbnailFileId = form.thumbnailFileId.trim();
  return payload;
}

export function buildMoveTemplateBody(folderId: string | null): { folderId: string | null } {
  return { folderId };
}

export function buildCreateFolderPayload(name: string, parentId?: string | null): Record<string, unknown> {
  const payload: Record<string, unknown> = { name: name.trim() };
  if (parentId) payload.parentId = parentId;
  return payload;
}

export function buildUpdateFolderPayload(name: string): { name: string } {
  return { name: name.trim() };
}

export function buildDeleteFolderPath(id: string, force = false): string {
  return `/media/design-templates/folders/${encodeURIComponent(id)}${force ? '?force=true' : ''}`;
}

/** Pesan BE "Folder is not empty" -> tawarkan konfirmasi kedua dengan force=true. */
export function isFolderNotEmptyError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 400 &&
    /folder is not empty/i.test(err.rawMessage ?? '')
  );
}

export function mapDesignTemplateError(err: unknown, fallback: string): string {
  if (isFolderNotEmptyError(err)) {
    return 'Folder masih berisi template atau subfolder. Hapus isinya atau lanjutkan menghapus folder beserta isinya.';
  }
  if (err instanceof ApiError) {
    if (err.status === 402) {
      return 'Langganan aktif diperlukan untuk memakai pustaka template. Periksa halaman langganan organisasi.';
    }
    if (err.status === 403) return 'Anda tidak memiliki izin untuk mengelola template atau folder ini.';
    if (err.status === 404) return 'Template atau folder tidak ditemukan atau telah dihapus.';
    if (err.status === 400) return 'Periksa kembali isian template atau folder, lalu coba lagi.';
  }
  return fallback;
}

export const designTemplatesApi = {
  list: (filter: DesignTemplateListFilter = {}) => {
    const qs = buildTemplateListQuery(filter).toString();
    return apiRequest<unknown>(`/media/design-templates${qs ? `?${qs}` : ''}`).then((data) =>
      normalizeDesignTemplateList(data, filter),
    );
  },
  get: (id: string) =>
    apiRequest<unknown>(`/media/design-templates/${encodeURIComponent(id)}`).then((data) =>
      normalizeDesignTemplate((record(data) || {}).template),
    ),
  create: (body: Record<string, unknown>) =>
    apiRequest<unknown>('/media/design-templates', { method: 'POST', body }).then((data) =>
      normalizeDesignTemplate((record(data) || {}).template),
    ),
  update: (id: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/media/design-templates/${encodeURIComponent(id)}`, { method: 'PUT', body }).then((data) =>
      normalizeDesignTemplate((record(data) || {}).template),
    ),
  remove: (id: string) =>
    apiRequest<unknown>(`/media/design-templates/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  move: (id: string, folderId: string | null) =>
    apiRequest<unknown>(`/media/design-templates/${encodeURIComponent(id)}/move`, {
      method: 'PUT',
      body: buildMoveTemplateBody(folderId),
    }).then((data) => normalizeDesignTemplate((record(data) || {}).template)),
  folders: () => apiRequest<unknown>('/media/design-templates/folders').then(normalizeTemplateFolders),
  createFolder: (body: Record<string, unknown>) =>
    apiRequest<unknown>('/media/design-templates/folders', { method: 'POST', body }).then((data) =>
      normalizeFolderNode((record(data) || {}).folder),
    ),
  updateFolder: (id: string, body: { name: string }) =>
    apiRequest<unknown>(`/media/design-templates/folders/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body,
    }).then((data) => normalizeFolderNode((record(data) || {}).folder)),
  deleteFolder: (id: string, force = false) =>
    apiRequest<unknown>(buildDeleteFolderPath(id, force), { method: 'DELETE' }),
};
