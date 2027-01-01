import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { CommentInboxContent, CommentsPage } from '../pages/CommentsPage';
import { ApiError, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  commentInboxApi,
  mapCommentInboxError,
  normalizeCommentInboxItem,
  normalizeCommentInboxPage,
  toCommentInboxDisplay,
  type CommentInboxPage,
} from './comment-inbox';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  setActiveOrgHeader(null);
});

function stubFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;
  setActiveOrgHeader('org_internal');
  return calls;
}

const RAW_COMMENT = {
  id: 'comment_secret',
  postId: 'post_secret',
  postTitle: 'Peluncuran produk',
  content: 'Ini komentar internal.',
  authorName: 'Sari',
  isMine: false,
  readByMe: false,
  createdAt: '2027-05-01T09:00:00.000Z',
  organizationId: 'org_secret',
  authorId: 'user_secret',
};

const renderContent = (props: {
  status: 'loading' | 'empty' | 'error' | 'ready';
  data?: CommentInboxPage | null;
  error?: ApiError | null;
  unreadOnly?: boolean;
}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CommentInboxContent
        status={props.status}
        data={props.data ?? null}
        error={props.error ?? null}
        unreadOnly={props.unreadOnly ?? false}
        onRetry={() => {}}
      />
    </MemoryRouter>,
  );

describe('mapping tanpa id tampil selain href', () => {
  test('display membuang id, postId, organizationId, authorId, isMine, readByMe', () => {
    const item = normalizeCommentInboxItem(RAW_COMMENT)!;
    expect(item.postHref).toBe('/posts/post/post_secret');
    const display = toCommentInboxDisplay(item);
    expect(display).toEqual({
      content: 'Ini komentar internal.',
      authorName: 'Sari',
      postTitleLabel: 'Peluncuran produk',
      dateLabel: display.dateLabel,
      unread: true,
    });
    const serialized = JSON.stringify(display);
    for (const forbidden of [
      'comment_secret',
      'post_secret',
      'org_secret',
      'user_secret',
      'organizationId',
      'authorId',
      'isMine',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  test('postTitle null → fallback ringkasan konten post; author kosong → Anggota tim', () => {
    const item = normalizeCommentInboxItem({
      ...RAW_COMMENT,
      postTitle: null,
      authorName: null,
      postContent: 'Ringkasan isi postingan yang panjang'.repeat(6),
    })!;
    expect(item.authorName).toBe('Anggota tim');
    expect(item.postTitleLabel.endsWith('…')).toBe(true);
    expect(item.postTitleLabel.length).toBeLessThanOrEqual(120);
    const noPost = normalizeCommentInboxItem({ ...RAW_COMMENT, postId: '' })!;
    expect(noPost.postHref).toBeNull();
  });

  test('authorName null dari BE → "Anggota tim" di normalizer & markup tabel', () => {
    const page = normalizeCommentInboxPage(
      { comments: [{ ...RAW_COMMENT, authorName: null, postTitle: null }], total: 1 },
      0,
    );
    expect(page.items[0]?.authorName).toBe('Anggota tim');
    const markup = renderContent({ status: 'ready', data: page });
    expect(markup).toContain('Anggota tim');
    expect(markup).not.toContain('user_secret');
  });

  test('badge "Belum dibaca" tegas untuk readByMe=false, tidak ada bila true', () => {
    const unread = normalizeCommentInboxPage({ comments: [RAW_COMMENT], total: 1 }, 0);
    const read = normalizeCommentInboxPage(
      { comments: [{ ...RAW_COMMENT, readByMe: true }], total: 1 },
      0,
    );
    const unreadMarkup = renderContent({ status: 'ready', data: unread });
    expect(unreadMarkup).toContain('Belum dibaca');
    expect(unreadMarkup).toContain('href="/posts/post/post_secret"');
    expect(unreadMarkup).toContain('Ini komentar internal.');
    expect(unreadMarkup).toContain('Peluncuran produk');
    for (const forbidden of ['comment_secret', 'org_secret', 'user_secret', 'Tandai dibaca']) {
      expect(unreadMarkup).not.toContain(forbidden);
    }
    expect(renderContent({ status: 'ready', data: read })).not.toContain('Belum dibaca');
  });
});

describe('filter unread mengirim param persis', () => {
  test('page 0 unread=true | false & page lanjut sesuai total BE', async () => {
    const calls = stubFetch({ success: true, data: { comments: [], total: 0 } });
    await commentInboxApi.list(0, true);
    await commentInboxApi.list(0, false);
    await commentInboxApi.list(2, false);
    expect(calls.map((c) => c.url)).toEqual([
      '/api/comments?page=0&limit=20&unread=true',
      '/api/comments?page=0&limit=20&unread=false',
      '/api/comments?page=2&limit=20&unread=false',
    ]);
    for (const call of calls) {
      expect((call.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
    }
  });
});

describe('4 state jujur & route/menu terdaftar', () => {
  test('empty jujur + CTA ke Postingan; 403 manusiawi', () => {
    const empty = renderContent({ status: 'empty' });
    expect(empty).toContain('Belum ada komentar');
    expect(empty).toContain('Lihat Postingan');
    const unreadEmpty = renderContent({ status: 'empty', unreadOnly: true });
    expect(unreadEmpty).toContain('Tidak ada komentar belum dibaca');
    const err = renderContent({ status: 'error', error: new ApiError('FORBIDDEN', 403) });
    expect(err).toContain('Anda tidak memiliki izin untuk melihat komentar organisasi ini.');
    expect(err).toContain('Coba lagi');
    expect(mapCommentInboxError(new ApiError('FORBIDDEN', 403), 'fallback')).toContain('izin');
    expect(renderContent({ status: 'loading' })).toContain('Memuat halaman');
  });

  test('tanpa semantics social comments legacy', () => {
    const markup = renderContent({
      status: 'ready',
      data: normalizeCommentInboxPage({ comments: [RAW_COMMENT], total: 1 }, 0),
    });
    for (const forbidden of [
      'social-comments',
      'Suka',
      'Balas',
      'Tugaskan',
      'Tandai dibaca',
      'Like',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
  });

  test('/comments terdaftar di ProtectedLayout & APP_NAV_ITEMS', async () => {
    stubFetch({ success: true, data: { comments: [], total: 0 } });
    const shell = renderToStaticMarkup(
      <MemoryRouter>
        <CommentsPage />
      </MemoryRouter>,
    );
    expect(shell).toContain('Belum dibaca saja');
    const routes = await import('../app/routes');
    const nav = await import('../app/navigation');
    const group = routes.routeObjects.find(
      (route) =>
        route.element &&
        typeof route.element === 'object' &&
        'type' in route.element &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    );
    expect((group?.children || []).map((c) => c.path)).toContain('comments');
    expect(nav.APP_NAV_ITEMS.some((item) => item.to === '/comments' && item.label === 'Komentar')).toBe(
      true,
    );
  });
});
