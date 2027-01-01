import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import { RepliesView, type RepliesViewProps } from '../pages/RepliesPage';
import {
  PostSocialCommentsView,
  type PostSocialCommentsViewProps,
} from '../components/social-comments/PostSocialCommentsSection';
import { APP_NAV_ITEMS } from '../app/navigation';
import { ApiError, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  EMPTY_INBOX_FILTERS,
  SOCIAL_COMMENTS_HONEST_COPY,
  buildInboxParams,
  buildPostCommentsPath,
  mapSocialCommentsError,
  normalizeSocialComment,
  socialCommentsApi,
} from './social-comments';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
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
  setActiveOrgHeader('org_internal');
  return calls;
}

const CURSOR = '2027-05-02T10:00:00.000Z';
const RAW_COMMENTS = [
  {
    id: 'scm_secret',
    content: '<b>Halo</b> produk iniBagus',
    authorName: 'Dina Pembeli',
    authorUsername: 'dina_ig',
    authorPicture: 'https://cdn.example/avatar-dina.png',
    platformCreatedAt: '2027-05-01T09:00:00.000Z',
    status: 'needs_reply',
    isOwn: false,
    likeCount: 3,
    likedByMe: false,
    assigneeId: 'usr_secret',
    sentiment: 'positive',
    priority: 'high',
    sentimentConfidence: 0.98,
    post: {
      id: 'pst_secret',
      content: 'Peluncuran produk baru minggu ini',
      integration: {
        name: 'Instagram Utama',
        providerIdentifier: 'instagram',
        picture: null,
      },
    },
    raw: { accessToken: 'RAW_SECRET_TOKEN' },
    integrationId: 'int_secret',
    authorId: 'usr_author_secret',
    platformCommentId: 'plat_secret',
  },
  {
    id: 'scm_own',
    content: 'Terima kasih!',
    authorName: '',
    authorUsername: 'akun_own',
    authorPicture: 'javascript:alert(1)',
    platformCreatedAt: '2027-05-02T09:00:00.000Z',
    status: 'handled',
    isOwn: true,
    likeCount: 0,
    likedByMe: true,
    assigneeId: null,
    sentiment: 'neutral',
    priority: null,
    sentimentConfidence: null,
    post: { id: 'pst_secret', content: null, integration: { name: '', providerIdentifier: 'tiktok', picture: null } },
  },
];

const cards = RAW_COMMENTS.map(normalizeSocialComment).filter((c) => c !== null);

const viewProps: RepliesViewProps = {
  filters: EMPTY_INBOX_FILTERS,
  onFiltersChange: () => {},
  channelOptions: [{ id: 'int_secret', label: 'Instagram Utama', statusText: 'Aktif', tokenText: 'Token tersimpan' }],
  channelsStatus: 'ready', channelsError: null, onChannelsRetry: () => {},
  campaignOptions: [{ id: 'cmp_secret', name: 'Peluncuran', startDate: null, endDate: null, archived: false }],
  campaignsStatus: 'ready', campaignsError: null, onCampaignsRetry: () => {},
  unreadStatus: 'ready', unreadCount: 7, unreadError: null, onUnreadRetry: () => {},
  listStatus: 'ready', listError: null, onListRetry: () => {},
  comments: cards,
  nextCursor: CURSOR,
  loadingMore: false, moreError: null, onLoadMore: () => {},
};

const renderReplies = (extra: Partial<RepliesViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><RepliesView {...viewProps} {...extra} /></MemoryRouter>);

const postViewProps: PostSocialCommentsViewProps = {
  status: 'ready', error: null, onRetry: () => {},
  comments: cards, nextCursor: null, loadingMore: false, moreError: null, onLoadMore: () => {},
  unreadStatus: 'ready', unreadCount: 4, unreadError: null, onUnreadRetry: () => {},
};

describe('mapping kartu tanpa raw/token/internal id tampil selain href/value', () => {
  test('whitelist BE: teks polos, avatar hanya src https, id hanya key/href', () => {
    expect(cards).toHaveLength(2);
    expect(cards[0]?.authorName).toBe('Dina Pembeli');
    expect(cards[0]?.statusLabel).toBe('Perlu dibalas');
    expect(cards[0]?.unread).toBe(true);
    expect(cards[0]?.avatarSrc).toBe('https://cdn.example/avatar-dina.png');
    expect(cards[0]?.channelLabel).toBe('Instagram Utama');
    expect(cards[0]?.postHref).toBe('/posts/post/pst_secret');
    expect(cards[1]?.authorName).toBe('akun_own');
    expect(cards[1]?.avatarSrc).toBeNull();
    expect(cards[1]?.unread).toBe(false);
    expect(cards[1]?.statusLabel).toBe('Sudah ditangani');
    expect(cards[1]?.channelLabel).toBe('TikTok');
    expect(JSON.stringify(cards)).not.toContain('RAW_SECRET_TOKEN');
    expect(JSON.stringify(cards)).not.toContain('int_secret');
    expect(JSON.stringify(cards)).not.toContain('usr_');

    const markup = renderReplies();
    expect(markup).toContain(SOCIAL_COMMENTS_HONEST_COPY);
    expect(markup).toContain('&lt;b&gt;Halo&lt;/b&gt; produk iniBagus');
    expect(markup).toContain('Belum dibaca');
    expect(markup).toContain('Perlu dibalas');
    expect(markup).toContain('Sudah ditangani');
    expect(markup).toContain('Prioritas Tinggi');
    expect(markup).toContain('Positif');
    expect(markup).toContain('3 suka');
    expect(markup).toContain('Instagram Utama');
    expect(markup).toContain('Peluncuran produk baru minggu ini');
    expect(markup).toContain('href="/posts/post/pst_secret"');
    expect(markup).toContain('src="https://cdn.example/avatar-dina.png"');
    expect(markup).toContain('value="int_secret"');
    expect(markup).toContain('value="cmp_secret"');
    for (const forbidden of [
      'RAW_SECRET_TOKEN', 'authorId', 'integrationId', 'platformCommentId',
      'sentimentConfidence', '>scm_secret<', '>pst_secret<', '>int_secret<',
      '>usr_secret<', 'javascript:alert(1)', 'https://cdn.example/avatar-dina.png</',
      '<b>Halo</b>',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
  });

  test('badge "Belum dibaca" hanya untuk isOwn=false & status != handled', () => {
    const onlyHandled = renderReplies({ comments: [cards[1]!] });
    expect(onlyHandled).not.toContain('Belum dibaca');
    expect(onlyHandled).toContain('Sudah ditangani');
  });
});

describe('query filter persis schema BE termasuk cursor', () => {
  test('hanya key strict yang dikirim; nilai tidak valid dibuang', () => {
    const params = new URLSearchParams(buildInboxParams({
      ...EMPTY_INBOX_FILTERS,
      status: 'needs_reply',
      unreadOnly: true,
      integrationId: 'int_1',
      campaignId: 'cmp_1',
      sentiment: 'positive',
      priority: 'high',
      sortBy: 'priority',
      cursor: CURSOR,
    }));
    expect([...params.entries()]).toEqual([
      ['limit', '20'],
      ['status', 'needs_reply'],
      ['unreadOnly', 'true'],
      ['integrationId', 'int_1'],
      ['campaignId', 'cmp_1'],
      ['sentiment', 'positive'],
      ['priority', 'high'],
      ['sortBy', 'priority'],
      ['cursor', CURSOR],
    ]);
    expect([...new URLSearchParams(buildInboxParams(EMPTY_INBOX_FILTERS)).entries()]).toEqual([
      ['limit', '20'],
    ]);
    expect([...new URLSearchParams(buildInboxParams({
      ...EMPTY_INBOX_FILTERS,
      unreadOnly: false, integrationId: 'bad/id', status: 'unknown' as never,
      cursor: 'not-a-date',
    })).entries()]).toEqual([['limit', '20']]);
    expect(buildPostCommentsPath('pst_secret', CURSOR)).toBe(
      `/posts/pst_secret/social-comments?cursor=${encodeURIComponent(CURSOR)}`,
    );
    expect(buildPostCommentsPath('pst_secret', null)).toBe('/posts/pst_secret/social-comments');
  });

  test('GET paths & cursor pagination persis', async () => {
    const i = stubFetch({ success: true, data: { comments: RAW_COMMENTS, nextCursor: CURSOR } });
    const page = await socialCommentsApi.getInbox({ ...EMPTY_INBOX_FILTERS, status: 'needs_reply', cursor: CURSOR });
    expect(i[0]?.url).toBe(`/api/posts/inbox?${buildInboxParams({ ...EMPTY_INBOX_FILTERS, status: 'needs_reply', cursor: CURSOR })}`);
    expect(i[0]?.init?.method).toBe('GET');
    expect((i[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
    expect(page.comments).toHaveLength(2);
    expect(page.nextCursor).toBe(CURSOR);

    const c = stubFetch({ success: true, data: { unreadCount: 7 } });
    expect(await socialCommentsApi.getInboxUnreadCount()).toBe(7);
    expect(c[0]?.url).toBe('/api/posts/inbox/unread-count');

    const p = stubFetch({ success: true, data: { comments: RAW_COMMENTS, nextCursor: null, unreadCount: 4 } });
    const postPage = await socialCommentsApi.getPostComments('pst_secret', CURSOR);
    expect(p[0]?.url).toBe(`/api/posts/pst_secret/social-comments?cursor=${encodeURIComponent(CURSOR)}`);
    expect(postPage.unreadCount).toBe(4);
    expect(postPage.nextCursor).toBeNull();

    const u = stubFetch({ success: true, data: { unreadCount: 4 } });
    expect(await socialCommentsApi.getPostUnreadCount('pst_secret')).toBe(4);
    expect(u[0]?.url).toBe('/api/posts/pst_secret/social-comments/unread-count');
  });
});

describe('read-only & isolasi state', () => {
  test('tidak ada tombol sync/reply/like/assign; hanya Muat lebih banyak', () => {
    const markup = renderReplies();
    const buttons = [...markup.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1] || '');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toContain('Muat lebih banyak');
    for (const forbidden of ['Balas', 'Sinkron', 'Tandai', 'Tetapkan', 'Suka', 'Favorit', 'Simpan']) {
      expect(markup).not.toMatch(new RegExp(`<button[^>]*>[^<]*${forbidden}`));
    }
    const panel = renderToStaticMarkup(<MemoryRouter><PostSocialCommentsView {...postViewProps} /></MemoryRouter>);
    expect(panel).toContain(SOCIAL_COMMENTS_HONEST_COPY);
    expect(panel).not.toContain('Konteks postingan');
    expect(panel).not.toMatch(/<button[^>]*>[^<]*(Balas|Sinkron|Tandai|Tetapkan|Suka)/);
  });

  test('hitungan belum dibaca gagal tidak menumbangkan daftar', () => {
    const markup = renderReplies({
      unreadStatus: 'error',
      unreadError: 'Hitungan belum dibaca belum dapat dimuat.',
    });
    expect(markup).toContain('Hitungan belum tersedia');
    expect(markup).toContain('Dina Pembeli');
    expect(markup).toContain('Muat lebih banyak');
  });

  test('401 & 400 dipetakan manusiawi tanpa kode internal', () => {
    expect(mapSocialCommentsError(new ApiError('NOT_AUTHENTICATED', 401), 'x')).toContain('Sesi Anda berakhir');
    expect(mapSocialCommentsError(new ApiError('VALIDATION_ERROR', 400), 'x')).toContain('Filter');
    expect(mapSocialCommentsError(new ApiError('NOT_AUTHENTICATED', 401), 'x')).not.toContain('NOT_AUTHENTICATED');
  });
});

describe('route /replies & menu shell terdaftar', () => {
  test('ProtectedLayout, APP_NAV_ITEMS, route-map dan panel detail postingan', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('replies') as { type: { name?: string } }).type.name).toBe('RepliesPage');
    expect(APP_NAV_ITEMS.some((i) => i.to === '/replies' && i.label === 'Komentar channel')).toBe(true);
    expect(APP_NAV_ITEMS.some((i) => i.to === '/comments' && i.label === 'Komentar')).toBe(true);
    const routeMap = await Bun.file(new URL('../app/route-map.ts', import.meta.url)).text();
    expect(routeMap).toContain("'/replies'");
    const detail = await Bun.file(new URL('../pages/PostDetailPage.tsx', import.meta.url)).text();
    expect(detail).toContain('<PostSocialCommentsSection postId={id || \'\'} />');
  });
});
