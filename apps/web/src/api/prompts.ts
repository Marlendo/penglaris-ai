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

export interface PromptTemplateItem {
  key: string;
  content: string;
  createdAtLabel: string;
  updatedAtLabel: string;
}

export interface PromptTemplateDisplay {
  key: string;
  excerpt: string;
  updatedAtLabel: string;
}

export interface PromptLibraryItem {
  id: string;
  title: string;
  content: string;
  createdAtLabel: string;
  updatedAtLabel: string;
}

export interface PromptLibraryDisplay {
  /** Hanya untuk kunci daftar & target aksi, tidak pernah dirender. */
  id: string;
  title: string;
  excerpt: string;
  createdAtLabel: string;
}

function excerpt(raw: string, max = 160): string {
  const clean = raw.trim().replace(/\s+/g, ' ');
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Template sistem org=null tidak pernah muncul di respons GET org. */
export function normalizePromptTemplates(payload: unknown): PromptTemplateItem[] {
  const r = record(payload) || {};
  return (Array.isArray(r.templates) ? r.templates : [])
    .flatMap((row): PromptTemplateItem[] => {
      const t = record(row);
      if (!t || typeof t.key !== 'string' || typeof t.content !== 'string') return [];
      return [{
        key: t.key,
        content: t.content,
        createdAtLabel: dateLabel(t.createdAt),
        updatedAtLabel: dateLabel(t.updatedAt),
      }];
    });
}

export function toPromptTemplateDisplay(item: PromptTemplateItem): PromptTemplateDisplay {
  return {
    key: item.key,
    excerpt: excerpt(item.content),
    updatedAtLabel: item.updatedAtLabel,
  };
}

export function normalizePromptLibrary(payload: unknown): PromptLibraryItem[] {
  const r = record(payload) || {};
  return (Array.isArray(r.items) ? r.items : [])
    .flatMap((row): PromptLibraryItem[] => {
      const t = record(row);
      if (!t || typeof t.id !== 'string' || typeof t.title !== 'string' || typeof t.content !== 'string') return [];
      return [{
        id: t.id,
        title: t.title,
        content: t.content,
        createdAtLabel: dateLabel(t.createdAt),
        updatedAtLabel: dateLabel(t.updatedAt),
      }];
    });
}

export function toPromptLibraryDisplay(item: PromptLibraryItem): PromptLibraryDisplay {
  return {
    id: item.id,
    title: item.title,
    excerpt: excerpt(item.content),
    createdAtLabel: item.createdAtLabel,
  };
}

export function validatePromptForm(key: string, content: string): { key?: string; content?: string } {
  const errors: { key?: string; content?: string } = {};
  if (!key.trim()) errors.key = 'Kunci template wajib diisi.';
  if (key.trim().length > 255) errors.key = 'Kunci maksimal 255 karakter.';
  if (!content.trim()) errors.content = 'Isi wajib diisi.';
  if (content.length > 50_000) errors.content = 'Isi maksimal 50.000 karakter.';
  return errors;
}

export function mapPromptError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 403) return 'Anda tidak memiliki izin untuk mengelola pengaturan prompt AI ini.';
    if (err.status === 404) return 'Data prompt tidak ditemukan atau telah dihapus.';
    if (err.status === 400) return 'Periksa kembali isian prompt, lalu coba lagi.';
    if (err.status === 402) return 'Langganan aktif diperlukan untuk memakai fitur ini. Periksa halaman langganan.';
  }
  return fallback;
}

export const promptTemplatesApi = {
  list: () => apiRequest<unknown>('/ai/prompt-templates').then(normalizePromptTemplates),
  upsert: (key: string, content: string) =>
    apiRequest<unknown>('/ai/prompt-templates', { method: 'PUT', body: { key, content } }),
  remove: (key: string) =>
    apiRequest<unknown>(`/ai/prompt-templates/${encodeURIComponent(key)}`, { method: 'DELETE' }),
};

export const promptLibraryApi = {
  list: () => apiRequest<unknown>('/ai/prompt-library').then(normalizePromptLibrary),
  create: (title: string, content: string) =>
    apiRequest<unknown>('/ai/prompt-library', { method: 'POST', body: { title, content } }),
  remove: (id: string) =>
    apiRequest<unknown>(`/ai/prompt-library/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
