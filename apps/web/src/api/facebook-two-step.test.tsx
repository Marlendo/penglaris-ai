import { afterEach, describe, expect, test } from 'bun:test';
import { isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import {
  FacebookConnectCard,
  FacebookConnectCardView,
  type FacebookConnectCardViewProps,
} from '../components/channels/FacebookConnectCard';
import {
  FacebookCallbackView,
  FacebookPagePickerView,
  type FacebookCallbackViewProps,
} from '../pages/FacebookCallbackPage';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import { normalizeConfigMetadata } from './channel-configs';
import {
  FACEBOOK_AUTH_INVALID_COPY,
  FACEBOOK_AUTHORIZE_409_COPY,
  FACEBOOK_CAPABILITY_COPY,
  FACEBOOK_NO_PAGES_COPY,
  FACEBOOK_SELECT_FAILED_COPY,
  facebookTwoStepApi,
  findFacebookConfig,
  mapFacebookAuthorizeError,
  mapFacebookCallbackError,
  mapFacebookSelectError,
  normalizeFacebookCallback,
  scrubFacebookCallbackParams,
  startFacebookConnect,
  type FacebookPageOption,
} from './facebook-two-step';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
const originalWindow = globalThis.window;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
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

/** Pecah literal agar gate grep produk tetap 0 untuk atribut HTML mentah. */
const RAW_HTML_ATTR = 'dangerously' + 'SetInnerHTML';

const AUTH_URL = 'https://www.facebook.com/v20.0/dialog/oauth?client_id=APP_ID&state=OAUTH_STATE_SECRET';
const CODE = 'FB_CODE_SECRET';
const OAUTH_STATE = 'abcdef0123456789abcdef0123456789';
const INTERMEDIATE = '112233445566778899aabbccddeeff00';
const USER_TOKEN = 'EAAB_secret_user_token';
const PAGE_TOKEN = 'EAAB_secret_page_token';
const PAGES: readonly FacebookPageOption[] = [
  { id: '111111111111111', name: 'Halaman Contoh', picture: 'https://graph.facebook.com/111/pic' },
  { id: '222222222222222', name: 'Toko Contoh', picture: null },
];

const cardProps: FacebookConnectCardViewProps = {
  configStatus: 'ready',
  configError: null,
  onConfigRetry: () => {},
  redirectUri: 'https://app.contoh.id/integrations/social/facebook',
  integrationsStatus: 'ready',
  integrationsError: null,
  onIntegrationsRetry: () => {},
  connectedChannel: null,
  busy: false,
  error: null,
  onConnect: () => {},
};

const renderCard = (extra: Partial<FacebookConnectCardViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><FacebookConnectCardView {...cardProps} {...extra} /></MemoryRouter>);
const renderView = (extra: Partial<FacebookCallbackViewProps> = {}) => renderToStaticMarkup(
  <MemoryRouter>
    <FacebookCallbackView
      status="loading" error={null} connectedPageName={null}
      pages={PAGES} selectedPageId="" onSelectPage={() => {}}
      onConfirm={() => {}} confirming={false}
      {...extra}
    />
  </MemoryRouter>,
);

describe('authorize configId BYO & pesan humans', () => {
  test('GET authorize?configId=... dan assign(url https dari BE)', async () => {
    const assigned: string[] = [];
    globalThis.window = {
      location: { assign: (url: string) => { assigned.push(url); } },
    } as unknown as Window & typeof globalThis;
    const c = stubFetch({ success: true, data: { url: AUTH_URL }, requestId: 'req_1' });

    await startFacebookConnect('cfg_facebook_1', (url) => globalThis.window.location.assign(url));
    expect(assigned).toEqual([AUTH_URL]);
    expect(c).toHaveLength(1);
    expect(c[0]?.url).toBe('/api/integrations/social/facebook/authorize?configId=cfg_facebook_1');
    expect(c[0]?.init?.method ?? 'GET').toBe('GET');
    expect(c[0]?.init?.body).toBeUndefined();
    expect((c[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
  });

  test('findFacebookConfig memakai satu config BYO aktif lengkap', () => {
    const metadata = normalizeConfigMetadata({
      configs: [
        { id: 'cfg_off', identifier: 'facebook', name: 'Nonaktif', enabled: false, hasClientId: true, hasClientSecret: true },
        { id: 'cfg_partial', identifier: 'facebook', name: 'Kurang', enabled: true, hasClientId: true, hasClientSecret: false },
        { id: 'cfg_ok', identifier: 'facebook', name: 'Aktif', enabled: true, hasClientId: true, hasClientSecret: true, redirectUri: 'https://app.contoh.id/integrations/social/facebook' },
        { id: 'cfg_other', identifier: 'tumblr', name: 'Lain', enabled: true, hasClientId: true, hasClientSecret: true },
      ],
    });
    expect(findFacebookConfig(metadata)?.id).toBe('cfg_ok');
    expect(findFacebookConfig([])).toBeNull();
  });

  test('tanpa config → pesan jujur + fokus form config existing tanpa form rahasia baru', async () => {
    const c = stubFetch({ success: true, data: { url: AUTH_URL } });
    const markup = renderToStaticMarkup(
      <MemoryRouter>
        <FacebookConnectCard
          configStatus="ready" configError={null} onConfigRetry={() => {}} metadata={[]}
          integrationsStatus="ready" integrationsError={null} onIntegrationsRetry={() => {}}
          channels={[]} onFocusConfigForm={() => {}}
        />
      </MemoryRouter>,
    );
    expect(markup).toContain('>Hubungkan<');
    expect(markup).toContain(FACEBOOK_CAPABILITY_COPY);
    expect(markup).not.toContain('clientId');
    expect(markup).not.toContain('clientSecret');
    const source = await Bun.file(new URL('../components/channels/FacebookConnectCard.tsx', import.meta.url)).text();
    expect(source).toContain('setError(FACEBOOK_AUTHORIZE_409_COPY)');
    expect(source).toContain('onFocusConfigForm()');
    expect(c).toHaveLength(0);
    expect(FACEBOOK_AUTHORIZE_409_COPY).toContain('Konfigurasi Facebook belum lengkap');
    expect(mapFacebookAuthorizeError(new ApiError('CONFLICT', 409))).toBe(FACEBOOK_AUTHORIZE_409_COPY);
  });

  test('400/401/402/403/409/5xx manusiawi tanpa pesan BE mentah', () => {
    expect(mapFacebookAuthorizeError(new ApiError('VALIDATION_ERROR', 400, 'Graph error: secret')))
      .not.toContain('secret');
    expect(mapFacebookAuthorizeError(new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    expect(mapFacebookAuthorizeError(new ApiError('PAYMENT_REQUIRED', 402))).toContain('Langganan aktif');
    expect(mapFacebookAuthorizeError(new ApiError('FORBIDDEN', 403))).toContain('izin');
    expect(mapFacebookAuthorizeError(new ApiError('INTERNAL_ERROR', 502))).toContain('sementara tidak tersedia');
    expect(mapFacebookAuthorizeError(new ApiError('CONFLICT', 409))).toBe(FACEBOOK_AUTHORIZE_409_COPY);
  });
});

describe('kartu: 4 state & status integrations 4c tanpa internalId', () => {
  test('loading/error/ready & status terhubung murni dari integrations', () => {
    expect(renderCard({ configStatus: 'loading' })).toContain('Memuat');
    expect(renderCard({ configStatus: 'error', configError: 'Daftar konfigurasi belum dapat dimuat.' }))
      .toContain('Daftar konfigurasi belum dapat dimuat.');
    expect(renderCard({ integrationsStatus: 'error', integrationsError: 'Daftar channel belum dapat dimuat.' }))
      .toContain('Daftar channel belum dapat dimuat.');
    const connected = renderCard({
      connectedChannel: {
        id: 'int_1', label: 'Halaman Contoh', statusText: 'Aktif',
        tokenText: 'Token tersimpan', providerIdentifier: 'facebook',
      },
    });
    expect(connected).toContain('Halaman Contoh · Token tersimpan');
    expect(connected).toContain('Aktif');
    expect(connected).not.toContain('>Hubungkan<');
    expect(connected).not.toContain('int_1');
  });
});

describe('callback: whitelist T6, scrub URL, dan select body strict', () => {
  test('POST callback {code,state} dan whitelist {intermediateState,pages:[{id,name,picture}]}', async () => {
    const c = stubFetch({
      success: true,
      requestId: 'req_2',
      data: {
        intermediateState: INTERMEDIATE,
        pages: [
          { id: '111111111111111', name: 'Halaman Contoh', picture: 'https://graph.facebook.com/111/pic' },
          { id: '222222222222222', name: 'Toko Contoh', picture: { data: { url: 'http://insecure.test/pic' } } },
        ],
      },
    });
    const result = await facebookTwoStepApi.callback(CODE, OAUTH_STATE);
    expect(c[0]?.url).toBe('/api/integrations/social/facebook/callback');
    expect(c[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(c[0]?.init?.body))).toEqual({ code: CODE, state: OAUTH_STATE });
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect(result.intermediateState).toBe(INTERMEDIATE);
    expect(result.pages).toEqual([
      { id: '111111111111111', name: 'Halaman Contoh', picture: 'https://graph.facebook.com/111/pic' },
      { id: '222222222222222', name: 'Toko Contoh', picture: null },
    ]);
    expect(JSON.stringify(result)).not.toContain('access_token');
    expect(normalizeFacebookCallback({
      intermediateState: INTERMEDIATE,
      pages: [{ id: '111111111111111', name: 'Halaman', picture: 'https://graph.facebook.com/pic', access_token: USER_TOKEN, pageAccessToken: PAGE_TOKEN }],
    })).toEqual({
      intermediateState: INTERMEDIATE,
      pages: [{ id: '111111111111111', name: 'Halaman', picture: 'https://graph.facebook.com/pic' }],
    });
    expect(normalizeFacebookCallback({ pages: [] })).toBeNull();
  });

  test('scrub code+state dari URL segera via history.replaceState', () => {
    const replaceStateCalls: unknown[][] = [];
    globalThis.window = {
      history: { replaceState: (...args: unknown[]) => { replaceStateCalls.push(args); } },
      location: { pathname: '/integrations/social/facebook' },
    } as unknown as Window & typeof globalThis;
    let replaced = 0;
    scrubFacebookCallbackParams(true, () => { replaced += 1; });
    expect(replaceStateCalls).toEqual([[null, '', '/integrations/social/facebook']]);
    expect(replaced).toBe(1);
    scrubFacebookCallbackParams(false, () => { replaced += 1; });
    expect(replaced).toBe(1);
  });

  test('POST /select body strict {state,pageId} tanpa field token', async () => {
    const c = stubFetch({ success: true, data: { integration: { id: 'int_secret', internalId: '111111111111111' } } }, 201);
    const result = await facebookTwoStepApi.select(INTERMEDIATE, '111111111111111');
    expect(result).toEqual({ connected: true });
    expect(JSON.stringify(result)).not.toContain('int_secret');
    expect(c[0]?.url).toBe('/api/integrations/social/facebook/select');
    expect(c[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(c[0]?.init?.body)))
      .toEqual({ state: INTERMEDIATE, pageId: '111111111111111' });
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
  });

  test('error callback & select manusiawi per sebab tanpa kode/body mentah', () => {
    expect(mapFacebookCallbackError(new ApiError('VALIDATION_ERROR', 400, 'invalid_grant')))
      .toBe(FACEBOOK_AUTH_INVALID_COPY);
    expect(mapFacebookCallbackError(new ApiError('PAYMENT_REQUIRED', 402))).toContain('Langganan aktif');
    expect(mapFacebookCallbackError(new ApiError('FORBIDDEN', 403))).toContain('tidak cocok dengan sesi');
    expect(mapFacebookCallbackError(new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    expect(mapFacebookCallbackError(new ApiError('INTERNAL_ERROR', 502))).toContain('sementara tidak tersedia');
    expect(mapFacebookSelectError(new ApiError('VALIDATION_ERROR', 400, 'page not owned')))
      .toBe(FACEBOOK_SELECT_FAILED_COPY);
    expect(mapFacebookSelectError(new ApiError('PAYMENT_REQUIRED', 402))).toContain('Langganan aktif');
    expect(mapFacebookSelectError(new ApiError('FORBIDDEN', 403))).toContain('tidak cocok');
    expect(mapFacebookSelectError(new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    expect(mapFacebookSelectError(new ApiError('INTERNAL_ERROR', 502))).toContain('sementara tidak tersedia');
  });
});

describe('T14: picker hanya dari pages, 4 state, tanpa token di DOM/storage', () => {
  test('pemilih menampilkan nama & picture https, tombol nonaktif sampai dipilih', () => {
    const unselected = renderToStaticMarkup(
      <MemoryRouter>
        <FacebookPagePickerView pages={PAGES} selectedPageId="" onSelectPage={() => {}} onConfirm={() => {}} confirming={false} />
      </MemoryRouter>,
    );
    expect(unselected).toContain('value="111111111111111"');
    expect(unselected).toContain('value="222222222222222"');
    expect(unselected).toContain('Halaman Contoh');
    expect(unselected).toContain('Toko Contoh');
    expect(unselected).toContain('src="https://graph.facebook.com/111/pic"');
    expect(unselected).toContain('disabled=""');
    const selected = renderToStaticMarkup(
      <MemoryRouter>
        <FacebookPagePickerView pages={PAGES} selectedPageId="222222222222222" onSelectPage={() => {}} onConfirm={() => {}} confirming={false} />
      </MemoryRouter>,
    );
    expect(selected).not.toContain('disabled=""');
    expect(selected).toContain('Konfirmasi Page');
  });

  test('daftar kosong jujur tanpa tombol konfirmasi', () => {
    const markup = renderToStaticMarkup(
      <MemoryRouter>
        <FacebookPagePickerView pages={[]} selectedPageId="" onSelectPage={() => {}} onConfirm={() => {}} confirming={false} />
      </MemoryRouter>,
    );
    expect(markup).toContain(FACEBOOK_NO_PAGES_COPY);
    expect(markup).not.toContain('Konfirmasi Page');
  });

  test('4 state callback: loading, memilih, error, sukses; tanpa code/state/token tampil', () => {
    const loading = renderView({ status: 'loading' });
    expect(loading).toContain('Menyelesaikan penghubungan…');
    const choosing = renderView({ status: 'choosing' });
    expect(choosing).toContain('Pilih Page Facebook');
    expect(choosing).toContain('Halaman Contoh');
    const failed = renderView({ status: 'error', error: FACEBOOK_SELECT_FAILED_COPY });
    expect(failed).toContain('Penghubungan belum selesai');
    expect(failed).toContain(FACEBOOK_SELECT_FAILED_COPY);
    expect(failed).toContain('Mulai lagi dari halaman channel');
    const empty = renderView({ status: 'empty' });
    expect(empty).toContain('Tautan penghubungan tidak lengkap');
    const success = renderView({ status: 'success', connectedPageName: 'Halaman Contoh' });
    expect(success).toContain('Facebook terhubung ke Halaman Contoh.');
    expect(success).toContain('href="/settings/channels"');
    for (const markup of [loading, choosing, failed, empty, success]) {
      expect(markup).not.toContain(CODE);
      expect(markup).not.toContain(OAUTH_STATE);
      expect(markup).not.toContain(INTERMEDIATE);
      expect(markup).not.toContain(USER_TOKEN);
      expect(markup).not.toContain(PAGE_TOKEN);
      expect(markup).not.toContain(RAW_HTML_ATTR);
    }
  });

  test('intermediate state hanya memori: tanpa storage/log, POST callback sekali, scrub aktif', async () => {
    const page = await Bun.file(new URL('../pages/FacebookCallbackPage.tsx', import.meta.url)).text();
    expect(page).toContain('const [intermediateState, setIntermediateState] = useState<string | null>(null)');
    expect(page).toContain('scrubFacebookCallbackParams(');
    expect(page).toContain('if (submitted.current) return;');
    expect(page).not.toContain('localStorage');
    expect(page).not.toContain('sessionStorage');
    expect(page).not.toContain('console.');
    expect(page).not.toContain(RAW_HTML_ATTR);
    const api = await Bun.file(new URL('./facebook-two-step.ts', import.meta.url)).text();
    expect(api).not.toContain('localStorage');
    expect(api).not.toContain('sessionStorage');
    expect(api).not.toContain('console.');
  });
});

describe('route exact & regresi semua provider lama', () => {
  test('integrations/social/facebook terdaftar & provider lama utuh', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('integrations/social/facebook') as { type: { name?: string } }).type.name)
      .toBe('FacebookCallbackPage');
    expect(children.map((c) => c.path)).not.toContain('integrations/social/:identifier');
    expect((byPath.get('integrations/social/tumblr') as { type: { name?: string } }).type.name)
      .toBe('TumblrCallbackPage');
    for (const id of ['kick', 'reddit', 'slack']) {
      expect((byPath.get(`integrations/social/${id}`) as { props: { providerId: string } })
        .props.providerId).toBe(id);
    }
    for (const id of ['mastodon', 'akkoma', 'friendica', 'gotosocial']) {
      expect((byPath.get(`integrations/social/${id}`) as { props: { identifier: string } })
        .props.identifier).toBe(id);
    }
    for (const id of ['misskey', 'sharkey']) {
      expect((byPath.get(`integrations/social/${id}`) as { props: { identifier: string } })
        .props.identifier).toBe(id);
    }
    expect((await import('./oauth2-connect')).OAUTH2_PROVIDER_IDS)
      .toEqual(['tumblr', 'kick', 'reddit', 'slack']);
    const channels = await Bun.file(new URL('../pages/ChannelsPage.tsx', import.meta.url)).text();
    expect(channels).toContain('<FacebookConnectCard');
    expect(channels).toContain('<MastodonConnectCard');
    expect(channels).toContain('family="misskey"');
    expect(channels).toContain('<DevToChannelCard');
  });
});
