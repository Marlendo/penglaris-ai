import { apiRequest, ApiError } from './client';

/**
 * Kontrak final BE 4b (apps/api/src/routes/posts.ts + post-service.ts):
 * - POST /posts strict: { content, publishDate, integrationId, type?: 'draft'|'schedule'|'now', title?, ... }
 * - PATCH /posts/:id strict: { content?, title?, publishDate?, state?: 'DRAFT'|'QUEUE'|'ERROR', action?: 'schedule'|'update', ... }
 * - GET /posts?state=all|scheduled|draft|published&startDate=&endDate=&limit=&page=
 * - GET /posts/calendar?from=&to=
 * - Response post: { id, integrationId, channelId, content, title, state, publishDate, ... }
 */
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

export const POST_TYPES = ['draft', 'schedule', 'now'] as const;
export type PostType = (typeof POST_TYPES)[number];

export const POST_TYPE_LABELS: Record<PostType, string> = {
  draft: 'Simpan sebagai draf',
  schedule: 'Jadwalkan untuk nanti',
  now: 'Terbitkan sekarang',
};

export const LIST_STATE_FILTERS = ['draft', 'scheduled', 'published'] as const;
export type ListStateFilter = (typeof LIST_STATE_FILTERS)[number];

/** Body create persis sesuai createPostSchema BE (strict). */
export interface CreatePostInput {
  content: string;
  publishDate: string;
  integrationId: string;
  type: PostType;
  title?: string;
}

/** Body patch persis sesuai updatePostSchema BE (strict); tanpa integrationId/type. */
export interface UpdatePostInput {
  content?: string;
  title?: string;
  publishDate?: string;
  state?: 'DRAFT' | 'QUEUE';
  action?: 'schedule' | 'update';
}

/** Data internal; `id`/`channelId` hanya untuk key/navigasi, tidak pernah dirender. */
export interface Post {
  id: string;
  content: string;
  title?: string;
  state: PostState;
  publishDate?: string;
  channelId?: string;
}

/** Satu-satunya bentuk yang diperbolehkan tampil di UI. */
export interface PostDisplay {
  title?: string;
  content: string;
  state: PostState;
  publishDate?: string;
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
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  return undefined;
}

/** Menerima response post BE ({publishDate, channelId, state}) dan item kalender. */
export function normalizePost(raw: unknown): Post | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.content !== 'string') return null;
  const rawState = typeof r.state === 'string' ? r.state : 'QUEUE';
  const state = (POST_STATES as readonly string[]).includes(rawState)
    ? (rawState as PostState)
    : 'QUEUE';
  const channelId =
    typeof r.channelId === 'string'
      ? r.channelId
      : typeof r.integrationId === 'string'
        ? r.integrationId
        : undefined;

  return {
    id: typeof r.id === 'string' ? r.id : '',
    content: r.content,
    title: typeof r.title === 'string' && r.title ? r.title : undefined,
    state,
    publishDate: toIso(r.publishDate),
    channelId,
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
      : [];
  return list.map(normalizePost).filter((p): p is Post => p !== null);
}

export function toPostDisplay(post: Post): PostDisplay {
  return {
    ...(post.title ? { title: post.title } : {}),
    content: post.content,
    state: post.state,
    ...(post.publishDate ? { publishDate: post.publishDate } : {}),
  };
}

export function getPostDayKey(post: Post): string | null {
  return post.publishDate ? post.publishDate.slice(0, 10) : null;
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

/** Transisi state yang sah menurut assertTransition di post-state.ts. */
export function getStateActions(
  post: Post,
): Array<{ label: string; patch: UpdatePostInput }> {
  if (post.state === 'DRAFT') {
    return [{ label: 'Jadwalkan', patch: { state: 'QUEUE', action: 'schedule' } }];
  }
  if (post.state === 'QUEUE') {
    return [
      { label: 'Kembalikan ke draf', patch: { state: 'DRAFT', action: 'update' } },
    ];
  }
  return [];
}

export interface PostFormValues {
  title: string;
  content: string;
  type: PostType;
  publishDate: string;
  integrationId: string;
}

export interface PostFieldErrors {
  title?: string;
  content?: string;
  publishDate?: string;
  integrationId?: string;
}

/** datetime-local ("YYYY-MM-DDTHH:mm") → ISO8601 lengkap. */
export function toIsoDateTimeLocal(value: string): string | undefined {
  if (!value.trim()) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function fromIsoToDateTimeLocal(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface ValidationResult {
  errors: PostFieldErrors;
  createPayload?: CreatePostInput;
  updatePayload?: UpdatePostInput;
}

/**
 * Validasi client + pembentuk body strict BE.
 * - mode create: wajib integrationId; type 'now' memakai publishDate = sekarang ISO;
 *   'schedule' wajib tanggal ≥ sekarang; 'draft' boleh tanpa tanggal (default sekarang).
 * - mode edit: PATCH tidak menerima integrationId/type; kirim state + action.
 */
export function validatePostForm(
  values: PostFormValues,
  mode: 'create' | 'edit',
  now: Date = new Date(),
): ValidationResult {
  const errors: PostFieldErrors = {};
  const content = values.content.trim();
  const title = values.title.trim();

  if (!content) errors.content = 'Konten postingan wajib diisi.';
  else if (content.length > 10000) errors.content = 'Konten maksimal 10000 karakter.';
  if (title.length > 255) errors.title = 'Judul maksimal 255 karakter.';

  if (mode === 'create' && !values.integrationId.trim()) {
    errors.integrationId = 'Pilih channel terlebih dahulu.';
  }

  let publishDate: string | undefined;
  if (values.type === 'now') {
    publishDate = now.toISOString();
  } else if (values.type === 'schedule') {
    if (!values.publishDate.trim()) {
      errors.publishDate = 'Tentukan tanggal dan jam terbit.';
    } else {
      const parsed = toIsoDateTimeLocal(values.publishDate);
      if (!parsed) {
        errors.publishDate = 'Waktu terbit belum valid. Periksa kembali.';
      } else if (new Date(parsed).getTime() < now.getTime()) {
        errors.publishDate = 'Waktu jadwal tidak boleh di masa lalu.';
      } else {
        publishDate = parsed;
      }
    }
  } else {
    publishDate = toIsoDateTimeLocal(values.publishDate) ?? now.toISOString();
  }

  if (Object.keys(errors).length || !publishDate) return { errors };

  if (mode === 'create') {
    return {
      errors,
      createPayload: {
        content,
        publishDate,
        integrationId: values.integrationId,
        type: values.type,
        ...(title ? { title } : {}),
      },
    };
  }

  return {
    errors,
    updatePayload: {
      content,
      publishDate,
      state: values.type === 'draft' ? 'DRAFT' : 'QUEUE',
      action: values.type === 'draft' ? 'update' : 'schedule',
      ...(title ? { title } : {}),
    },
  };
}

/** Memetakan ApiError ke field form tanpa pernah menampilkan pesan backend mentah. */
export function mapPostFieldError(error: ApiError): PostFieldErrors | null {
  const field = error.field;
  if (
    field === 'content' ||
    field === 'publishDate' ||
    field === 'title' ||
    field === 'integrationId'
  ) {
    return { [field]: error.message };
  }
  return null;
}

function unwrapPost(payload: unknown): Post | null {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  return normalizePost(obj && 'post' in obj ? obj.post : payload);
}

export const postApi = {
  list: (params?: { state?: ListStateFilter; startDate?: string; endDate?: string }) => {
    const query = new URLSearchParams();
    if (params?.state) query.set('state', params.state);
    if (params?.startDate) query.set('startDate', params.startDate);
    if (params?.endDate) query.set('endDate', params.endDate);
    const qs = query.toString();
    return apiRequest<unknown>(`/posts${qs ? `?${qs}` : ''}`).then(normalizePosts);
  },
  calendar: (from: string, to: string) => {
    const query = new URLSearchParams({ from, to });
    return apiRequest<unknown>(`/posts/calendar?${query}`).then(normalizePosts);
  },
  get: (id: string) =>
    apiRequest<unknown>(`/posts/${encodeURIComponent(id)}`).then(unwrapPost),
  create: (input: CreatePostInput) =>
    apiRequest<unknown>('/posts', { method: 'POST', body: input }).then(unwrapPost),
  update: (id: string, input: UpdatePostInput) =>
    apiRequest<unknown>(`/posts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    }).then(unwrapPost),
  remove: (id: string) =>
    apiRequest<unknown>(`/posts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};
