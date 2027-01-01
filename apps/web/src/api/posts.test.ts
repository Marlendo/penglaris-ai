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
  validatePostForm,
  type PostFormValues,
} from './posts';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
});

const NOW = new Date('2027-03-01T09:00:00.000Z');
const baseForm: PostFormValues = {
  title: 'Rilis Maret',
  content: 'Konten sah untuk dijadwalkan',
  type: 'schedule',
  publishDate: '2027-03-15T10:30',
  integrationId: 'int-1',
};

describe('mapping response BE 4b (publishDate / channelId)', () => {
  test('normalizePosts menerima envelope {posts} kalender dengan publishDate dan channelId', () => {
    const calendar = normalizePosts({
      success: true,
      data: {
        posts: [
          {
            id: 'post_secret_99',
            title: 'Jadwal pertama',
            content: 'Cuplikan konten',
            state: 'QUEUE',
            publishDate: '2027-03-15T10:30:00.000Z',
            channelId: 'int-1',
          },
        ],
      },
    });
    expect(calendar.length).toBe(1);
    expect(calendar[0]?.publishDate).toBe('2027-03-15T10:30:00.000Z');
    expect(calendar[0]?.channelId).toBe('int-1');
    expect(getPostDayKey(calendar[0]!)).toBe('2027-03-15');
    expect(POST_STATE_LABELS[calendar[0]!.state]).toBe('Terjadwal');
    const display = toPostDisplay(calendar[0]!);
    expect(JSON.stringify(display)).not.toContain('post_secret_99');
    expect(JSON.stringify(display)).not.toContain('int-1');
    expect(display.content).toBe('Cuplikan konten');
  });

  test('normalizePost memetakan publishDate ms dan menolak bentuk rusak', () => {
    expect(normalizePost({ statusCode: 500 })).toBeNull();
    const post = normalizePost({
      id: 'post-1',
      content: 'Sudah terbit',
      state: 'PUBLISHED',
      publishDate: 1772378400000,
      integrationId: 'int-2',
      channelId: 'int-2',
    });
    expect(post?.publishDate).toBe(new Date(1772378400000).toISOString());
    expect(post?.channelId).toBe('int-2');
    expect(formatPostDate(post?.publishDate)).not.toContain('Z');
    expect(getStateActions(post!)).toEqual([]);
  });

  test('transisi DRAFT⇄QUEUE mengikuti PATCH schema BE (state + action)', () => {
    const draft = normalizePost({ id: 'p1', content: 'A', state: 'DRAFT' })!;
    const queued = normalizePost({ id: 'p2', content: 'B', state: 'QUEUE' })!;
    expect(getStateActions(draft)).toEqual([
      { label: 'Jadwalkan', patch: { state: 'QUEUE', action: 'schedule' } },
    ]);
    expect(getStateActions(queued)).toEqual([
      { label: 'Kembalikan ke draf', patch: { state: 'DRAFT', action: 'update' } },
    ]);
  });

  test('normalizePosts mengembalikan [] untuk envelope error', () => {
    expect(normalizePosts({ success: false, code: 'UNAUTHORIZED' })).toEqual([]);
  });
});

describe('validasi form → body strict BE', () => {
  test('create menghasilkan {content, publishDate ISO, integrationId, type, title?} tanpa state', () => {
    const result = validatePostForm(baseForm, 'create', NOW);
    expect(result.errors).toEqual({});
    expect(result.createPayload).toEqual({
      title: 'Rilis Maret',
      content: 'Konten sah untuk dijadwalkan',
      publishDate: new Date('2027-03-15T10:30').toISOString(),
      integrationId: 'int-1',
      type: 'schedule',
    });
    expect(Object.keys(result.createPayload!).sort()).toEqual([
      'content',
      'integrationId',
      'publishDate',
      'title',
      'type',
    ]);
  });

  test('type now memakai publishDate ISO sekarang dan tidak butuh datetime', () => {
    const result = validatePostForm(
      { ...baseForm, type: 'now', publishDate: '' },
      'create',
      NOW,
    );
    expect(result.errors).toEqual({});
    expect(result.createPayload?.type).toBe('now');
    expect(result.createPayload?.publishDate).toBe(NOW.toISOString());
  });

  test('type draft tanpa datetime memakai publishDate ISO sekarang', () => {
    const result = validatePostForm(
      { ...baseForm, type: 'draft', publishDate: '' },
      'create',
      NOW,
    );
    expect(result.errors).toEqual({});
    expect(result.createPayload?.type).toBe('draft');
    expect(result.createPayload?.publishDate).toBe(NOW.toISOString());
  });

  test('edit menghasilkan body PATCH yang sah tanpa integrationId/type', () => {
    const result = validatePostForm(
      { ...baseForm, type: 'draft', publishDate: '2027-03-15T10:30' },
      'edit',
      NOW,
    );
    expect(result.errors).toEqual({});
    expect(result.updatePayload).toEqual({
      title: 'Rilis Maret',
      content: 'Konten sah untuk dijadwalkan',
      publishDate: new Date('2027-03-15T10:30').toISOString(),
      state: 'DRAFT',
      action: 'update',
    });
    expect(Object.keys(result.updatePayload!)).not.toContain('integrationId');
    expect(Object.keys(result.updatePayload!)).not.toContain('type');
  });

  test('validasi menolak konten kosong, channel belum dipilih, dan jadwal di masa lalu', () => {
    const result = validatePostForm(
      { ...baseForm, content: '   ', integrationId: '', publishDate: '2027-02-01T08:00' },
      'create',
      NOW,
    );
    expect(result.createPayload).toBeUndefined();
    expect(result.errors.content).toContain('wajib diisi');
    expect(result.errors.integrationId).toContain('Pilih channel');
    expect(result.errors.publishDate).toContain('masa lalu');
  });

  test('batas panjang mengikuti BE (content 10000, title 255)', () => {
    const result = validatePostForm(
      { ...baseForm, content: 'x'.repeat(10001), title: 'y'.repeat(256) },
      'create',
      NOW,
    );
    expect(result.errors.content).toContain('10000');
    expect(result.errors.title).toContain('255');
  });

  test('error API dipetakan ke field tanpa menampilkan kode/kesan mentah', () => {
    expect(mapPostFieldError(new ApiError('POST_PUBLISH_DATE_REQUIRED', 400))).toEqual({
      publishDate: expect.stringContaining('Tentukan waktu terbit'),
    });
    expect(mapPostFieldError(new ApiError('POST_INTEGRATION_REQUIRED', 400))).toEqual({
      integrationId: expect.stringContaining('Pilih channel'),
    });
    expect(mapPostFieldError(new ApiError('POST_CONTENT_REQUIRED', 400))).toEqual({
      content: expect.stringContaining('Isi konten postingan'),
    });
    const unknown = new ApiError('POST_INTERNAL_DB_FAILURE', 500);
    expect(unknown.message).not.toContain('POST_INTERNAL_DB_FAILURE');
    expect(mapPostFieldError(unknown)).toBeNull();
  });
});

describe('postApi sesuai route GET/POST/PATCH/DELETE BE', () => {
  test('list memakai state/startDate/endDate dan calendar memakai from/to', async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response(
        JSON.stringify({ success: true, data: { posts: [] } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    await postApi.list({ state: 'draft', startDate: '2027-03-01', endDate: '2027-03-31' });
    await postApi.calendar('2027-03-01', '2027-03-31');
    expect(urls[0]).toBe('/api/posts?state=draft&startDate=2027-03-01&endDate=2027-03-31');
    expect(urls[1]).toBe('/api/posts/calendar?from=2027-03-01&to=2027-03-31');
  });

  test('create mengirim body persis BE dengan header CSRF', async () => {
    let captured: { url: string; init?: RequestInit } | undefined;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured = { url: String(url), init };
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            post: {
              id: 'p1',
              content: 'Halo',
              state: 'QUEUE',
              publishDate: '2027-03-15T10:30:00.000Z',
              channelId: 'int-1',
            },
          },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;

    const created = await postApi.create({
      content: 'Halo',
      publishDate: '2027-03-15T10:30:00.000Z',
      integrationId: 'int-1',
      type: 'schedule',
    });
    expect(captured?.url).toBe('/api/posts');
    expect(captured?.init?.method).toBe('POST');
    expect(captured?.init?.body).toBe(
      JSON.stringify({
        content: 'Halo',
        publishDate: '2027-03-15T10:30:00.000Z',
        integrationId: 'int-1',
        type: 'schedule',
      }),
    );
    expect((captured?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect(created?.channelId).toBe('int-1');
  });

  test('update/delete memakai PATCH/DELETE dengan CSRF', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ success: true, data: { post: { id: 'p1', content: 'A', state: 'DRAFT' } } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;

    await postApi.update('p1', { state: 'QUEUE', action: 'schedule' });
    await postApi.remove('p1');
    expect(calls.map((c) => c.init?.method)).toEqual(['PATCH', 'DELETE']);
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ state: 'QUEUE', action: 'schedule' }));
    for (const call of calls) {
      expect((call.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
      expect(call.init?.credentials).toBe('include');
    }
  });
});
