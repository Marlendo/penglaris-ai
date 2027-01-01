import { useEffect, useMemo, useState } from 'react';
import { LinkButton } from '../ui/button';
import { Badge } from '../ui/button';
import { Button } from '../ui/form/button';
import { EmptyState } from '../ui/empty-state';
import { PageSkeleton } from '../States';
import {
  DESIGN_TEMPLATE_LIMIT,
  buildCreateFolderPayload,
  buildCreateTemplatePayload,
  buildUpdateFolderPayload,
  buildUpdateTemplatePayload,
  designTemplatesApi,
  flattenTemplateFolders,
  isFolderNotEmptyError,
  mapDesignTemplateError,
  toDesignTemplateDisplay,
  validateTemplateForm,
  type DesignTemplateItem,
  type DesignTemplateListFilter,
  type TemplateFieldErrors,
  type TemplateFolderNode,
  type TemplateFormValues,
} from '../../api/design-templates';
import {
  useDesignTemplatesQuery,
  useTemplateFoldersQuery,
} from '../../hooks/use-design-template-queries';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import { TemplateThumbnail } from './TemplateThumbnail';

/** Copy jujur: tanpa editor visual, tanpa ekspor atau render. */
export const TEMPLATE_LIBRARY_COPY =
  'Pustaka template tersimpan sebagai dokumen untuk organisasi. Editor visual, pembuatan desain dari template, serta ekspor belum tersedia.';

const EMPTY_FORM: TemplateFormValues = { name: '', category: '', thumbnailFileId: '' };
const EMPTY_FOLDER_FORM = { name: '', parentId: '' };

export interface TemplateFilterState {
  appliedQuery: string;
  queryInput: string;
  category: string;
  scopeOrg: boolean;
  folderId: string;
  sort: 'name' | 'newest' | 'recent';
  page: number;
}

export const INITIAL_TEMPLATE_FILTER: TemplateFilterState = {
  appliedQuery: '',
  queryInput: '',
  category: '',
  scopeOrg: false,
  folderId: 'all',
  sort: 'newest',
  page: 1,
};

export function toTemplateListFilter(state: TemplateFilterState): DesignTemplateListFilter {
  return {
    ...(state.scopeOrg ? { scope: 'org' as const } : {}),
    ...(state.appliedQuery.trim() ? { query: state.appliedQuery.trim() } : {}),
    ...(state.category.trim() ? { category: state.category.trim() } : {}),
    ...(state.folderId === 'all' ? {} : { folderId: state.folderId }),
    sort: state.sort,
    page: state.page,
    limit: DESIGN_TEMPLATE_LIMIT,
  };
}

type ActionBusy = 'template' | 'folder' | null;

export interface DesignTemplatesPanelViewProps {
  templatesStatus: 'loading' | 'ready' | 'empty' | 'error';
  templatesError: string | null;
  onTemplatesRetry: () => void;
  templates: readonly DesignTemplateItem[];
  total: number;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  foldersStatus: 'loading' | 'ready' | 'empty' | 'error';
  foldersError: string | null;
  onFoldersRetry: () => void;
  folders: readonly TemplateFolderNode[];
  filter: TemplateFilterState;
  knownCategories: readonly string[];
  onFilterChange: (patch: Partial<TemplateFilterState>) => void;
  onApplySearch: () => void;
  actionError: string | null;
  actionSuccess: string | null;
  busy: ActionBusy;
  createForm: TemplateFormValues;
  createErrors: TemplateFieldErrors;
  onCreateFormChange: (form: TemplateFormValues) => void;
  onCreateSubmit: () => void;
  editTargetId: string | null;
  editForm: TemplateFormValues;
  editErrors: TemplateFieldErrors;
  onStartEdit: (item: DesignTemplateItem) => void;
  onEditFormChange: (form: TemplateFormValues) => void;
  onCancelEdit: () => void;
  onEditSubmit: () => void;
  moveTargetId: string | null;
  moveFolderId: string;
  onStartMove: (item: DesignTemplateItem) => void;
  onMoveFolderIdChange: (folderId: string) => void;
  onCancelMove: () => void;
  onMoveSubmit: () => void;
  confirmDeleteTemplateId: string | null;
  onConfirmDeleteTemplateChange: (id: string | null) => void;
  onDeleteTemplate: () => void;
  folderForm: { name: string; parentId: string };
  folderErrors: TemplateFieldErrors;
  onFolderFormChange: (form: { name: string; parentId: string }) => void;
  onCreateFolder: () => void;
  renameFolderId: string | null;
  renameFolderName: string;
  onStartRenameFolder: (folder: TemplateFolderNode) => void;
  onRenameFolderNameChange: (name: string) => void;
  onCancelRenameFolder: () => void;
  onRenameFolderSubmit: () => void;
  confirmDeleteFolderId: string | null;
  forceDeletePrompt: boolean;
  onConfirmDeleteFolderChange: (id: string | null) => void;
  onDeleteFolder: () => void;
  onForceDeleteFolder: () => void;
  onCancelDeleteFolder: () => void;
}

/** Tampilan murni pustaka template + folder; aksi sistem disembunyikan via isSystem. */
export function DesignTemplatesPanelView(props: DesignTemplatesPanelViewProps) {
  const {
    templatesStatus, templatesError, onTemplatesRetry, templates, total, page, totalPages, onPageChange,
    foldersStatus, foldersError, onFoldersRetry, folders,
    filter, knownCategories, onFilterChange, onApplySearch,
    actionError, actionSuccess, busy,
    createForm, createErrors, onCreateFormChange, onCreateSubmit,
    editTargetId, editForm, editErrors, onStartEdit, onEditFormChange, onCancelEdit, onEditSubmit,
    moveTargetId, moveFolderId, onStartMove, onMoveFolderIdChange, onCancelMove, onMoveSubmit,
    confirmDeleteTemplateId, onConfirmDeleteTemplateChange, onDeleteTemplate,
    folderForm, folderErrors, onFolderFormChange, onCreateFolder,
    renameFolderId, renameFolderName, onStartRenameFolder, onRenameFolderNameChange,
    onCancelRenameFolder, onRenameFolderSubmit,
    confirmDeleteFolderId, forceDeletePrompt, onConfirmDeleteFolderChange,
    onDeleteFolder, onForceDeleteFolder, onCancelDeleteFolder,
  } = props;

  const flatFolders = useMemo(() => flattenTemplateFolders(folders), [folders]);
  const folderNameOf = (id: string | null) =>
    id ? flatFolders.find((f) => f.id === id)?.name || 'Folder' : 'Tanpa folder';
  const confirmDeleteFolder = flatFolders.find((f) => f.id === confirmDeleteFolderId);
  const confirmDeleteTemplate = templates.find((t) => t.id === confirmDeleteTemplateId);

  const renderFolderNodes = (nodes: readonly TemplateFolderNode[]) => (
    <ul className="space-y-1">
      {nodes.map((node) => (
        <li key={node.id}>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-hover">
            <button
              type="button"
              onClick={() => onFilterChange({ folderId: node.id, page: 1 })}
              aria-current={filter.folderId === node.id ? 'true' : undefined}
              className={[
                'min-w-0 flex-1 text-left text-sm',
                filter.folderId === node.id ? 'font-bold text-brand-ink' : 'font-medium text-ink hover:underline',
              ].join(' ')}
            >
              {node.name}
              <span className="ml-2 text-xs font-normal text-ink-muted">
                {node.templateCount} template · {node.childCount} subfolder
              </span>
            </button>
            {renameFolderId === node.id ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  aria-label={`Nama baru folder ${node.name}`}
                  value={renameFolderName}
                  onChange={(e) => onRenameFolderNameChange(e.target.value)}
                  className="h-9 rounded-lg border border-line bg-panel px-2 text-sm text-ink"
                />
                <Button secondary disabled={busy !== null} onClick={onRenameFolderSubmit}>Simpan</Button>
                <Button secondary disabled={busy !== null} onClick={onCancelRenameFolder}>Batal</Button>
              </div>
            ) : (
              <div className="flex gap-1">
                <Button secondary onClick={() => onStartRenameFolder(node)}>Ubah nama</Button>
                <Button secondary onClick={() => onConfirmDeleteFolderChange(node.id)}>Hapus</Button>
              </div>
            )}
          </div>
          {node.children.length > 0 && (
            <div className="ml-4 border-l border-line-soft pl-2">
              {renderFolderNodes(node.children)}
            </div>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <section aria-labelledby="pustaka-template" className="space-y-6 border-t border-line-soft pt-10">
      <header className="space-y-3">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Pustaka template
        </p>
        <h2 id="pustaka-template" className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          Template desain dan folder
        </h2>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{TEMPLATE_LIBRARY_COPY}</p>
      </header>

      {actionSuccess && <p role="status" className="text-sm font-medium text-positive">{actionSuccess}</p>}
      {actionError && <SettingsErrorBox message={actionError} />}

      <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside aria-label="Folder template" className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h3 className="text-base font-bold text-ink">Folder</h3>
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => onFilterChange({ folderId: 'all', page: 1 })}
              aria-current={filter.folderId === 'all' ? 'true' : undefined}
              className={[
                'rounded-lg px-2 py-1.5 text-left text-sm',
                filter.folderId === 'all' ? 'font-bold text-brand-ink bg-brand-tint' : 'font-medium text-ink hover:bg-hover',
              ].join(' ')}
            >
              Semua folder
            </button>
            <button
              type="button"
              onClick={() => onFilterChange({ folderId: 'none', page: 1 })}
              aria-current={filter.folderId === 'none' ? 'true' : undefined}
              className={[
                'rounded-lg px-2 py-1.5 text-left text-sm',
                filter.folderId === 'none' ? 'font-bold text-brand-ink bg-brand-tint' : 'font-medium text-ink hover:bg-hover',
              ].join(' ')}
            >
              Tanpa folder
            </button>
          </div>

          {foldersStatus === 'loading' && <PageSkeleton />}
          {foldersStatus === 'error' && (
            <SettingsErrorBox message={foldersError} onRetry={onFoldersRetry} />
          )}
          {foldersStatus === 'empty' && (
            <p className="text-xs text-ink-muted">Belum ada folder tersimpan.</p>
          )}
          {foldersStatus === 'ready' && renderFolderNodes(folders)}

          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              onCreateFolder();
            }}
            className="space-y-2 border-t border-line-soft pt-4"
          >
            <p className="text-sm font-semibold text-ink">Buat folder</p>
            <input
              aria-label="Nama folder baru"
              value={folderForm.name}
              onChange={(e) => onFolderFormChange({ ...folderForm, name: e.target.value })}
              placeholder="Nama folder"
              aria-invalid={folderErrors.folderName ? true : undefined}
              className="h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {folderErrors.folderName && <p className="text-xs text-danger">{folderErrors.folderName}</p>}
            <select
              aria-label="Folder induk"
              value={folderForm.parentId}
              onChange={(e) => onFolderFormChange({ ...folderForm, parentId: e.target.value })}
              className="h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            >
              <option value="">Tanpa folder induk</option>
              {flatFolders.map((folder) => (
                <option key={folder.id} value={folder.id}>{folder.path}</option>
              ))}
            </select>
            <Button type="submit" secondary disabled={busy !== null} loading={busy === 'folder'}>
              Buat folder
            </Button>
          </form>

          <p className="text-xs text-ink-muted">
            Memilih folder hanya menampilkan template organisasi di dalamnya.
          </p>
        </aside>

        <div className="space-y-6">
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-panel p-4 shadow-panel">
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                onApplySearch();
              }}
              className="min-w-[180px] flex-1 space-y-1"
            >
              <label htmlFor="template-query" className="text-sm font-semibold text-ink">
                Cari template
              </label>
              <input
                id="template-query"
                value={filter.queryInput}
                onChange={(e) => onFilterChange({ queryInput: e.target.value })}
                placeholder="Nama atau kategori"
                className="mt-1 h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              />
            </form>
            <div className="space-y-1">
              <label htmlFor="template-category" className="text-sm font-semibold text-ink">
                Kategori
              </label>
              <select
                id="template-category"
                value={filter.category}
                onChange={(e) => onFilterChange({ category: e.target.value, page: 1 })}
                className="mt-1 h-10 rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              >
                <option value="">Semua kategori</option>
                {knownCategories.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="template-sort" className="text-sm font-semibold text-ink">
                Urutan
              </label>
              <select
                id="template-sort"
                value={filter.sort}
                onChange={(e) => onFilterChange({ sort: e.target.value as TemplateFilterState['sort'], page: 1 })}
                className="mt-1 h-10 rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              >
                <option value="newest">Terbaru dibuat</option>
                <option value="recent">Terbaru diperbarui</option>
                <option value="name">Nama A–Z</option>
              </select>
            </div>
            <Button secondary onClick={onApplySearch}>Cari</Button>
          </div>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Cakupan template">
            <Button
              secondary={!filter.scopeOrg}
              onClick={() => onFilterChange({ scopeOrg: false, folderId: 'all', page: 1 })}
            >
              Semua template
            </Button>
            <Button
              secondary={filter.scopeOrg}
              onClick={() => onFilterChange({ scopeOrg: true, folderId: 'all', page: 1 })}
            >
              Template organisasi
            </Button>
            {filter.folderId !== 'all' && (
              <span className="text-xs text-ink-muted">
                Folder: {filter.folderId === 'none' ? 'Tanpa folder' : folderNameOf(filter.folderId)}
              </span>
            )}
          </div>

          {templatesStatus === 'loading' && <PageSkeleton />}
          {templatesStatus === 'error' && (
            <SettingsErrorBox message={templatesError} onRetry={onTemplatesRetry} />
          )}
          {templatesStatus === 'empty' && (
            <EmptyState
              title="Belum ada template yang cocok"
              description="Ubah pencarian, kategori, atau pilihan folder, atau simpan template baru di bawah."
            />
          )}
          {templatesStatus === 'ready' && templates.length > 0 && (
            <>
              <ul className="grid gap-4 sm:grid-cols-2">
                {templates.map((item) => {
                  const view = toDesignTemplateDisplay(item);
                  return (
                    <li
                      key={item.id}
                      className="space-y-3 rounded-xl border border-line-soft bg-panel p-4 shadow-panel"
                    >
                      <TemplateThumbnail src={view.thumbnailSrc} name={view.name} />
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-ink">{view.name}</h3>
                          {view.isSystem && <Badge>Template sistem</Badge>}
                        </div>
                        <p className="text-xs text-ink-muted">{view.category}</p>
                        <p className="text-xs text-ink-muted">{view.docSummary}</p>
                        <p className="text-xs text-ink-muted">Diperbarui {view.updatedAtLabel}</p>
                      </div>

                      {editTargetId === item.id ? (
                        <form noValidate onSubmit={(e) => { e.preventDefault(); onEditSubmit(); }} className="space-y-2">
                          <input
                            aria-label="Nama template"
                            value={editForm.name}
                            onChange={(e) => onEditFormChange({ ...editForm, name: e.target.value })}
                            aria-invalid={editErrors.name ? true : undefined}
                            className="h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                          />
                          {editErrors.name && <p className="text-xs text-danger">{editErrors.name}</p>}
                          <input
                            aria-label="Kategori template"
                            value={editForm.category}
                            onChange={(e) => onEditFormChange({ ...editForm, category: e.target.value })}
                            aria-invalid={editErrors.category ? true : undefined}
                            className="h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                          />
                          {editErrors.category && <p className="text-xs text-danger">{editErrors.category}</p>}
                          <input
                            aria-label="Id berkas thumbnail"
                            value={editForm.thumbnailFileId}
                            onChange={(e) => onEditFormChange({ ...editForm, thumbnailFileId: e.target.value })}
                            placeholder="Id berkas thumbnail (opsional)"
                            aria-invalid={editErrors.thumbnailFileId ? true : undefined}
                            className="h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                          />
                          {editErrors.thumbnailFileId && <p className="text-xs text-danger">{editErrors.thumbnailFileId}</p>}
                          <div className="flex flex-wrap gap-2">
                            <Button type="submit" disabled={busy !== null} loading={busy === 'template'}>Simpan perubahan</Button>
                            <Button type="button" secondary disabled={busy !== null} onClick={onCancelEdit}>Batal</Button>
                          </div>
                        </form>
                      ) : moveTargetId === item.id ? (
                        <div className="space-y-2">
                          <label htmlFor={`pindah-${item.id}`} className="text-sm font-semibold text-ink">
                            Pindahkan ke folder
                          </label>
                          <select
                            id={`pindah-${item.id}`}
                            value={moveFolderId}
                            onChange={(e) => onMoveFolderIdChange(e.target.value)}
                            className="h-10 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                          >
                            <option value="">Tanpa folder</option>
                            {flatFolders.map((folder) => (
                              <option key={folder.id} value={folder.id}>{folder.path}</option>
                            ))}
                          </select>
                          <div className="flex flex-wrap gap-2">
                            <Button disabled={busy !== null} loading={busy === 'template'} onClick={onMoveSubmit}>
                              Simpan pemindahan
                            </Button>
                            <Button secondary disabled={busy !== null} onClick={onCancelMove}>Batal</Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <LinkButton
                            to={`/media/designer/view?templateId=${encodeURIComponent(item.id)}`}
                            variant="secondary"
                          >
                            Lihat detail
                          </LinkButton>
                          {!view.isSystem && (
                            <>
                              <Button secondary disabled={busy !== null} onClick={() => onStartEdit(item)}>
                                Ubah
                              </Button>
                              <Button secondary disabled={busy !== null} onClick={() => onStartMove(item)}>
                                Pindah
                              </Button>
                              <Button
                                secondary
                                disabled={busy !== null}
                                onClick={() => onConfirmDeleteTemplateChange(item.id)}
                              >
                                Hapus
                              </Button>
                            </>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4 text-sm text-ink-muted">
                <span>Halaman {page} dari {totalPages} · {total} template</span>
                <div className="flex gap-2">
                  <Button secondary disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
                    Sebelumnya
                  </Button>
                  <Button secondary disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
                    Berikutnya
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onCreateSubmit();
        }}
        className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel"
      >
        <div className="space-y-1">
          <h3 className="text-lg font-bold tracking-tight text-ink">Simpan template baru</h3>
          <p className="text-xs leading-5 text-ink-muted">
            Dokumen template disimpan kosong; editor visual belum tersedia untuk mengisi desain.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="template-baru-nama" className="text-sm font-semibold text-ink">Nama</label>
            <input
              id="template-baru-nama"
              value={createForm.name}
              onChange={(e) => onCreateFormChange({ ...createForm, name: e.target.value })}
              aria-invalid={createErrors.name ? true : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {createErrors.name && <p className="mt-1 text-xs text-danger">{createErrors.name}</p>}
          </div>
          <div>
            <label htmlFor="template-baru-kategori" className="text-sm font-semibold text-ink">Kategori</label>
            <input
              id="template-baru-kategori"
              value={createForm.category}
              onChange={(e) => onCreateFormChange({ ...createForm, category: e.target.value })}
              aria-invalid={createErrors.category ? true : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {createErrors.category && <p className="mt-1 text-xs text-danger">{createErrors.category}</p>}
          </div>
          <div>
            <label htmlFor="template-baru-thumbnail" className="text-sm font-semibold text-ink">
              Id berkas thumbnail (opsional)
            </label>
            <input
              id="template-baru-thumbnail"
              value={createForm.thumbnailFileId}
              onChange={(e) => onCreateFormChange({ ...createForm, thumbnailFileId: e.target.value })}
              aria-invalid={createErrors.thumbnailFileId ? true : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {createErrors.thumbnailFileId && <p className="mt-1 text-xs text-danger">{createErrors.thumbnailFileId}</p>}
          </div>
        </div>
        <Button type="submit" disabled={busy !== null} loading={busy === 'template'}>
          Simpan template
        </Button>
      </form>

      {confirmDeleteTemplate && (
        <section role="dialog" aria-labelledby="konfirmasi-hapus-template" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h3 id="konfirmasi-hapus-template" className="text-base font-bold text-ink">
            Hapus template {confirmDeleteTemplate.name}?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Template akan dihapus dari daftar organisasi.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={busy !== null} loading={busy === 'template'} onClick={onDeleteTemplate}>
              Ya, hapus template
            </Button>
            <Button secondary disabled={busy !== null} onClick={() => onConfirmDeleteTemplateChange(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}

      {confirmDeleteFolder && (
        <section role="dialog" aria-labelledby="konfirmasi-hapus-folder" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h3 id="konfirmasi-hapus-folder" className="text-base font-bold text-ink">
            {forceDeletePrompt
              ? `Hapus folder ${confirmDeleteFolder.name} beserta isinya?`
              : `Hapus folder ${confirmDeleteFolder.name}?`}
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            {forceDeletePrompt
              ? 'Folder akan dihapus. Template dan subfolder di dalamnya akan dilepaskan ke daftar utama, bukan dihapus.'
              : 'Folder kosong akan dihapus dari organisasi.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {forceDeletePrompt ? (
              <Button danger disabled={busy !== null} loading={busy === 'folder'} onClick={onForceDeleteFolder}>
                Ya, hapus folder beserta isinya
              </Button>
            ) : (
              <Button danger disabled={busy !== null} loading={busy === 'folder'} onClick={onDeleteFolder}>
                Ya, hapus folder
              </Button>
            )}
            <Button secondary disabled={busy !== null} onClick={onCancelDeleteFolder}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </section>
  );
}

/** Wiring state & mutasi; selalu refetch setelah aksi berhasil (tanpa optimistic update). */
export function DesignTemplatesPanel() {
  const [filter, setFilter] = useState<TemplateFilterState>(INITIAL_TEMPLATE_FILTER);
  const templates = useDesignTemplatesQuery(toTemplateListFilter(filter));
  const folders = useTemplateFoldersQuery();

  const [knownCategories, setKnownCategories] = useState<string[]>([]);
  useEffect(() => {
    const data = templates.data;
    if (!data) return;
    setKnownCategories((prev) => {
      const next = new Set(prev);
      for (const item of data.templates) next.add(item.category);
      const merged = [...next].sort((a, b) => a.localeCompare(b, 'id'));
      return merged.length === prev.length && merged.every((c, i) => c === prev[i]) ? prev : merged;
    });
  }, [templates.data]);
  const [createForm, setCreateForm] = useState<TemplateFormValues>(EMPTY_FORM);
  const [createErrors, setCreateErrors] = useState<TemplateFieldErrors>({});
  const [editTargetId, setEditTargetId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<TemplateFormValues>(EMPTY_FORM);
  const [editErrors, setEditErrors] = useState<TemplateFieldErrors>({});
  const [moveTargetId, setMoveTargetId] = useState<string | null>(null);
  const [moveFolderId, setMoveFolderId] = useState('');
  const [confirmDeleteTemplateId, setConfirmDeleteTemplateId] = useState<string | null>(null);
  const [folderForm, setFolderForm] = useState(EMPTY_FOLDER_FORM);
  const [folderErrors, setFolderErrors] = useState<TemplateFieldErrors>({});
  const [renameFolderId, setRenameFolderId] = useState<string | null>(null);
  const [renameFolderName, setRenameFolderName] = useState('');
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<string | null>(null);
  const [forceDeletePrompt, setForceDeletePrompt] = useState(false);
  const [busy, setBusy] = useState<ActionBusy>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const refetchAll = async () => {
    const [freshTemplates] = await Promise.all([templates.refetch(), folders.refetch()]);
    const categories = new Set(knownCategories);
    for (const item of freshTemplates?.templates ?? []) categories.add(item.category);
    setKnownCategories([...categories].sort((a, b) => a.localeCompare(b, 'id')));
  };

  const onFilterChange = (patch: Partial<TemplateFilterState>) =>
    setFilter((prev) => ({ ...prev, ...patch }));

  const runAction = async (operation: () => Promise<void>, okMessage: string, failMessage: string) => {
    setActionError(null);
    setActionSuccess(null);
    setBusy('template');
    try {
      await operation();
      setActionSuccess(okMessage);
      await refetchAll();
    } catch (err) {
      setActionError(mapDesignTemplateError(err, failMessage));
    } finally {
      setBusy(null);
    }
  };

  const handleCreate = () => {
    const errors = validateTemplateForm(createForm);
    setCreateErrors(errors);
    if (Object.keys(errors).length) return;
    void runAction(
      async () => {
        await designTemplatesApi.create(
          buildCreateTemplatePayload(createForm, filter.folderId !== 'all' && filter.folderId !== 'none' ? filter.folderId : null),
        );
        setCreateForm(EMPTY_FORM);
      },
      'Template berhasil disimpan.',
      'Template belum dapat disimpan. Coba lagi.',
    );
  };

  const handleEdit = () => {
    if (!editTargetId) return;
    const errors = validateTemplateForm(editForm);
    setEditErrors(errors);
    if (Object.keys(errors).length) return;
    void runAction(
      async () => {
        await designTemplatesApi.update(editTargetId, buildUpdateTemplatePayload(editForm));
        setEditTargetId(null);
        setEditForm(EMPTY_FORM);
      },
      'Template berhasil diperbarui.',
      'Template belum dapat diperbarui. Coba lagi.',
    );
  };

  const handleMove = () => {
    if (!moveTargetId) return;
    void runAction(
      async () => {
        await designTemplatesApi.move(moveTargetId, moveFolderId || null);
        setMoveTargetId(null);
        setMoveFolderId('');
      },
      'Template berhasil dipindahkan.',
      'Template belum dapat dipindahkan. Coba lagi.',
    );
  };

  const handleDeleteTemplate = () => {
    if (!confirmDeleteTemplateId) return;
    void runAction(
      async () => {
        await designTemplatesApi.remove(confirmDeleteTemplateId);
        setConfirmDeleteTemplateId(null);
      },
      'Template berhasil dihapus.',
      'Template belum dapat dihapus. Coba lagi.',
    );
  };

  const handleCreateFolder = () => {
    const errors: TemplateFieldErrors = {};
    if (!folderForm.name.trim()) errors.folderName = 'Nama folder wajib diisi.';
    if (folderForm.name.trim().length > 100) errors.folderName = 'Nama maksimal 100 karakter.';
    setFolderErrors(errors);
    if (Object.keys(errors).length) return;
    setActionError(null);
    setActionSuccess(null);
    setBusy('folder');
    void (async () => {
      try {
        await designTemplatesApi.createFolder(
          buildCreateFolderPayload(folderForm.name, folderForm.parentId || null),
        );
        setFolderForm(EMPTY_FOLDER_FORM);
        setActionSuccess('Folder berhasil dibuat.');
        await refetchAll();
      } catch (err) {
        setActionError(mapDesignTemplateError(err, 'Folder belum dapat dibuat. Coba lagi.'));
      } finally {
        setBusy(null);
      }
    })();
  };

  const handleRenameFolder = () => {
    if (!renameFolderId) return;
    const errors: TemplateFieldErrors = {};
    if (!renameFolderName.trim()) errors.folderName = 'Nama folder wajib diisi.';
    if (renameFolderName.trim().length > 100) errors.folderName = 'Nama maksimal 100 karakter.';
    setFolderErrors(errors);
    if (Object.keys(errors).length) return;
    setActionError(null);
    setActionSuccess(null);
    setBusy('folder');
    void (async () => {
      try {
        await designTemplatesApi.updateFolder(renameFolderId, buildUpdateFolderPayload(renameFolderName));
        setRenameFolderId(null);
        setRenameFolderName('');
        setFolderErrors({});
        setActionSuccess('Nama folder berhasil diperbarui.');
        await refetchAll();
      } catch (err) {
        setActionError(mapDesignTemplateError(err, 'Nama folder belum dapat diperbarui. Coba lagi.'));
      } finally {
        setBusy(null);
      }
    })();
  };

  const deleteFolderWithForce = async (id: string, force: boolean) => {
    setActionError(null);
    setActionSuccess(null);
    setBusy('folder');
    try {
      await designTemplatesApi.deleteFolder(id, force);
      setConfirmDeleteFolderId(null);
      setForceDeletePrompt(false);
      setActionSuccess('Folder berhasil dihapus.');
      if (filter.folderId === id) setFilter((prev) => ({ ...prev, folderId: 'all', page: 1 }));
      await refetchAll();
    } catch (err) {
      if (!force && isFolderNotEmptyError(err)) {
        setForceDeletePrompt(true);
        setActionError(mapDesignTemplateError(err, 'Folder belum dapat dihapus. Coba lagi.'));
      } else {
        setActionError(mapDesignTemplateError(err, 'Folder belum dapat dihapus. Coba lagi.'));
      }
    } finally {
      setBusy(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil((templates.data?.total ?? 0) / DESIGN_TEMPLATE_LIMIT));

  return (
    <DesignTemplatesPanelView
      templatesStatus={templates.status}
      templatesError={templates.error ? mapDesignTemplateError(templates.error, 'Daftar template belum dapat dimuat.') : null}
      onTemplatesRetry={templates.retry}
      templates={templates.data?.templates ?? []}
      total={templates.data?.total ?? 0}
      page={filter.page}
      totalPages={totalPages}
      onPageChange={(page) => onFilterChange({ page })}
      foldersStatus={folders.status}
      foldersError={folders.error ? mapDesignTemplateError(folders.error, 'Daftar folder belum dapat dimuat.') : null}
      onFoldersRetry={folders.retry}
      folders={folders.data ?? []}
      filter={filter}
      knownCategories={knownCategories}
      onFilterChange={onFilterChange}
      onApplySearch={() => onFilterChange({ appliedQuery: filter.queryInput, page: 1 })}
      actionError={actionError}
      actionSuccess={actionSuccess}
      busy={busy}
      createForm={createForm}
      createErrors={createErrors}
      onCreateFormChange={(next) => { setCreateForm(next); setCreateErrors({}); }}
      onCreateSubmit={handleCreate}
      editTargetId={editTargetId}
      editForm={editForm}
      editErrors={editErrors}
      onStartEdit={(item) => {
        setEditTargetId(item.id);
        setMoveTargetId(null);
        setEditForm({
          name: item.name,
          category: item.category,
          thumbnailFileId: item.thumbnailFileId ?? '',
        });
        setEditErrors({});
      }}
      onEditFormChange={(next) => { setEditForm(next); setEditErrors({}); }}
      onCancelEdit={() => { setEditTargetId(null); setEditErrors({}); }}
      onEditSubmit={handleEdit}
      moveTargetId={moveTargetId}
      moveFolderId={moveFolderId}
      onStartMove={(item) => {
        setMoveTargetId(item.id);
        setEditTargetId(null);
        setMoveFolderId(item.folderId ?? '');
      }}
      onMoveFolderIdChange={setMoveFolderId}
      onCancelMove={() => { setMoveTargetId(null); setMoveFolderId(''); }}
      onMoveSubmit={handleMove}
      confirmDeleteTemplateId={confirmDeleteTemplateId}
      onConfirmDeleteTemplateChange={setConfirmDeleteTemplateId}
      onDeleteTemplate={handleDeleteTemplate}
      folderForm={folderForm}
      folderErrors={folderErrors}
      onFolderFormChange={(next) => { setFolderForm(next); setFolderErrors({}); }}
      onCreateFolder={handleCreateFolder}
      renameFolderId={renameFolderId}
      renameFolderName={renameFolderName}
      onStartRenameFolder={(folder) => {
        setRenameFolderId(folder.id);
        setRenameFolderName(folder.name);
        setFolderErrors({});
      }}
      onRenameFolderNameChange={(name) => { setRenameFolderName(name); setFolderErrors({}); }}
      onCancelRenameFolder={() => { setRenameFolderId(null); setFolderErrors({}); }}
      onRenameFolderSubmit={handleRenameFolder}
      confirmDeleteFolderId={confirmDeleteFolderId}
      forceDeletePrompt={forceDeletePrompt}
      onConfirmDeleteFolderChange={(id) => {
        setConfirmDeleteFolderId(id);
        setForceDeletePrompt(false);
        setFolderErrors({});
      }}
      onDeleteFolder={() => {
        if (confirmDeleteFolderId) void deleteFolderWithForce(confirmDeleteFolderId, false);
      }}
      onForceDeleteFolder={() => {
        if (confirmDeleteFolderId) void deleteFolderWithForce(confirmDeleteFolderId, true);
      }}
      onCancelDeleteFolder={() => {
        setConfirmDeleteFolderId(null);
        setForceDeletePrompt(false);
      }}
    />
  );
}
