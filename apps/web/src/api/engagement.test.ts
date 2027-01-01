import { afterEach, describe, expect, test } from 'bun:test';
import { CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  COMMENT_MAX_LENGTH,
  normalizeComments,
  postCommentsApi,
  toCommentDisplay,
  validateCommentContent,
} from './engagement';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  setActiveOrgHeader(null);
});

describe('mapping komentar tanpa id tampil (kontrak aktual 4i)', () => {
  test('toCommentDisplay membuang id internal dan memakai isMine/readByMe dari BE', () => {
    const comments = normalizeComments({
      comments: [
        {
          id: 'comment_secret_1',
          postId: 'post_secret',
          authorId: 'user_secret',
          authorPictureId: 'pic_secret',
          authorName: 'Sari',
          content: '<b>Teks biasa</b> & selamat!',
          createdAt: '2027-04-01T09:30:00.000Z',
          isMine: true,
          readByMe: false,
        },
        {
          id: 'comment_secret_2',
          content: 'Komentar tanpa nama',
          isMine: false,
          readByMe: true,
        },
      ],
    });
    expect(comments).toHaveLength(2);
    expect(comments[0]?.mine).toBe(true);
    expect(comments[0]?.readByMe).toBe(false);
    expect(comments[1]?.mine).toBe(false);
    const view = toCommentDisplay(comments[0]!);
    expect(view.authorName).toBe('Sari');
    expect(view.content).toBe('<b>Teks biasa</b> & selamat!');
    expect(view.dateLabel).not.toBe('Tanggal tidak tersedia');
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain('comment_secret_1');
    expect(serialized).not.toContain('post_secret');
    expect(serialized).not.toContain('user_secret');
    expect(serialized).not.toContain('pic_secret');
    expect(toCommentDisplay(comments[1]!).authorName).toBe('Anggota tim');
  });
});

describe('body { comment } persis BE 4i & filter ?unread=true', () => {
  test('POST { comment }, DELETE path, GET ?unread=true dengan CSRF & X-Org-Id', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ success: true, data: { comment: { id: 'c1' } } }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;
    globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;
    setActiveOrgHeader('org_internal');

    await postCommentsApi.list('p1', true);
    await postCommentsApi.create('p1', '  Komentar uji  ');
    await postCommentsApi.remove('p1', 'c1');

    expect(calls[0]?.url).toBe('/api/posts/p1/comments?unread=true');
    expect(calls[1]?.url).toBe('/api/posts/p1/comments');
    expect(calls[1]?.init?.method).toBe('POST');
    expect(calls[1]?.init?.body).toBe(JSON.stringify({ comment: 'Komentar uji' }));
    expect(String(calls[1]?.init?.body)).not.toContain('"content"');
    expect(calls[2]?.url).toBe('/api/posts/p1/comments/c1');
    expect(calls[2]?.init?.method).toBe('DELETE');
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers[ORG_HEADER_NAME]).toBe('org_internal');
    }
    for (const call of calls.slice(1)) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });

  test('validasi isi komentar 1..5000 karakter', () => {
    expect(COMMENT_MAX_LENGTH).toBe(5000);
    expect(validateCommentContent('   ')).toContain('wajib diisi');
    expect(validateCommentContent('x'.repeat(5001))).toContain('5000');
    expect(validateCommentContent('Halo')).toBeNull();
  });
});
