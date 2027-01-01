import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import {
  OAuth2ConnectCard,
  OAuth2ConnectCardView,
  type OAuth2ConnectCardViewProps,
} from '../components/channels/OAuth2ConnectCard';
import { OAuth2CallbackView } from '../pages/OAuth2CallbackPage';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import { normalizeConfigMetadata } from './channel-configs';
import {
  OAUTH2_CONNECT_SPECS,
  findOAuth2Config,
  findOAuth2ConnectedChannel,
  mapOAuth2AuthorizeError,
  mapOAuth2CallbackError,
  oauth2ConnectApi,
  startOAuth2Connect,
} from './oauth2-connect';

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

const REDDIT_AUTH_URL = 'https://www.reddit.com/api/v1/authorize?client_id=SECRET_REDDIT&state=STATE_SECRET';
const REDDIT_REDIRECT_URI = 'https://operator.example/integrations/social/reddit';
const REDDIT_CONFIG_ID = 'cfg_reddit_org';
const CODE = 'REDDIT_AUTH_CODE_SECRET';
const STATE = 'abcdef0123456789abcdef0123456789';

const metadata = normalizeConfigMetadata({
  success: true,
  data: {
    configs: [
      {
        id: 'cfg_kick',
        identifier: 'kick',
        name: 'Kick Org',
        enabled: true,
        redirectUri: 'https://operator.example/integrations/social/kick',
        hasClientId: true,
        hasClientSecret: true,
      },
      {
        id: REDDIT_CONFIG_ID,
        identifier: 'reddit',
        name: 'Reddit Org',
        enabled: true,
        redirectUri: REDDIT_REDIRECT_URI,
        hasClientId: true,
        hasClientSecret: true,
        clientSecret: 'SECRET_REDDIT',
      },
    ],
  },
});

const cardProps: OAuth2ConnectCardViewProps = {
  providerId: 'reddit',
  configStatus: 'ready',
  configError: null,
  onConfigRetry: () => {},
  redirectUri: REDDIT_REDIRECT_URI,
  connectedChannel: null,
  busy: false,
  error: null,
  onConnect: () => {},
};

const renderCard = (extra: Partial<OAuth2ConnectCardViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><OAuth2ConnectCardView {...cardProps} {...extra} /></MemoryRouter>);
const renderCallback = (
  status: 'loading' | 'ready' | 'error' | 'empty',
  error: string | null = null,
) => renderToStaticMarkup(
  <MemoryRouter>
    <OAuth2CallbackView
      providerId="reddit" status={status} error={error} onRetry={() => {}} canRetry={false}
    />
  </MemoryRouter>,
);

describe('entri registry Reddit persis spec BE & isolasi provider', () => {
  test('identifier, callbackPath, selector config & status 4c', () => {
    const spec = OAUTH2_CONNECT_SPECS.reddit;
    expect(spec.identifier).toBe('reddit');
    expect(spec.callbackPath).toBe('/integrations/social/reddit');
    expect(spec.authorizePath).toBe('/integrations/social/reddit/authorize');
    expect(spec.callbackApiPath).toBe('/integrations/social/reddit/callback');
    expect(findOAuth2Config(metadata, 'reddit')?.id).toBe(REDDIT_CONFIG_ID);
    expect(findOAuth2Config(metadata, 'kick')?.id).toBe('cfg_kick');
    expect(findOAuth2Config(metadata, 'tumblr')).toBeNull();
    expect(JSON.stringify(findOAuth2Config(metadata, 'reddit'))).not.toContain('SECRET_REDDIT');
    expect(findOAuth2ConnectedChannel([
      { id: 'int_1', label: 'Reddit Saya', statusText: 'Aktif', tokenText: 'Token tersimpan', providerIdentifier: 'reddit' },
    ], 'reddit')?.label).toBe('Reddit Saya');
  });
});

describe('authorize configId persis & navigasi url BE', () => {
  test('GET /integrations/social/reddit/authorize?configId & assign(url https BE)', async () => {
    const assigned: string[] = [];
    globalThis.window = {
      location: { assign: (url: string) => { assigned.push(url); } },
    } as unknown as Window & typeof globalThis;
    const c = stubFetch({ success: true, data: { url: REDDIT_AUTH_URL } });

    await startOAuth2Connect('reddit', REDDIT_CONFIG_ID, (url) => globalThis.window.location.assign(url));
    expect(assigned).toEqual([REDDIT_AUTH_URL]);
    expect(c[0]?.url).toBe(`/api/integrations/social/reddit/authorize?configId=${REDDIT_CONFIG_ID}`);
    expect(c[0]?.init?.method).toBe('GET');
    expect((c[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
  });

  test('402/403/409/401 manusiawi tanpa kode/status internal', () => {
    const spec = OAUTH2_CONNECT_SPECS.reddit;
    expect(mapOAuth2AuthorizeError('reddit', new ApiError('PAYMENT_REQUIRED', 402))).toBe(spec.authorize402Copy);
    expect(mapOAuth2AuthorizeError('reddit', new ApiError('FORBIDDEN', 403))).toBe(spec.authorize403Copy);
    expect(mapOAuth2AuthorizeError('reddit', new ApiError('CONFLICT', 409, 'Konfigurasi redirect URI tidak diizinkan.')))
      .toBe(spec.authorize409Copy);
    expect(mapOAuth2AuthorizeError('reddit', new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    expect(spec.configMissingCopy).toContain('konfigurasi channel Reddit');
    for (const msg of [
      spec.authorize402Copy, spec.authorize403Copy, spec.authorize409Copy, spec.configMissingCopy,
    ]) {
      expect(msg).not.toContain('CONFLICT');
      expect(msg).not.toContain('https://');
      expect(msg).not.toContain('clientId');
    }
  });

  test('kartu Reddit: copy self-post jujur, redirectUri BE, tanpa form clientId/secret', () => {
    const markup = renderCard();
    expect(markup).toContain('>Reddit<');
    expect(markup).toContain('Penghubungan memakai konfigurasi channel Reddit milik organisasi.');
    expect(markup).toContain(OAUTH2_CONNECT_SPECS.reddit.capabilityNote!);
    expect(markup).toContain('judul dan subreddit');
    expect(markup).toContain('media belum tersedia');
    expect(markup).toContain(`Alamat pengalihan pada konfigurasi: ${REDDIT_REDIRECT_URI}`);
    expect(markup).toContain('>Hubungkan<');
    expect(markup).not.toContain(REDDIT_CONFIG_ID);
    expect(markup).not.toContain('SECRET_REDDIT');
    expect(markup).not.toContain('clientId');
    expect(markup).not.toContain('clientSecret');

    const noConfig = renderToStaticMarkup(
      <MemoryRouter>
        <OAuth2ConnectCard
          providerId="reddit"
          configStatus="ready"
          configError={null}
          onConfigRetry={() => {}}
          metadata={metadata.filter((c) => c.identifier !== 'reddit')}
          channels={[]}
          onFocusConfigForm={() => {}}
        />
      </MemoryRouter>,
    );
    expect(noConfig).not.toContain('Alamat pengalihan pada konfigurasi:');
    expect(OAUTH2_CONNECT_SPECS.reddit.configMissingCopy).toContain('Buat konfigurasi channel Reddit');

    const connected = renderCard({
      connectedChannel: {
        id: 'int_reddit', label: 'Reddit Saya', statusText: 'Aktif',
        tokenText: 'Token tersimpan', providerIdentifier: 'reddit',
      },
    });
    expect(connected).toContain('Reddit Saya');
    expect(connected).toContain('Token tersimpan');
    expect(connected).not.toContain('>Hubungkan<');
  });
});

describe('callback body {code,state} persis & code/state tidak dirender', () => {
  test('POST /integrations/social/reddit/callback strict dengan CSRF', async () => {
    const c = stubFetch({ success: true, data: { integration: { id: 'int_secret', name: 'Reddit' } } }, 201);
    const result = await oauth2ConnectApi.callback('reddit', CODE, STATE);
    expect(result).toEqual({ connected: true });
    expect(JSON.stringify(result)).not.toContain('int_secret');
    expect(c[0]?.url).toBe('/api/integrations/social/reddit/callback');
    expect(c[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(c[0]?.init?.body))).toEqual({ code: CODE, state: STATE });
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
  });

  test('4 state callback & 400/402/403/409/401 manusiawi tanpa code/state mentah', () => {
    const spec = OAUTH2_CONNECT_SPECS.reddit;
    expect(renderCallback('loading')).toContain('Menyelesaikan penghubungan…');
    const ready = renderCallback('ready');
    expect(ready).toContain('Reddit terhubung.');
    expect(ready).toContain('href="/settings/channels"');
    const failed = renderCallback('error', spec.callback400Copy);
    expect(failed).toContain(spec.callback400Copy);
    expect(failed).toContain('href="/settings/channels"');
    expect(renderCallback('empty')).toContain('Tautan penghubungan Reddit tidak memiliki kode atau state');
    for (const markup of [renderCallback('loading'), ready, failed, renderCallback('empty')]) {
      expect(markup).not.toContain(CODE);
      expect(markup).not.toContain(STATE);
      expect(markup).not.toContain('token');
    }
    expect(mapOAuth2CallbackError('reddit', new ApiError('VALIDATION_ERROR', 400))).toBe(spec.callback400Copy);
    expect(mapOAuth2CallbackError('reddit', new ApiError('PAYMENT_REQUIRED', 402))).toBe(spec.authorize402Copy);
    expect(mapOAuth2CallbackError('reddit', new ApiError('FORBIDDEN', 403))).toBe(spec.callback403Copy);
    expect(mapOAuth2CallbackError('reddit', new ApiError('CONFLICT', 409))).toBe(spec.authorize409Copy);
    expect(mapOAuth2CallbackError('reddit', new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    for (const msg of [spec.callback400Copy, spec.callback403Copy]) {
      expect(msg).not.toContain('VALIDATION_ERROR');
      expect(msg).not.toContain('FORBIDDEN');
    }
  });
});

describe('route persis & regresi Tumblr/Kick utuh', () => {
  test('tumblr, kick, reddit terdaftar persis tanpa wildcard :provider', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('integrations/social/tumblr') as { type: { name?: string } }).type.name)
      .toBe('TumblrCallbackPage');
    const kick = byPath.get('integrations/social/kick') as { props: { providerId: string } };
    const reddit = byPath.get('integrations/social/reddit') as { props: { providerId: string } };
    expect(kick.props.providerId).toBe('kick');
    expect(reddit.props.providerId).toBe('reddit');
    expect(children.map((c) => c.path)).not.toContain('integrations/social/:provider');
    expect(OAUTH2_CONNECT_SPECS.tumblr.callbackPath).toBe('/integrations/social/tumblr');
    expect(OAUTH2_CONNECT_SPECS.kick.callbackPath).toBe('/integrations/social/kick');
    expect((await import('./tumblr-oauth')).TUMBLR_AUTHORIZE_402_COPY)
      .toBe(OAUTH2_CONNECT_SPECS.tumblr.authorize402Copy);
  });
});
