import { apiRequest, ApiError } from './client';

export const POST_STATES = [
  'DRAFT',
  'QUEUE',
  'PUBLISHED',
  'PUBLISHING',
  'ERROR',
] as const;
export type PostState = (typeof POST_STATES)[number];

export const POST_STATE_LABELS: Record<PostState, string> = {
  DRAFT: 'Draf',
  QUEUE: 'Terjadwal',
  PUBLISHED: 'Terbit',
  PUBLISHING: 'Sedang terbit',
  ERROR: 'Gagal terbit',
};

/** Field yang dikirim ke BE 4b (Zod strict); lihat laporan untuk rekonsiliasi. */
export interface PostInput {
  content: string;
  title?: string;
  state: 'DRAFT' | 'QUEUE';
  publishAt?: string;
}

/** Bentuk post ternormalisasi; `id` hanya untuk key/navigasi, tidak pernah dirender. */
export interface Post {
  id: string;
  content: string;
  title?: string;
  state: PostState;
  publishAt?: string;
  channelName?: string;
}

export interface PostDisplay {
  title?: string;
  content: string;
  state: PostState;
  publishAt?: string;
  channelName?: string;
}

function toIso(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  return undefined;
}

/** Menerima publishAt / publishDate / publishedAt (schema lama memakai publishDate ms). */
export function normalizePost(raw: unknown): Post | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.content !== 'string') return null;
  const rawState = typeof r.state === 'string' ? r.state : 'QUEUE';
  const state = (POST_STATES as readonly string[]).includes(rawState)
    ? (rawState as PostState)
    : 'QUEUE';
  const integration = r.integration as Record<string, unknown> | undefined;
  const channel = r.channel as Record<string, unknown> | undefined;
  const channelName =
    (typeof integration?.name === 'string' ? integration.name : undefined) ??
    (typeof channel?.name === 'string' ? channel.name : undefined);

  return {
    id: typeof r.id === 'string' ? r.id : '',
    content: r.content,
    title: typeof r.title === 'string' && r.title ? r.title : undefined,
    state,
    publishAt:
      toIso(r.publishAt) ?? toIso(r.publishDate) ?? toIso(r.publishedAt),
    channelName,
  };
}

export function normalizePosts(payload: unknown): Post[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  if (obj && !Array.isArray(obj.posts) && obj.data) {
    return normalizePosts(obj.data);
  }
  const list = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.posts)
      ? obj.posts
      : obj && Array.isArray(obj.calendar)
        ? obj.calendar
        : [];
  return list.map(normalizePost).filter((p): p is Post => p !== null);
}

/** Satu-satunya bentuk yang diperbolehkan tampil di UI: tanpa id/token/path internal. */
export function toPostDisplay(post: Post): PostDisplay {
  return {
    ...(post.title ? { title: post.title } : {}),
    content: post.content,
    state: post.state,
    ...(post.publishAt ? { publishAt: post.publishAt } : {}),
    ...(post.channelName ? { channelName: post.channelName } : {}),
  };
}

export function getPostDayKey(post: Post): string | null {
  const iso = post.publishAt;
  if (!iso) return null;
  return iso.slice(0, 10);
}

export function formatPostDate(iso: string | undefined): string {
  if (!iso) return 'Belum dijadwalkan';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Belum dijadwalkan';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

/** Transisi state yang sah tanpa endpoint publish khusus. */
export function getStateActions(post: Post): Array<{ label: string; state: 'DRAFT' | 'QUEUE' }> {
  if (post.state === 'DRAFT') return [{ label: 'Jadwalkan', state: 'QUEUE' }];
  if (post.state === 'QUEUE') return [{ label: 'Kembalikan ke draf', state: 'DRAFT' }];
  return [];
}

export interface PostFormValues {
  title: string;
  content: string;
  state: 'DRAFT' | 'QUEUE';
  publishAt: string;
}

export interface PostFieldErrors {
  title?: string;
  content?: string;
  publishAt?: string;
}

/** Validasi client mengikuti field Zod strict yang disepakati (lihat laporan). */
export function validatePostInput(values: PostFormValues): {
  errors: PostFieldErrors;
  payload?: PostInput;
} {
  const errors: PostFieldErrors = {};
  const content = values.content.trim();
  const title = values.title.trim();

  if (!content) errors.content = 'Konten postingan wajib diisi.';
  else if (content.length > 5000) errors.content = 'Konten maksimal 5000 karakter.';
  if (title.length > 200) errors.title = 'Judul maksimal 200 karakter.';

  let publishAt: string | undefined;
  if (values.state === 'QUEUE') {
    if (!values.publishAt.trim()) {
      errors.publishAt = 'Tentukan tanggal dan jam terbit.';
    } else {
      const date = new Date(values.publishAt);
      if (Number.isNaN(date.getTime())) {
        errors.publishAt = 'Waktu terbit belum valid. Periksa kembali.';
      } else {
        publishAt = date.toISOString();
      }
    }
  }

  if (Object.keys(errors).length) return { errors };

  return {
    errors,
    payload: {
      content,
      state: values.state,
      ...(title ? { title } : {}),
      ...(publishAt ? { publishAt } : {}),
    },
  };
}

/** Memetakan ApiError ke field form tanpa pernah menampilkan pesan backend mentah. */
export function mapPostFieldError(error: ApiError): PostFieldErrors | null {
  const field = error.field;
  if (field === 'content' || field === 'publishAt' || field === 'title') {
    return { [field]: error.message };
  }
  return null;
}

export const postApi = {
  list: (params?: { state?: string; from?: string; to?: string }) => {
    const query = new URLSearchParams();
    if (params?.state) query.set('state', params.state);
    if (params?.from) query.set('from', params.from);
    if (params?.to) query.set('to', params.to);
    const qs = query.toString();
    return apiRequest<unknown>(`/posts${qs ? `?${qs}` : ''}`).then(normalizePosts);
  },
  calendar: (from: string, to: string) => {
    const query = new URLSearchParams({ from, to });
    return apiRequest<unknown>(`/posts/calendar?${query}`).then(normalizePosts);
  },
  get: (id: string) =>
    apiRequest<unknown>(`/posts/${encodeURIComponent(id)}`).then(
      (data) => normalizePost(data),
    ),
  create: (input: PostInput) =>
    apiRequest<unknown>('/posts', { method: 'POST', body: input }).then(
      (data) => normalizePost(data),
    ),
  update: (id: string, input: Partial<PostInput>) =>
    apiRequest<unknown>(`/posts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    }).then((data) => normalizePost(data)),
  remove: (id: string) =>
    apiRequest<unknown>(`/posts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};
