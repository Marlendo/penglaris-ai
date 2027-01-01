import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import {
  MastodonConnectCard,
  MastodonConnectCardView,
  type MastodonConnectCardViewProps,
} from '../components/channels/MastodonConnectCard';
import { MastodonCallbackView } from '../pages/MastodonCallbackPage';
import { ApiError, CSRF_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  G2_CAPABILITY_COPY,
  G2_INSTANCE_HELP_COPY,
  G2_INSTANCE_INVALID_COPY,
  G2_INSTANCE_REQUIRED_COPY,
  G2_MASTODON_IDENTIFIERS,
  G2_MASTODON_LABELS,
  buildG2InstanceInput,
  isG2MastodonIdentifier,
  mapG2MastodonAuthorizeError,
  mapG2MastodonCallbackError,
  mastodonConnectApi,
  startMastodonConnect,
} from './mastodon-connect';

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

const AUTH_URL = 'https://mastodon.social/oauth/authorize?client_id=SECRET_CLIENT&state=STATE_SECRET';
const CODE = 'G2_AUTH_CODE_SECRET';
const STATE = 'abcdef0123456789abcdef0123456789';

const cardProps: MastodonConnectCardViewProps = {
  identifier: 'mastodon',
  instance: 'mastodon.social',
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

const renderCard = (extra: Partial<MastodonConnectCardViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><MastodonConnectCardView {...cardProps} {...extra} /></MemoryRouter>);
const renderCallback = (
  identifier: (typeof G2_MASTODON_IDENTIFIERS)[number],
  status: 'loading' | 'ready' | 'error' | 'empty',
  error: string | null = null,
) => renderToStaticMarkup(
  <MemoryRouter>
    <MastodonCallbackView
      identifier={identifier} status={status} error={error} onRetry={() => {}} canRetry={false}
    />
  </MemoryRouter>,
);

describe('empat identifier & label dari sumber BE/legacy', () => {
  test('identifier persis g2-mastodon.ts & label dari legacy metadata', async () => {
    expect([...G2_MASTODON_IDENTIFIERS]).toEqual(['mastodon', 'akkoma', 'friendica', 'gotosocial']);
    expect(G2_MASTODON_LABELS).toEqual({
      mastodon: 'Mastodon', akkoma: 'Akkoma', friendica: 'Friendica', gotosocial: 'Gotosocial',
    });
    expect(isG2MastodonIdentifier('mastodon')).toBe(true);
    expect(isG2MastodonIdentifier('tumblr')).toBe(false);
    const be = await Bun.file(new URL(
      '../../../../apps/api/src/lib/g2-mastodon.ts', import.meta.url,
    )).text();
    expect(be).toContain("['mastodon', 'akkoma', 'friendica', 'gotosocial'] as const");
  });

  test('instance dikirim apa adanya setelah trim tanpa kanonikalisasi/punycode', () => {
    expect(buildG2InstanceInput('  mastodon.social  ')).toBe('mastodon.social');
    expect(buildG2InstanceInput('https://mastodon.social/')).toBe('https://mastodon.social/');
    expect(buildG2InstanceInput('münchen.social')).toBe('münchen.social');
    expect(buildG2InstanceInput('   ')).toBeNull();
    expect(buildG2InstanceInput('a'.repeat(271))).toBeNull();
  });
});

describe('authorize body {instance} persis & navigasi url BE', () => {
  test('POST /integrations/social/<identifier>/authorize dengan instance terpilih & assign(url BE)', async () => {
    const assigned: string[] = [];
    globalThis.window = {
      location: { assign: (url: string) => { assigned.push(url); } },
    } as unknown as Window & typeof globalThis;
    const c = stubFetch({ success: true, data: { url: AUTH_URL } });

    await startMastodonConnect('akkoma', 'social.example.org', (url) => globalThis.window.location.assign(url));
    expect(assigned).toEqual([AUTH_URL]);
    expect(c[0]?.url).toBe('/api/integrations/social/akkoma/authorize');
    expect(c[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(c[0]?.init?.body))).toEqual({ instance: 'social.example.org' });
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
  });

  test('instance kosong ditolak di klien tanpa request', async () => {
    const c = stubFetch({ success: true, data: { url: AUTH_URL } });
    const markup = renderToStaticMarkup(
      <MemoryRouter>
        <MastodonConnectCard
          integrationsStatus="ready"
          integrationsError={null}
          onIntegrationsRetry={() => {}}
          channels={[]}
        />
      </MemoryRouter>,
    );
    expect(markup).toContain(G2_INSTANCE_HELP_COPY);
    expect(markup).toContain(G2_CAPABILITY_COPY);
    expect(markup).toContain('>Hubungkan<');
    expect(markup).not.toContain('clientId');
    expect(markup).not.toContain('clientSecret');
    expect(markup).not.toContain('configId');
    expect(c).toHaveLength(0);
    expect(buildG2InstanceInput('')).toBeNull();
    expect(G2_INSTANCE_REQUIRED_COPY).toContain('Masukkan alamat instance');
  });

  test('400/402/403/5xx manusiawi tanpa hostname mentah pada pesan', () => {
    expect(mapG2MastodonAuthorizeError(new ApiError('VALIDATION_ERROR', 400, 'Alamat instance tidak valid.')))
      .toBe(G2_INSTANCE_INVALID_COPY);
    expect(mapG2MastodonAuthorizeError(new ApiError('PAYMENT_REQUIRED', 402)))
      .toContain('Langganan aktif');
    expect(mapG2MastodonAuthorizeError(new ApiError('FORBIDDEN', 403)))
      .toContain('izin');
    expect(mapG2MastodonAuthorizeError(new ApiError('NOT_AUTHENTICATED', 401)))
      .toContain('Sesi Anda berakhir');
    expect(mapG2MastodonAuthorizeError(new ApiError('INTERNAL_ERROR', 502)))
      .toContain('sementara tidak tersedia');
    expect(G2_INSTANCE_INVALID_COPY).not.toContain('VALIDATION_ERROR');
    expect(G2_INSTANCE_INVALID_COPY).not.toContain('https://');
    expect(mapG2MastodonAuthorizeError(new ApiError('FORBIDDEN', 403))).not.toContain('channels:create');
  });
});

describe('callback keempat identifier: body persis & code/state tak dirender', () => {
  test('POST /integrations/social/<identifier>/callback untuk keempat identifier', async () => {
    for (const identifier of G2_MASTODON_IDENTIFIERS) {
      const c = stubFetch({ success: true, data: { integration: { id: 'int_secret', internalId: '1099@secret.social' } } }, 201);
      const result = await mastodonConnectApi.callback(identifier, CODE, STATE);
      expect(result).toEqual({ connected: true });
      expect(JSON.stringify(result)).not.toContain('int_secret');
      expect(c[0]?.url).toBe(`/api/integrations/social/${identifier}/callback`);
      expect(c[0]?.init?.method).toBe('POST');
      expect(JSON.parse(String(c[0]?.init?.body))).toEqual({ code: CODE, state: STATE });
      expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });

  test('4 state & 400/402/403/401/5xx manusiawi tanpa code/state/token tampil', () => {
    for (const identifier of G2_MASTODON_IDENTIFIERS) {
      const label = G2_MASTODON_LABELS[identifier];
      const loading = renderCallback(identifier, 'loading');
      expect(loading).toContain('Menyelesaikan penghubungan…');
      const ready = renderCallback(identifier, 'ready');
      expect(ready).toContain(`${label} terhubung.`);
      expect(ready).toContain('href="/settings/channels"');
      const failed = renderCallback(identifier, 'error', mapG2MastodonCallbackError(new ApiError('VALIDATION_ERROR', 400), identifier));
      expect(failed).toContain('kedaluwarsa atau tidak valid');
      expect(failed).toContain('href="/settings/channels"');
      const empty = renderCallback(identifier, 'empty');
      expect(empty).toContain('tidak memiliki kode atau state');
      for (const markup of [loading, ready, failed, empty]) {
        expect(markup).not.toContain(CODE);
        expect(markup).not.toContain(STATE);
        expect(markup).not.toContain('token');
      }
      expect(mapG2MastodonCallbackError(new ApiError('PAYMENT_REQUIRED', 402), identifier))
        .toContain('Langganan aktif');
      expect(mapG2MastodonCallbackError(new ApiError('FORBIDDEN', 403), identifier))
        .toContain('tidak cocok dengan sesi');
      expect(mapG2MastodonCallbackError(new ApiError('NOT_AUTHENTICATED', 401), identifier))
        .toContain('Sesi Anda berakhir');
      expect(mapG2MastodonCallbackError(new ApiError('INTERNAL_ERROR', 502), identifier))
        .toContain('sementara tidak tersedia');
    }
  });
});

describe('status integrations 4c tanpa internalId & regresi provider lama', () => {
  test('kartu menampilkan status metadata 4c keempat identifier tanpa <accountId>@<hostname>', () => {
    const INTERNAL_ID = '1099@secret.instance';
    const markup = renderCard({
      connectedChannels: [
        {
          id: 'int_1', label: 'Mastodon Saya', statusText: 'Aktif',
          tokenText: 'Token tersimpan', providerIdentifier: 'mastodon',
        },
        {
          id: 'int_2', label: 'Akkoma Komunitas', statusText: 'Nonaktif',
          tokenText: 'Token belum tersimpan', providerIdentifier: 'akkoma',
        },
      ],
    });
    expect(markup).toContain('Mastodon Saya');
    expect(markup).toContain('Akkoma Komunitas');
    expect(markup).toContain('Token tersimpan');
    expect(markup).toContain('Nonaktif');
    expect(markup).not.toContain(INTERNAL_ID);
    expect(markup).not.toContain('1099');
    expect(markup).not.toContain('secret.instance');
    expect(markup).toContain(G2_CAPABILITY_COPY);
  });

  test('4 route exact & regresi tumblr/kick/reddit/slack/devto', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    for (const identifier of G2_MASTODON_IDENTIFIERS) {
      const element = byPath.get(`integrations/social/${identifier}`) as {
        type: { name?: string }; props: { identifier: string };
      };
      expect(element.type.name).toBe('MastodonCallbackPage');
      expect(element.props.identifier).toBe(identifier);
    }
    expect(children.map((c) => c.path)).not.toContain('integrations/social/:identifier');
    expect((byPath.get('integrations/social/tumblr') as { type: { name?: string } }).type.name)
      .toBe('TumblrCallbackPage');
    for (const id of ['kick', 'reddit', 'slack']) {
      expect((byPath.get(`integrations/social/${id}`) as { props: { providerId: string } })
        .props.providerId).toBe(id);
    }
    expect((await import('./oauth2-connect')).OAUTH2_PROVIDER_IDS)
      .toEqual(['tumblr', 'kick', 'reddit', 'slack']);
    const channels = await Bun.file(new URL('../pages/ChannelsPage.tsx', import.meta.url)).text();
    expect(channels).toContain('<MastodonConnectCard');
    expect(channels).toContain('<DevToChannelCard');
  });
});
