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
import { normalizeConfigMetadata, findTumblrOAuthConfig } from './channel-configs';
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

const KICK_AUTH_URL = 'https://id.kick.com/oauth/authorize?client_id=SECRET_KICK&state=STATE_SECRET';
const KICK_REDIRECT_URI = 'https://operator.example/integrations/social/kick';
const KICK_CONFIG_ID = 'cfg_kick_org';
const CODE = 'KICK_AUTH_CODE_SECRET';
const STATE = 'abcdef0123456789abcdef0123456789';

const metadata = normalizeConfigMetadata({
  success: true,
  data: {
    configs: [
      {
        id: 'cfg_tumblr',
        identifier: 'tumblr',
        name: 'Tumblr Org',
        enabled: true,
        redirectUri: 'https://operator.example/integrations/social/tumblr',
        hasClientId: true,
        hasClientSecret: true,
      },
      {
        id: KICK_CONFIG_ID,
        identifier: 'kick',
        name: 'Kick Org',
        enabled: true,
        redirectUri: KICK_REDIRECT_URI,
        hasClientId: true,
        hasClientSecret: true,
        clientSecret: 'SECRET_KICK',
      },
    ],
  },
});

const cardProps: OAuth2ConnectCardViewProps = {
  providerId: 'kick',
  configStatus: 'ready' as const,
  configError: null,
  onConfigRetry: () => {},
  redirectUri: KICK_REDIRECT_URI,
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
      providerId="kick" status={status} error={error} onRetry={() => {}} canRetry={false}
    />
  </MemoryRouter>,
);

describe('kontrak spec Kick persis BE 4al & regresi Tumblr', () => {
  test('identifier & path persis; config selector terisolasi per provider', () => {
    expect(OAUTH2_CONNECT_SPECS.kick.identifier).toBe('kick');
    expect(OAUTH2_CONNECT_SPECS.kick.callbackPath).toBe('/integrations/social/kick');
    expect(OAUTH2_CONNECT_SPECS.kick.authorizePath).toBe('/integrations/social/kick/authorize');
    expect(OAUTH2_CONNECT_SPECS.kick.callbackApiPath).toBe('/integrations/social/kick/callback');
    expect(findOAuth2Config(metadata, 'kick')?.id).toBe(KICK_CONFIG_ID);
    expect(findTumblrOAuthConfig(metadata)?.id).toBe('cfg_tumblr');
    expect(JSON.stringify(findOAuth2Config(metadata, 'kick'))).not.toContain('SECRET_KICK');
    expect(findOAuth2ConnectedChannel([
      { id: 'int_1', label: 'Kick Saya', statusText: 'Aktif', tokenText: 'Token tersimpan', providerIdentifier: 'kick' },
    ], 'kick')?.label).toBe('Kick Saya');
  });
});

describe('authorize configId persis & navigasi url BE', () => {
  test('GET /integrations/social/kick/authorize?configId & assign(url https BE)', async () => {
    const assigned: string[] = [];
    globalThis.window = {
      location: { assign: (url: string) => { assigned.push(url); } },
    } as unknown as Window & typeof globalThis;
    const c = stubFetch({ success: true, data: { url: KICK_AUTH_URL } });

    await startOAuth2Connect('kick', KICK_CONFIG_ID, (url) => globalThis.window.location.assign(url));
    expect(assigned).toEqual([KICK_AUTH_URL]);
    expect(c[0]?.url).toBe(`/api/integrations/social/kick/authorize?configId=${KICK_CONFIG_ID}`);
    expect(c[0]?.init?.method).toBe('GET');
    expect((c[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
  });

  test('402/403/409/401 manusiawi tanpa kode/status internal', () => {
    const spec = OAUTH2_CONNECT_SPECS.kick;
    expect(mapOAuth2AuthorizeError('kick', new ApiError('PAYMENT_REQUIRED', 402))).toBe(spec.authorize402Copy);
    expect(mapOAuth2AuthorizeError('kick', new ApiError('FORBIDDEN', 403))).toBe(spec.authorize403Copy);
    expect(mapOAuth2AuthorizeError('kick', new ApiError('CONFLICT', 409, 'Konfigurasi redirect URI tidak diizinkan.')))
      .toBe(spec.authorize409Copy);
    expect(mapOAuth2AuthorizeError('kick', new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    expect(spec.configMissingCopy).toContain('konfigurasi channel Kick');
    for (const msg of [
      spec.authorize402Copy, spec.authorize403Copy, spec.authorize409Copy, spec.configMissingCopy,
    ]) {
      expect(msg).not.toContain('CONFLICT');
      expect(msg).not.toContain('https://');
      expect(msg).not.toContain('clientId');
    }
  });

  test('kartu Kick: judul, copy teks-saja, redirectUri BE, tanpa clientId/secret form', () => {
    const markup = renderCard();
    expect(markup).toContain('>Kick<');
    expect(markup).toContain('Penghubungan memakai konfigurasi channel Kick milik organisasi.');
    expect(markup).toContain(OAUTH2_CONNECT_SPECS.kick.capabilityNote!);
    expect(markup).toContain(`Alamat pengalihan pada konfigurasi: ${KICK_REDIRECT_URI}`);
    expect(markup).toContain('>Hubungkan<');
    expect(markup).not.toContain(KICK_CONFIG_ID);
    expect(markup).not.toContain('SECRET_KICK');
    expect(markup).not.toContain('clientId');
    expect(markup).not.toContain('clientSecret');
    expect(markup).not.toContain('Kirim media');
    expect(markup).not.toContain('mengirim media');

    const noConfig = renderToStaticMarkup(
      <MemoryRouter>
        <OAuth2ConnectCard
          providerId="kick"
          configStatus="ready"
          configError={null}
          onConfigRetry={() => {}}
          metadata={metadata.filter((c) => c.identifier !== 'kick')}
          channels={[]}
          onFocusConfigForm={() => {}}
        />
      </MemoryRouter>,
    );
    expect(noConfig).not.toContain('Alamat pengalihan pada konfigurasi:');
    expect(OAUTH2_CONNECT_SPECS.kick.configMissingCopy).toContain('Buat konfigurasi channel Kick');

    const connected = renderCard({
      connectedChannel: {
        id: 'int_kick', label: 'Chat Kick Saya', statusText: 'Aktif',
        tokenText: 'Token tersimpan', providerIdentifier: 'kick',
      },
    });
    expect(connected).toContain('Chat Kick Saya');
    expect(connected).toContain('Token tersimpan');
    expect(connected).not.toContain('>Hubungkan<');
  });
});

describe('callback body {code,state} persis & code/state tidak dirender', () => {
  test('POST /integrations/social/kick/callback strict dengan CSRF', async () => {
    const c = stubFetch({ success: true, data: { integration: { id: 'int_secret', name: 'Kick' } } }, 201);
    const result = await oauth2ConnectApi.callback('kick', CODE, STATE);
    expect(result).toEqual({ connected: true });
    expect(JSON.stringify(result)).not.toContain('int_secret');
    expect(c[0]?.url).toBe('/api/integrations/social/kick/callback');
    expect(c[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(c[0]?.init?.body))).toEqual({ code: CODE, state: STATE });
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
  });

  test('4 state callback & 400/403 manusiawi tanpa code/state mentah', () => {
    const spec = OAUTH2_CONNECT_SPECS.kick;
    expect(renderCallback('loading')).toContain('Menyelesaikan penghubungan…');
    const ready = renderCallback('ready');
    expect(ready).toContain('Kick terhubung.');
    expect(ready).toContain('href="/settings/channels"');
    const failed = renderCallback('error', spec.callback400Copy);
    expect(failed).toContain(spec.callback400Copy);
    expect(failed).toContain('href="/settings/channels"');
    expect(renderCallback('empty')).toContain('Tautan penghubungan Kick tidak memiliki kode atau state');
    for (const markup of [renderCallback('loading'), ready, failed, renderCallback('empty')]) {
      expect(markup).not.toContain(CODE);
      expect(markup).not.toContain(STATE);
      expect(markup).not.toContain('token');
    }
    expect(mapOAuth2CallbackError('kick', new ApiError('VALIDATION_ERROR', 400))).toBe(spec.callback400Copy);
    expect(mapOAuth2CallbackError('kick', new ApiError('FORBIDDEN', 403))).toBe(spec.callback403Copy);
    expect(mapOAuth2CallbackError('kick', new ApiError('CONFLICT', 409))).toBe(spec.authorize409Copy);
    expect(mapOAuth2CallbackError('kick', new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    expect(spec.callback400Copy).not.toContain('VALIDATION_ERROR');
    expect(spec.callback403Copy).not.toContain('FORBIDDEN');
  });
});

describe('route persis & regresi Tumblr utuh', () => {
  test('kick & tumblr terdaftar persis, tanpa wildcard :provider', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('integrations/social/tumblr') as { type: { name?: string } }).type.name)
      .toBe('TumblrCallbackPage');
    const kickElement = byPath.get('integrations/social/kick') as {
      type: { name?: string }; props: { providerId: string };
    };
    expect(kickElement.type.name).toBe('OAuth2CallbackPage');
    expect(kickElement.props.providerId).toBe('kick');
    expect(children.map((c) => c.path)).not.toContain('integrations/social/:provider');
    expect((await import('./tumblr-oauth')).TUMBLR_AUTHORIZE_402_COPY)
      .toBe(OAUTH2_CONNECT_SPECS.tumblr.authorize402Copy);
  });
});
