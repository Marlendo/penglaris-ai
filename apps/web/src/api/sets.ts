import { apiRequest, ApiError } from './client';

/**
 * Kontrak BE aktual (apps/api/src/routes/sets.ts + routes/posts.ts bagian tags):
 * - GET /sets → { sets: [{id,name,content,createdAt?}] }
 * - POST /sets strict { name (1..120), content (1..10000) } → 201 { set }
 * - PUT /sets strict { id, name, content } → { set } (id hanya di body)
 * - DELETE /sets/:id → { deleted: true }
 * - GET /posts/tags → { tags: [{id,name,color}] }
 * - POST /posts/tags strict { name (1..80), color (1..32) } → 201 { tag }
 * - DELETE /posts/tags/:id → { deleted: true }
 */
export const SET_NAME_MAX = 120;
export const SET_CONTENT_MAX = 10000;
export const TAG_NAME_MAX = 80;

/** Preset warna aman yang disediakan UI; nilainya yang dikirim ke BE saat buat tag. */
export const TAG_COLOR_PRESETS = [
  '#2563EB',
  '#0D9488',
  '#16A34A',
  '#D97706',
  '#DC2626',
  '#7C3AED',
  '#DB2777',
  '#475569',
] as const;

const SAFE_HEX = /^#[0-9a-fA-F]{6}$/;

/** Hanya terima hex 6 digit; selain itu fallback netral (tidak render CSS mentah). */
export function safeHexColor(value: unknown): string | null {
  return typeof value === 'string' && SAFE_HEX.test(value) ? value : null;
}

export interface PostSet {
  id: string;
  name: string;
  content: string;
}

export interface PostSetDisplay {
  name: string;
  summary: string;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
}

export interface TagDisplay {
  name: string;
  color: string | null;
}

export function normalizeSets(payload: unknown): PostSet[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const raw = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.sets)
      ? obj.sets
      : [];
  return raw
    .map((entry): PostSet | null => {
      if (!entry || typeof entry !== 'object') return null;
      const r = entry as Record<string, unknown>;
      if (typeof r.id !== 'string' || typeof r.name !== 'string' || typeof r.content !== 'string') {
        return null;
      }
      return { id: r.id, name: r.name, content: r.content };
    })
    .filter((s): s is PostSet => s !== null);
}

export function toSetDisplay(set: PostSet): PostSetDisplay {
  const clean = set.content.replace(/\s+/g, ' ').trim();
  return {
    name: set.name,
    summary: clean.length > 140 ? `${clean.slice(0, 137)}…` : clean,
  };
}

export function normalizeTags(payload: unknown): Tag[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const raw = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.tags)
      ? obj.tags
      : [];
  return raw
    .map((entry): Tag | null => {
      if (!entry || typeof entry !== 'object') return null;
      const r = entry as Record<string, unknown>;
      if (typeof r.id !== 'string' || typeof r.name !== 'string') return null;
      return {
        id: r.id,
        name: r.name,
        color: typeof r.color === 'string' ? r.color : '',
      };
    })
    .filter((t): t is Tag => t !== null);
}

export function toTagDisplay(tag: Tag): TagDisplay {
  return { name: tag.name, color: safeHexColor(tag.color) };
}

export interface SetFormValues {
  name: string;
  content: string;
}

export interface SetFieldErrors {
  name?: string;
  content?: string;
}

export function validateSetForm(values: SetFormValues): {
  errors: SetFieldErrors;
  payload?: { name: string; content: string };
} {
  const errors: SetFieldErrors = {};
  const name = values.name.trim();
  const content = values.content.trim();
  if (!name) errors.name = 'Nama set wajib diisi.';
  else if (name.length > SET_NAME_MAX)
    errors.name = `Nama set maksimal ${SET_NAME_MAX} karakter.`;
  if (!content) errors.content = 'Isi set wajib diisi.';
  else if (content.length > SET_CONTENT_MAX)
    errors.content = `Isi set maksimal ${SET_CONTENT_MAX} karakter.`;
  if (Object.keys(errors).length) return { errors };
  return { errors, payload: { name, content } };
}

export function validateTagName(name: string): string | null {
  const clean = name.trim();
  if (!clean) return 'Nama tag wajib diisi.';
  if (clean.length > TAG_NAME_MAX) return `Nama tag maksimal ${TAG_NAME_MAX} karakter.`;
  return null;
}

export function mapSetsError(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export const setsApi = {
  list: () => apiRequest<unknown>('/sets').then(normalizeSets),
  create: (payload: { name: string; content: string }) =>
    apiRequest<unknown>('/sets', { method: 'POST', body: payload }),
  update: (id: string, payload: { name: string; content: string }) =>
    apiRequest<unknown>('/sets', { method: 'PUT', body: { id, ...payload } }),
  remove: (id: string) =>
    apiRequest<unknown>(`/sets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export const tagsApi = {
  list: () => apiRequest<unknown>('/posts/tags').then(normalizeTags),
  create: (payload: { name: string; color: string }) =>
    apiRequest<unknown>('/posts/tags', { method: 'POST', body: payload }),
  remove: (id: string) =>
    apiRequest<unknown>(`/posts/tags/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
