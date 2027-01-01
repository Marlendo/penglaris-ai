import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import {
  G2InstanceConnectCardView,
  type G2InstanceConnectCardViewProps,
} from '../components/channels/G2InstanceConnectCard';
import { G2CallbackView } from '../pages/G2CallbackPage';
import { ApiError, CSRF_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  G2_INSTANCE_HELP_COPY,
  G2_INSTANCE_INVALID_COPY,
  G2_MISSKEY_CAPABILITY_COPY,
  G2_MISSKEY_IDENTIFIERS,
  G2_MISSKEY_LABELS,
  buildG2InstanceInput,
  isG2MisskeyIdentifier,
  mapG2MisskeyAuthorizeError,
  mapG2MisskeyCallbackError,
  misskeyConnectApi,
  startMisskeyConnect,
} from './misskey-connect';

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

const AUTH_URL = 'https://misskey.example/miauth/abcdef0123456789abcdef0123456789?name=Penglaris%20AI';
const SESSION = 'abcdef0123456789abcdef0123456789';

const cardProps: G2InstanceConnectCardViewProps = {
  family: 'misskey',
  identifier: 'misskey',
  instance: 'misskey.example',
  onIdentifierChange: () => {},
  onInstanceChange: () => {},
  connectedChannels: [],
  integrationsStatus: 'ready',
  integrationsError: null,
  onIntegrationsRetry: () => {},
  busy: false,
  error: null,
  onConnect: () => {},
};

const renderCard = (extra: Partial<G2InstanceConnectCardViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><G2InstanceConnectCardView {...cardProps} {...extra} /></MemoryRouter>);
const renderCallback = (
  identifier: (typeof G2_MISSKEY_IDENTIFIERS)[number],
  status: 'loading' | 'ready' | 'error' | 'empty',
  error: string | null = null,
) => renderToStaticMarkup(
  <MemoryRouter>
    <G2CallbackView
      family="misskey" identifier={identifier} status={status} error={error}
      onRetry={() => {}} canRetry={false}
    />
  </MemoryRouter>,
);

describe('dua identifier & label dari sumber BE/legacy', () => {
  test('identifier persis g2-misskey.ts & query callback ?session=', async () => {
    expect([...G2_MISSKEY_IDENTIFIERS]).toEqual(['misskey', 'sharkey']);
    expect(G2_MISSKEY_LABELS).toEqual({ misskey: 'Misskey', sharkey: 'Sharkey' });
    expect(isG2MisskeyIdentifier('sharkey')).toBe(true);
    expect(isG2MisskeyIdentifier('mastodon')).toBe(false);
    const lib = await Bun.file(new URL('../../../../apps/api/src/lib/g2-misskey.ts', import.meta.url)).text();
    expect(lib).toContain("['misskey', 'sharkey'] as const");
    const service = await Bun.file(
      new URL('../../../../apps/api/src/services/g2-misskey-connect-service.ts', import.meta.url),
    ).text();
    expect(service).toContain('?session=<uuid>');
    expect(service).toContain('code !== state');
    const config = await Bun.file(new URL('../api/g2-instance-connect.ts', import.meta.url)).text();
    expect(config).toContain("callbackQuery: 'session'");
    const page = await Bun.file(new URL('../pages/G2CallbackPage.tsx', import.meta.url)).text();
    expect(page).toContain("searchParams.get('session')");
    expect(page).toContain('setSearchParams({}, { replace: true })');
  });
});

describe('authorize body {instance} per identifier & navigasi url BE', () => {
  test('POST /integrations/social/<identifier>/authorize & assign(url https BE)', async () => {
    const assigned: string[] = [];
    globalThis.window = {
      location: { assign: (url: string) => { assigned.push(url); } },
    } as unknown as Window & typeof globalThis;
    for (const identifier of G2_MISSKEY_IDENTIFIERS) {
      const c = stubFetch({ success: true, data: { url: AUTH_URL } });
      await startMisskeyConnect(identifier, buildG2InstanceInput('  misskey.example  ')!, (url) => globalThis.window.location.assign(url));
      expect(assigned.at(-1)).toBe(AUTH_URL);
      expect(c[0]?.url).toBe(`/api/integrations/social/${identifier}/authorize`);
      expect(c[0]?.init?.method).toBe('POST');
      expect(JSON.parse(String(c[0]?.init?.body))).toEqual({ instance: 'misskey.example' });
      expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
    expect(buildG2InstanceInput('https://misskey.example/')).toBe('https://misskey.example/');
    expect(buildG2InstanceInput('   ')).toBeNull();
    expect(buildG2InstanceInput('a'.repeat(271))).toBeNull();
  });

  test('instance kosong ditolak di klien tanpa request; tanpa form clientId/secret/configId', async () => {
    const c = stubFetch({ success: true, data: { url: AUTH_URL } });
    const markup = renderCard();
    expect(markup).toContain(G2_INSTANCE_HELP_COPY);
    expect(markup).toContain(G2_MISSKEY_CAPABILITY_COPY);
    expect(markup).toContain('>Hubungkan<');
    expect(markup).toContain('id="misskey-identifier"');
    expect(markup).toContain('id="misskey-instance"');
    expect(markup).toContain('>Misskey</option>');
    expect(markup).toContain('<option value="sharkey">Sharkey</option>');
    expect(markup).not.toContain('clientId');
    expect(markup).not.toContain('clientSecret');
    expect(markup).not.toContain('configId');
    expect(c).toHaveLength(0);
    expect(buildG2InstanceInput('')).toBeNull();
  });

  test('400/402/403/401/5xx manusiawi tanpa hostname mentah pada pesan', () => {
    expect(mapG2MisskeyAuthorizeError(new ApiError('VALIDATION_ERROR', 400, 'Alamat instance tidak valid.')))
      .toBe(G2_INSTANCE_INVALID_COPY);
    expect(mapG2MisskeyAuthorizeError(new ApiError('PAYMENT_REQUIRED', 402))).toContain('Langganan aktif');
    expect(mapG2MisskeyAuthorizeError(new ApiError('FORBIDDEN', 403))).toContain('izin');
    expect(mapG2MisskeyAuthorizeError(new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    expect(mapG2MisskeyAuthorizeError(new ApiError('INTERNAL_ERROR', 502))).toContain('sementara tidak tersedia');
    expect(G2_INSTANCE_INVALID_COPY).not.toContain('VALIDATION_ERROR');
    expect(G2_INSTANCE_INVALID_COPY).not.toContain('https://');
    expect(mapG2MisskeyAuthorizeError(new ApiError('FORBIDDEN', 403))).not.toContain('channels:create');
  });
});

describe('callback ?session= → {code,state} identik & session tak dirender', () => {
  test('POST /integrations/social/<identifier>/callback body {code: session, state: session}', async () => {
    for (const identifier of G2_MISSKEY_IDENTIFIERS) {
      const c = stubFetch({ success: true, data: { integration: { id: 'int_secret', internalId: 'usr@secret.example' } } }, 201);
      const session = SESSION;
      const result = await misskeyConnectApi.callback(identifier, session, session);
      expect(result).toEqual({ connected: true });
      expect(JSON.stringify(result)).not.toContain('int_secret');
      expect(c[0]?.url).toBe(`/api/integrations/social/${identifier}/callback`);
      expect(c[0]?.init?.method).toBe('POST');
      expect(JSON.parse(String(c[0]?.init?.body))).toEqual({ code: session, state: session });
      expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });

  test('4 state & error manusiawi tanpa session/code/state/token tampil', () => {
    for (const identifier of G2_MISSKEY_IDENTIFIERS) {
      const label = G2_MISSKEY_LABELS[identifier];
      const loading = renderCallback(identifier, 'loading');
      expect(loading).toContain('Menyelesaikan penghubungan…');
      const ready = renderCallback(identifier, 'ready');
      expect(ready).toContain(`${label} terhubung.`);
      expect(ready).toContain('href="/settings/channels"');
      const failed = renderCallback(identifier, 'error', mapG2MisskeyCallbackError(new ApiError('VALIDATION_ERROR', 400), identifier));
      expect(failed).toContain('kedaluwarsa atau tidak valid');
      expect(failed).toContain('href="/settings/channels"');
      const empty = renderCallback(identifier, 'empty');
      expect(empty).toContain('tidak memiliki sesi');
      for (const markup of [loading, ready, failed, empty]) {
        expect(markup).not.toContain(SESSION);
        expect(markup).not.toContain('token');
      }
      expect(mapG2MisskeyCallbackError(new ApiError('PAYMENT_REQUIRED', 402), identifier))
        .toContain('Langganan aktif');
      expect(mapG2MisskeyCallbackError(new ApiError('FORBIDDEN', 403), identifier))
        .toContain('tidak cocok dengan sesi');
      expect(mapG2MisskeyCallbackError(new ApiError('NOT_AUTHENTICATED', 401), identifier))
        .toContain('Sesi Anda berakhir');
      expect(mapG2MisskeyCallbackError(new ApiError('INTERNAL_ERROR', 502), identifier))
        .toContain('sementara tidak tersedia');
    }
  });
});

describe('status integrations 4c tanpa internalId & regresi provider lama', () => {
  test('kartu menampilkan status metadata 4c tanpa <user>@<hostname>', () => {
    const markup = renderCard({
      connectedChannels: [
        { id: 'int_1', label: 'Misskey Saya', statusText: 'Aktif', tokenText: 'Token tersimpan', providerIdentifier: 'misskey' },
        { id: 'int_2', label: 'Sharkey Komunitas', statusText: 'Nonaktif', tokenText: 'Token belum tersimpan', providerIdentifier: 'sharkey' },
      ],
    });
    expect(markup).toContain('Misskey Saya');
    expect(markup).toContain('Sharkey Komunitas');
    expect(markup).toContain('Token tersimpan');
    expect(markup).toContain('Nonaktif');
    expect(markup).not.toContain('usr@secret.example');
    expect(markup).not.toContain('secret.example');
    expect(markup).toContain(G2_MISSKEY_CAPABILITY_COPY);
  });

  test('route exact misskey/sharkey & regresi mastodon/oauth/devto', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    for (const identifier of G2_MISSKEY_IDENTIFIERS) {
      const element = byPath.get(`integrations/social/${identifier}`) as {
        type: { name?: string }; props: { family: string; identifier: string };
      };
      expect(element.type.name).toBe('G2CallbackPage');
      expect(element.props.family).toBe('misskey');
      expect(element.props.identifier).toBe(identifier);
    }
    for (const id of ['mastodon', 'akkoma', 'friendica', 'gotosocial']) {
      expect((byPath.get(`integrations/social/${id}`) as { props: { identifier: string } })
        .props.identifier).toBe(id);
    }
    expect((byPath.get('integrations/social/tumblr') as { type: { name?: string } }).type.name)
      .toBe('TumblrCallbackPage');
    for (const id of ['kick', 'reddit', 'slack']) {
      expect((byPath.get(`integrations/social/${id}`) as { props: { providerId: string } })
        .props.providerId).toBe(id);
    }
    expect(children.map((c) => c.path)).not.toContain('integrations/social/:identifier');
    expect((await import('./oauth2-connect')).OAUTH2_PROVIDER_IDS)
      .toEqual(['tumblr', 'kick', 'reddit', 'slack']);
    const channels = await Bun.file(new URL('../pages/ChannelsPage.tsx', import.meta.url)).text();
    expect(channels).toContain('family="misskey"');
    expect(channels).toContain('<MastodonConnectCard');
    expect(channels).toContain('<DevToChannelCard');
  });
});
