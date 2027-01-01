import { apiRequest, ApiError } from './client';

/**
 * Kontrak BE 4d (apps/api/src/routes/files.ts + file-service.ts):
 * - GET /files/folders → { folders: [metadata] }
 * - POST /files/folders strict: { name (1..100), parentId?, description?, color? }
 * - PATCH|PUT /files/folders/:id strict: { name?, description?, color? }
 * - DELETE /files/folders/:id?force=true → force memindahkan berkas & subfolder ke akar.
 */
export interface Folder {
  id: string;
  name: string;
  parentId?: string | null;
  description?: string | null;
  color?: string | null;
  fileCount?: number;
  childCount?: number;
}

/** `id` hanya untuk navigasi/value internal, tidak pernah dirender. */
export interface FolderDisplay {
  id: string;
  name: string;
  fileCount: number;
  childCount: number;
}

export function toFolderDisplay(raw: Folder): FolderDisplay {
  return {
    id: raw.id,
    name: raw.name,
    fileCount: typeof raw.fileCount === 'number' ? raw.fileCount : 0,
    childCount: typeof raw.childCount === 'number' ? raw.childCount : 0,
  };
}

export function normalizeFolders(payload: unknown): FolderDisplay[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const data = obj && !Array.isArray(obj.folders) && obj.data ? obj.data : payload;
  const container = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  const list = Array.isArray(data)
    ? data
    : container && Array.isArray(container.folders)
      ? container.folders
      : [];
  return list
    .filter(
      (item): item is Folder =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as Folder).id === 'string' &&
        typeof (item as Folder).name === 'string',
    )
    .map(toFolderDisplay);
}

export function validateFolderName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Nama folder wajib diisi.';
  if (trimmed.length > 100) return 'Nama folder maksimal 100 karakter.';
  return null;
}

export function buildCreateFolderInput(name: string) {
  return { name: name.trim() };
}

export function mapFolderFieldError(error: ApiError): { name?: string } | null {
  if (error.code === 'VALIDATION_ERROR' && error.status === 400) {
    return { name: error.message };
  }
  return null;
}

export const folderApi = {
  list: () => apiRequest<unknown>('/files/folders').then(normalizeFolders),
  create: (name: string) =>
    apiRequest<unknown>('/files/folders', {
      method: 'POST',
      body: buildCreateFolderInput(name),
    }),
  rename: (id: string, name: string) =>
    apiRequest<unknown>(`/files/folders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { name: name.trim() },
    }),
  remove: (id: string, force = false) =>
    apiRequest<unknown>(
      `/files/folders/${encodeURIComponent(id)}${force ? '?force=true' : ''}`,
      { method: 'DELETE' },
    ),
};
