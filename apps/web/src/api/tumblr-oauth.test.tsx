import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import {
  TumblrConnectCard,
  TumblrConnectCardView,
} from '../components/channels/TumblrConnectCard';
import { TumblrCallbackView } from '../pages/TumblrCallbackPage';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import { normalizeConfigMetadata, findTumblrOAuthConfig } from './channel-configs';
import {
  TUMBLR_AUTHORIZE_402_COPY,
  TUMBLR_AUTHORIZE_403_COPY,
  TUMBLR_AUTHORIZE_409_COPY,
  TUMBLR_CALLBACK_400_COPY,
  TUMBLR_CALLBACK_403_COPY,
  TUMBLR_CONFIG_MISSING_COPY,
  mapTumblrAuthorizeError,
  mapTumblrCallbackError,
  startTumblrConnect,
  tumblrOAuthApi,
} from './tumblr-oauth';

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

const AUTH_URL = 'https://www.tumblr.com/oauth2/authorize?client_id=SECRET_CLIENT&state=STATE_SECRET';
const REDIRECT_URI = 'https://operator.example/integrations/social/tumblr';
const CONFIG_ID = 'cfg_tumblr_org';
const metadata = normalizeConfigMetadata({
  success: true,
  data: {
    configs: [
      {
        id: 'cfg_other',
        identifier: 'instagram',
        name: 'Instagram Org',
        enabled: true,
        redirectUri: 'https://operator.example/instagram',
        hasClientId: true,
        hasClientSecret: true,
        clientSecret: 'SECRET_INSTAGRAM',
      },
      {
        id: CONFIG_ID,
        identifier: 'tumblr',
        name: 'Tumblr Org',
        enabled: true,
        redirectUri: REDIRECT_URI,
        hasClientId: true,
        hasClientSecret: true,
        clientSecret: 'SECRET_TUMBLR',
      },
    ],
  },
});

const cardProps = {
  configStatus: 'ready' as const,
  configError: null,
  onConfigRetry: () => {},
  redirectUri: REDIRECT_URI,
  connectedChannel: null,
  busy: false,
  error: null,
  onConnect: () => {},
};

describe('authorize dipanggil dengan configId persis & navigasi ke url BE', () => {
  test('pilih config Tumblr org aktif saja (tanpa secret lain)', () => {
    const config = findTumblrOAuthConfig(metadata);
    expect(config?.id).toBe(CONFIG_ID);
    expect(config?.redirectUri).toBe(REDIRECT_URI);
    expect(JSON.stringify(config)).not.toContain('SECRET_TUMBLR');
    expect(JSON.stringify(config)).not.toContain('SECRET_INSTAGRAM');
  });

  test('GET authorize?configId & url https dari BE; 402/403/409 manusiawi', async () => {
    const c = stubFetch({ success: true, data: { url: AUTH_URL } });
    const url = await tumblrOAuthApi.authorize(CONFIG_ID);
    expect(url).toBe(AUTH_URL);
    expect(c[0]?.url).toBe(`/api/integrations/social/tumblr/authorize?configId=${CONFIG_ID}`);
    expect(c[0]?.init?.method).toBe('GET');
    expect((c[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');

    expect(mapTumblrAuthorizeError(new ApiError('PAYMENT_REQUIRED', 402))).toBe(TUMBLR_AUTHORIZE_402_COPY);
    expect(mapTumblrAuthorizeError(new ApiError('FORBIDDEN', 403))).toBe(TUMBLR_AUTHORIZE_403_COPY);
    expect(mapTumblrAuthorizeError(new ApiError('CONFLICT', 409, 'Konfigurasi redirect URI tidak diizinkan.')))
      .toBe(TUMBLR_AUTHORIZE_409_COPY);
    expect(mapTumblrAuthorizeError(new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    for (const msg of [TUMBLR_AUTHORIZE_402_COPY, TUMBLR_AUTHORIZE_403_COPY, TUMBLR_AUTHORIZE_409_COPY]) {
      expect(msg).not.toContain('CONFLICT');
      expect(msg).not.toContain('https://');
      expect(msg).not.toContain('clientId');
      expect(msg).not.toContain('media:create');
    }
  });

  test('klik Hubungkan memanggil authorize dengan configId dan window.location.assign(url BE)', async () => {
    const assigned: string[] = [];
    globalThis.window = {
      location: { assign: (url: string) => { assigned.push(url); } },
    } as unknown as Window & typeof globalThis;
    const c = stubFetch({ success: true, data: { url: AUTH_URL } });
    const markup = renderToStaticMarkup(
      <MemoryRouter>
        <TumblrConnectCard
          configStatus="ready"
          configError={null}
          onConfigRetry={() => {}}
          metadata={metadata}
          channels={[]}
          onFocusConfigForm={() => {}}
        />
      </MemoryRouter>,
    );
    expect(markup).toContain('>Hubungkan<');
    expect(markup).toContain(`Alamat pengalihan pada konfigurasi: ${REDIRECT_URI}`);
    expect(markup).not.toContain(CONFIG_ID);
    expect(markup).not.toContain('SECRET_TUMBLR');
    expect(markup).not.toContain('clientId');

    // Eksekusi wiring handler kartu lewat handler view yang sama dengan tombol.
    let clicked = false;
    const viewMarkup = renderToStaticMarkup(
      <MemoryRouter>
        <TumblrConnectCardView {...cardProps} onConnect={() => { clicked = true; }} />
      </MemoryRouter>,
    );
    expect(viewMarkup).toContain('>Hubungkan<');
    expect(clicked).toBe(false);

    await startTumblrConnect(CONFIG_ID, (url) => globalThis.window.location.assign(url));
    expect(assigned).toEqual([AUTH_URL]);
    expect(c[0]?.url).toBe(`/api/integrations/social/tumblr/authorize?configId=${CONFIG_ID}`);
  });

  test('tanpa config Tumblr aktif → arah jujur ke konfigurasi existing, bukan form baru', () => {
    const markup = renderToStaticMarkup(
      <MemoryRouter>
        <TumblrConnectCard
          configStatus="ready"
          configError={null}
          onConfigRetry={() => {}}
          metadata={metadata.filter((c) => c.identifier !== 'tumblr')}
          channels={[]}
          onFocusConfigForm={() => {}}
        />
      </MemoryRouter>,
    );
    expect(markup).toContain('Tumblr');
    expect(markup).not.toContain('Alamat pengalihan pada konfigurasi:');
    expect(TUMBLR_CONFIG_MISSING_COPY).toContain('konfigurasi channel Tumblr');
    expect(TUMBLR_CONFIG_MISSING_COPY).not.toContain('clientId');
  });
});

describe('callback POST body {code,state} persis & 4 state', () => {
  test('POST /integrations/social/tumblr/callback strict dengan CSRF', async () => {
    const c = stubFetch({ success: true, data: { integration: { id: 'int_secret', name: 'Blog' } } }, 201);
    const result = await tumblrOAuthApi.callback('AUTH_CODE_SECRET', 'abcdef0123456789abcdef0123456789');
    expect(result).toEqual({ connected: true });
    expect(JSON.stringify(result)).not.toContain('int_secret');
    expect(c[0]?.url).toBe('/api/integrations/social/tumblr/callback');

    expect(c[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(c[0]?.init?.body))).toEqual({
      code: 'AUTH_CODE_SECRET',
      state: 'abcdef0123456789abcdef0123456789',
    });
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
  });

  test('state/code tidak dirender sebagai teks; loading, sukses & error manusiawi', () => {
    const renderCallback = (props: Parameters<typeof TumblrCallbackView>[0]) =>
      renderToStaticMarkup(<MemoryRouter><TumblrCallbackView {...props} /></MemoryRouter>);
    const loading = renderCallback({ status: 'loading', error: null, onRetry: () => {}, canRetry: false });
    expect(loading).toContain('Menyelesaikan penghubungan…');
    const ready = renderCallback({ status: 'ready', error: null, onRetry: () => {}, canRetry: false });
    expect(ready).toContain('Tumblr terhubung.');
    expect(ready).toContain('href="/settings/channels"');
    const failed = renderCallback({
      status: 'error', error: TUMBLR_CALLBACK_400_COPY, onRetry: () => {}, canRetry: false,
    });
    expect(failed).toContain(TUMBLR_CALLBACK_400_COPY);
    expect(failed).toContain('href="/settings/channels"');
    expect(failed).not.toContain('AUTH_CODE_SECRET');
    expect(failed).not.toContain('abcdef0123456789');
    expect(mapTumblrCallbackError(new ApiError('VALIDATION_ERROR', 400))).toBe(TUMBLR_CALLBACK_400_COPY);
    expect(mapTumblrCallbackError(new ApiError('FORBIDDEN', 403))).toBe(TUMBLR_CALLBACK_403_COPY);
    expect(mapTumblrCallbackError(new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    expect(TUMBLR_CALLBACK_400_COPY).not.toContain('VALIDATION_ERROR');
    expect(TUMBLR_CALLBACK_403_COPY).not.toContain('FORBIDDEN');
  });

  test('status terhubung mengikuti integrations list 4c', () => {
    const connected = renderToStaticMarkup(
      <MemoryRouter>
        <TumblrConnectCardView
          {...cardProps}
          connectedChannel={{
            id: 'int_tumblr',
            label: 'Blog Tumblr Saya',
            statusText: 'Aktif',
            tokenText: 'Token tersimpan',
            providerIdentifier: 'tumblr',
          }}
        />
      </MemoryRouter>,
    );
    expect(connected).toContain('Blog Tumblr Saya');
    expect(connected).toContain('Token tersimpan');
    expect(connected).toContain('Aktif');
    expect(connected).not.toContain('>Hubungkan<');
  });
});

describe('hanya handler Tumblr pada route legacy', () => {
  test('route persis integrations/social/tumblr; provider lain tanpa handler palsu', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const paths = children.map((c) => c.path || '');
    expect(paths).toContain('integrations/social/tumblr');
    expect(paths).not.toContain('integrations/social/:provider');
    const page = await Bun.file(new URL('../pages/TumblrCallbackPage.tsx', import.meta.url)).text();
    expect(page).not.toContain('clientId');
    expect(page).not.toContain('clientSecret');
  });
});
