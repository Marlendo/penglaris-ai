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
  type OAuth2ProviderId,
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

const SLACK_AUTH_URL = 'https://slack.com/oauth/v2/authorize?client_id=SECRET_SLACK&state=STATE_SECRET';
const SLACK_REDIRECT_URI = 'https://operator.example/integrations/social/slack';
const SLACK_CONFIG_ID = 'cfg_slack_org';
const CODE = 'SLACK_AUTH_CODE_SECRET';
const STATE = 'abcdef0123456789abcdef0123456789';

const metadata = normalizeConfigMetadata({
  success: true,
  data: {
    configs: [
      {
        id: 'cfg_reddit',
        identifier: 'reddit',
        name: 'Reddit Org',
        enabled: true,
        redirectUri: 'https://operator.example/integrations/social/reddit',
        hasClientId: true,
        hasClientSecret: true,
      },
      {
        id: SLACK_CONFIG_ID,
        identifier: 'slack',
        name: 'Slack Org',
        enabled: true,
        redirectUri: SLACK_REDIRECT_URI,
        hasClientId: true,
        hasClientSecret: true,
        clientSecret: 'SECRET_SLACK',
      },
    ],
  },
});

const cardProps: OAuth2ConnectCardViewProps = {
  providerId: 'slack',
  configStatus: 'ready',
  configError: null,
  onConfigRetry: () => {},
  redirectUri: SLACK_REDIRECT_URI,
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
      providerId="slack" status={status} error={error} onRetry={() => {}} canRetry={false}
    />
  </MemoryRouter>,
);

describe('entri registry Slack persis spec BE & isolasi provider', () => {
  test('identifier, callbackPath, selector config & status 4c', async () => {
    const spec = OAUTH2_CONNECT_SPECS.slack;
    expect(spec.identifier).toBe('slack');
    expect(spec.callbackPath).toBe('/integrations/social/slack');
    expect(spec.authorizePath).toBe('/integrations/social/slack/authorize');
    expect(spec.callbackApiPath).toBe('/integrations/social/slack/callback');
    const beSpec = await Bun.file(new URL(
      '../../../../apps/api/src/lib/oauth2-providers.ts', import.meta.url,
    )).text();
    expect(beSpec).toContain("identifier: 'slack'");
    expect(beSpec).toContain("callbackPath: SLACK_CALLBACK_PATH");
    expect(beSpec).toContain("export const SLACK_CALLBACK_PATH = '/integrations/social/slack'");
    expect(findOAuth2Config(metadata, 'slack')?.id).toBe(SLACK_CONFIG_ID);
    expect(findOAuth2Config(metadata, 'reddit')?.id).toBe('cfg_reddit');
    expect(findOAuth2Config(metadata, 'tumblr')).toBeNull();
    expect(JSON.stringify(findOAuth2Config(metadata, 'slack'))).not.toContain('SECRET_SLACK');
    expect(findOAuth2ConnectedChannel([
      { id: 'int_1', label: 'Slack Workspace', statusText: 'Aktif', tokenText: 'Token tersimpan', providerIdentifier: 'slack' },
    ], 'slack')?.label).toBe('Slack Workspace');
  });
});

describe('authorize configId persis & navigasi url BE', () => {
  test('GET /integrations/social/slack/authorize?configId & assign(url https BE)', async () => {
    const assigned: string[] = [];
    globalThis.window = {
      location: { assign: (url: string) => { assigned.push(url); } },
    } as unknown as Window & typeof globalThis;
    const c = stubFetch({ success: true, data: { url: SLACK_AUTH_URL } });

    await startOAuth2Connect('slack', SLACK_CONFIG_ID, (url) => globalThis.window.location.assign(url));
    expect(assigned).toEqual([SLACK_AUTH_URL]);
    expect(c[0]?.url).toBe(`/api/integrations/social/slack/authorize?configId=${SLACK_CONFIG_ID}`);
    expect(c[0]?.init?.method).toBe('GET');
    expect((c[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
  });

  test('402/403/409/401 manusiawi tanpa kode/status internal', () => {
    const spec = OAUTH2_CONNECT_SPECS.slack;
    expect(mapOAuth2AuthorizeError('slack', new ApiError('PAYMENT_REQUIRED', 402))).toBe(spec.authorize402Copy);
    expect(mapOAuth2AuthorizeError('slack', new ApiError('FORBIDDEN', 403))).toBe(spec.authorize403Copy);
    expect(mapOAuth2AuthorizeError('slack', new ApiError('CONFLICT', 409, 'Konfigurasi redirect URI tidak diizinkan.')))
      .toBe(spec.authorize409Copy);
    expect(mapOAuth2AuthorizeError('slack', new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    expect(spec.configMissingCopy).toContain('konfigurasi channel Slack');
    for (const msg of [
      spec.authorize402Copy, spec.authorize403Copy, spec.authorize409Copy, spec.configMissingCopy,
    ]) {
      expect(msg).not.toContain('CONFLICT');
      expect(msg).not.toContain('https://');
      expect(msg).not.toContain('clientId');
    }
  });

  test('kartu Slack: copy kanal teks jujur, redirectUri BE, tanpa form clientId/secret', () => {
    const markup = renderCard();
    expect(markup).toContain('>Slack<');
    expect(markup).toContain('Penghubungan memakai konfigurasi channel Slack milik organisasi.');
    expect(markup).toContain(OAUTH2_CONNECT_SPECS.slack.capabilityNote!);
    expect(markup).toContain('pesan teks ke kanal yang dipilih pada postingan');
    expect(markup).toContain('media belum tersedia');
    expect(markup).toContain(`Alamat pengalihan pada konfigurasi: ${SLACK_REDIRECT_URI}`);
    expect(markup).toContain('>Hubungkan<');
    expect(markup).not.toContain(SLACK_CONFIG_ID);
    expect(markup).not.toContain('SECRET_SLACK');
    expect(markup).not.toContain('clientId');
    expect(markup).not.toContain('clientSecret');

    const noConfig = renderToStaticMarkup(
      <MemoryRouter>
        <OAuth2ConnectCard
          providerId="slack"
          configStatus="ready"
          configError={null}
          onConfigRetry={() => {}}
          metadata={metadata.filter((c) => c.identifier !== 'slack')}
          channels={[]}
          onFocusConfigForm={() => {}}
        />
      </MemoryRouter>,
    );
    expect(noConfig).not.toContain('Alamat pengalihan pada konfigurasi:');
    expect(OAUTH2_CONNECT_SPECS.slack.configMissingCopy).toContain('Buat konfigurasi channel Slack');

    const connected = renderCard({
      connectedChannel: {
        id: 'int_slack', label: 'Slack Workspace', statusText: 'Aktif',
        tokenText: 'Token tersimpan', providerIdentifier: 'slack',
      },
    });
    expect(connected).toContain('Slack Workspace');
    expect(connected).toContain('Token tersimpan');
    expect(connected).not.toContain('>Hubungkan<');
  });
});

describe('callback body {code,state} persis & code/state tidak dirender', () => {
  test('POST /integrations/social/slack/callback strict dengan CSRF', async () => {
    const c = stubFetch({ success: true, data: { integration: { id: 'int_secret', name: 'Slack' } } }, 201);
    const result = await oauth2ConnectApi.callback('slack', CODE, STATE);
    expect(result).toEqual({ connected: true });
    expect(JSON.stringify(result)).not.toContain('int_secret');
    expect(c[0]?.url).toBe('/api/integrations/social/slack/callback');
    expect(c[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(c[0]?.init?.body))).toEqual({ code: CODE, state: STATE });
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
  });

  test('4 state callback & 400/402/403/409/401 manusiawi tanpa code/state mentah', () => {
    const spec = OAUTH2_CONNECT_SPECS.slack;
    expect(renderCallback('loading')).toContain('Menyelesaikan penghubungan…');
    const ready = renderCallback('ready');
    expect(ready).toContain('Slack terhubung.');
    expect(ready).toContain('href="/settings/channels"');
    const failed = renderCallback('error', spec.callback400Copy);
    expect(failed).toContain(spec.callback400Copy);
    expect(failed).toContain('href="/settings/channels"');
    expect(renderCallback('empty')).toContain('Tautan penghubungan Slack tidak memiliki kode atau state');
    for (const markup of [renderCallback('loading'), ready, failed, renderCallback('empty')]) {
      expect(markup).not.toContain(CODE);
      expect(markup).not.toContain(STATE);
      expect(markup).not.toContain('token');
    }
    expect(mapOAuth2CallbackError('slack', new ApiError('VALIDATION_ERROR', 400))).toBe(spec.callback400Copy);
    expect(mapOAuth2CallbackError('slack', new ApiError('PAYMENT_REQUIRED', 402))).toBe(spec.authorize402Copy);
    expect(mapOAuth2CallbackError('slack', new ApiError('FORBIDDEN', 403))).toBe(spec.callback403Copy);
    expect(mapOAuth2CallbackError('slack', new ApiError('CONFLICT', 409))).toBe(spec.authorize409Copy);
    expect(mapOAuth2CallbackError('slack', new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    for (const msg of [spec.callback400Copy, spec.callback403Copy]) {
      expect(msg).not.toContain('VALIDATION_ERROR');
      expect(msg).not.toContain('FORBIDDEN');
    }
  });
});

describe('route persis & regresi Tumblr/Kick/Reddit/Dev.to utuh', () => {
  test('keempat provider lama + slack terdaftar persis tanpa wildcard :provider', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('integrations/social/tumblr') as { type: { name?: string } }).type.name)
      .toBe('TumblrCallbackPage');
    for (const id of ['kick', 'reddit', 'slack'] as OAuth2ProviderId[]) {
      const element = byPath.get(`integrations/social/${id}`) as { props: { providerId: string } };
      expect(element.props.providerId).toBe(id);
      expect(OAUTH2_CONNECT_SPECS[id].callbackPath).toBe(`/integrations/social/${id}`);
    }
    expect(children.map((c) => c.path)).not.toContain('integrations/social/:provider');
    expect(children.map((c) => c.path)).not.toContain('integrations/social/devto');
    expect((await import('./tumblr-oauth')).TUMBLR_AUTHORIZE_402_COPY)
      .toBe(OAUTH2_CONNECT_SPECS.tumblr.authorize402Copy);
    const channels = await Bun.file(new URL('../pages/ChannelsPage.tsx', import.meta.url)).text();
    expect(channels).toContain('providerId="slack"');
    expect(channels).toContain('<DevToChannelCard');
  });
});
