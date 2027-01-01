import { afterEach, describe, expect, test } from 'bun:test';
import { ApiError, CSRF_HEADER_NAME } from './client';
import {
  formatPostDate,
  getPostDayKey,
  getStateActions,
  mapPostFieldError,
  normalizePost,
  normalizePosts,
  postApi,
  POST_STATE_LABELS,
  toPostDisplay,
  validatePostInput,
  type PostFormValues,
} from './posts';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
});

const baseForm: PostFormValues = {
  title: '',
  content: 'Konten sah untuk dijadwalkan',
  state: 'QUEUE',
  publishAt: '2027-03-15T10:30',
};

describe('mapping envelope post dan kalender', () => {
  test('normalizePosts menerima envelope kalender dan daftar tanpa menampilkan id', () => {
    const calendar = normalizePosts({
      success: true,
      data: {
        calendar: [
          {
            id: 'post_secret_99',
            content: 'Jadwal pertama',
            state: 'QUEUE',
            publishDate: 1773565800000,
          },
          { id: 'post_secret_100', content: 'Draf kedua', state: 'DRAFT' },
        ],
      },
    });
    expect(calendar.length).toBe(2);
    expect(getPostDayKey(calendar[0]!)).toBe(
      new Date(1773565800000).toISOString().slice(0, 10),
    );
    expect(POST_STATE_LABELS[calendar[0]!.state]).toBe('Terjadwal');
    const display = toPostDisplay(calendar[0]!);
    expect(JSON.stringify(display)).not.toContain('post_secret_99');
    expect(display.content).toBe('Jadwal pertama');
  });

  test('normalizePost menolak bentuk rusak dan menerima publishedAt', () => {
    expect(normalizePost({ statusCode: 500 })).toBeNull();
    const post = normalizePost({
      id: 'post-1',
      content: 'Sudah terbit',
      state: 'PUBLISHED',
      publishedAt: '2027-02-01T09:00:00.000Z',
    });
    expect(post?.state).toBe('PUBLISHED');
    expect(formatPostDate(post?.publishAt)).not.toContain('Z');
    expect(getStateActions(post!)).toEqual([]);
    expect(getStateActions({ ...post!, state: 'DRAFT' })).toEqual([
      { label: 'Jadwalkan', state: 'QUEUE' },
    ]);
    expect(getStateActions({ ...post!, state: 'QUEUE' })).toEqual([
      { label: 'Kembalikan ke draf', state: 'DRAFT' },
    ]);
  });

  test('normalizePosts mengembalikan [] untuk envelope error', () => {
    expect(normalizePosts({ success: false, code: 'UNAUTHORIZED' })).toEqual([]);
  });
});

describe('validasi form post dan pemetaan error', () => {
  test('validasi menolak konten kosong dan jadwal kosong pada status terjadwal', () => {
    const result = validatePostInput({
      ...baseForm,
      content: '   ',
      publishAt: '',
    });
    expect(result.payload).toBeUndefined();
    expect(result.errors.content).toContain('wajib diisi');
    expect(result.errors.publishAt).toContain('Tentukan tanggal');
  });

  test('validasi menghasilkan payload ISO hanya dengan field yang disepakati', () => {
    const result = validatePostInput(baseForm);
    expect(result.errors).toEqual({});
    expect(result.payload).toEqual({
      content: 'Konten sah untuk dijadwalkan',
      state: 'QUEUE',
      publishAt: new Date('2027-03-15T10:30').toISOString(),
    });
    expect(Object.keys(result.payload!).sort()).toEqual([
      'content',
      'publishAt',
      'state',
    ]);
  });

  test('draf tidak membutuhkan publishAt', () => {
    const result = validatePostInput({
      ...baseForm,
      state: 'DRAFT',
      publishAt: '',
      title: 'Draft singkat',
    });
    expect(result.errors).toEqual({});
    expect(result.payload).toEqual({
      title: 'Draft singkat',
      content: 'Konten sah untuk dijadwalkan',
      state: 'DRAFT',
    });
  });

  test('error API dipetakan ke field tanpa menampilkan kode/kesan mentah', () => {
    const mapped = new ApiError('POST_PUBLISH_AT_REQUIRED', 400);
    expect(mapPostFieldError(mapped)).toEqual({
      publishAt: expect.stringContaining('Tentukan waktu terbit'),
    });
    expect(mapPostFieldError(new ApiError('POST_CONTENT_REQUIRED', 400))).toEqual({
      content: expect.stringContaining('Isi konten postingan'),
    });
    const unknown = new ApiError('POST_INTERNAL_DB_FAILURE', 500);
    expect(unknown.message).not.toContain('POST_INTERNAL_DB_FAILURE');
    expect(mapPostFieldError(unknown)).toBeNull();
  });
});

describe('postApi', () => {
  test('list dan calendar memanggil path dengan query yang benar', async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(
        JSON.stringify({ success: true, data: [{ id: 'p1', content: 'Halo', state: 'DRAFT' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    await postApi.list({ state: 'QUEUE', from: '2027-03-01', to: '2027-03-31' });
    await postApi.calendar('2027-03-01', '2027-03-31');
    expect(urls[0]).toBe('/api/posts?state=QUEUE&from=2027-03-01&to=2027-03-31');
    expect(urls[1]).toBe('/api/posts/calendar?from=2027-03-01&to=2027-03-31');
  });

  test('create/update/delete memakai metode dan header CSRF yang dikunci', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ success: true, data: { id: 'p1', content: 'Halo', state: 'DRAFT' } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;

    await postApi.create({ content: 'Halo', state: 'DRAFT' });
    await postApi.update('p1', { state: 'QUEUE' });
    await postApi.remove('p1');

    expect(calls.map((c) => c.init?.method)).toEqual(['POST', 'PATCH', 'DELETE']);
    expect(calls.map((c) => c.url)).toEqual(['/api/posts', '/api/posts/p1', '/api/posts/p1']);
    for (const call of calls) {
      expect((call.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
      expect(call.init?.credentials).toBe('include');
    }
  });
});
