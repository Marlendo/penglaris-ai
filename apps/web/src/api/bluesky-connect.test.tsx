import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { isValidElement } from 'react';
import {
  BlueskyChannelCardView,
  type BlueskyChannelCardViewProps,
} from '../components/channels/BlueskyChannelCard';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  BLUESKY_APP_PASSWORD_HELP_COPY,
  BLUESKY_APP_PASSWORD_REQUIRED_COPY,
  BLUESKY_CAPABILITY_COPY,
  BLUESKY_CONNECTED_NOTE_COPY,
  BLUESKY_HANDLE_REQUIRED_COPY,
  BLUESKY_PROVIDER_IDENTIFIER,
  blueskyConnectApi,
  buildBlueskyCreateInput,
  mapBlueskyCreateError,
  takeBlueskyPassword,
  validateBlueskyCredentials,
} from './bluesky-connect';
import { normalizeIntegrations } from './integrations';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  setActiveOrgHeader(null);
});

function stubFetch(body: unknown, status = 201) {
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

const APP_PASSWORD = 'abcd-efgh-ijkl-mnop';
const REAL_TOKEN = 'v2:bluesky_ciphertext_secret';
const baseProps: BlueskyChannelCardViewProps = {
  status: 'ready',
  error: null,
  onRetry: () => {},
  connectedChannel: null,
  handleError: null,
  passwordError: null,
  formError: null,
  submitting: false,
  onSubmit: () => {},
};
const renderCard = (extra: Partial<BlueskyChannelCardViewProps> = {}) =>
  renderToStaticMarkup(<BlueskyChannelCardView {...baseProps} {...extra} />);

describe('kontrak BE Bluesky 4aw & jalur create 4c', () => {
  test('publisher mengharapkan JSON {identifier,password} di token v2:, customInstanceDetails null', async () => {
    expect(BLUESKY_PROVIDER_IDENTIFIER).toBe('bluesky');
    const publisher = await Bun.file(new URL(
      '../../../../apps/api/src/services/bluesky-publisher.ts', import.meta.url,
    )).text();
    expect(publisher).toContain("integration.providerIdentifier !== 'bluesky'");
    expect(publisher).toContain('row.customInstanceDetails');
    expect(publisher).toContain('await decryptSecret(row.token, this.encryptionKey)');
    expect(publisher).toContain("!keys.includes('identifier') || !keys.includes('password')");
    expect(publisher).toContain('BLUESKY_MAX_GRAPHEMES');
    expect(publisher).toContain('BLUESKY_CREATE_SESSION_URL');
    const lib = await Bun.file(new URL(
      '../../../../apps/api/src/lib/bluesky.ts', import.meta.url,
    )).text();
    expect(lib).toContain('BLUESKY_MAX_GRAPHEMES = 300');
    const routes = await Bun.file(new URL(
      '../../../../apps/api/src/routes/integrations.ts', import.meta.url,
    )).text();
    expect(routes).toContain('route.post(\'/integrations\'');
    expect(routes).toContain('internalId: z.string().min(1).max(128)');
    expect(routes).toContain('token: z.string().min(1).max(4096)');
    expect(routes).toContain('.strict()');
    const service = await Bun.file(new URL(
      '../../../../apps/api/src/services/integration-service.ts', import.meta.url,
    )).text();
    expect(service).toContain('const encryptedToken = await encryptSecret(input.token, this.encryptionKey)');
    expect(service).not.toMatch(/customInstanceDetails:\s*input/);
  });
});

describe('body create persis token JSON & password tidak bertahan', () => {
  test('POST /api/integrations dengan token JSON {identifier,password} handle trim', async () => {
    const body = buildBlueskyCreateInput('  nama.bsky.social  ', APP_PASSWORD);
    expect(Object.keys(body).sort()).toEqual(['internalId', 'name', 'providerIdentifier', 'token', 'type']);
    expect(body.name).toBe('nama.bsky.social');
    expect(body.providerIdentifier).toBe('bluesky');
    expect(body.type).toBe('social');
    expect(body.internalId).toMatch(/^[a-z0-9-]+-[a-f0-9]{8}$/);
    expect(JSON.parse(body.token)).toEqual({ identifier: 'nama.bsky.social', password: APP_PASSWORD });
    expect(Object.keys(JSON.parse(body.token)).sort()).toEqual(['identifier', 'password']);
    expect(body.token).not.toContain(REAL_TOKEN);

    const sent = stubFetch({ success: true, data: {} });
    await blueskyConnectApi.create('  nama.bsky.social  ', APP_PASSWORD);
    expect(sent[0]?.url).toBe('/api/integrations');
    expect(sent[0]?.init?.method).toBe('POST');
    const sentBody = JSON.parse(String(sent[0]?.init?.body));
    expect(sentBody.name).toBe(body.name);
    expect(sentBody.providerIdentifier).toBe(body.providerIdentifier);
    expect(sentBody.type).toBe(body.type);
    expect(sentBody.internalId).toMatch(/^[a-z0-9-]+-[a-f0-9]{8}$/);
    expect(sentBody.token).toBe(body.token);
    expect(Object.keys(sentBody).sort()).toEqual(['internalId', 'name', 'providerIdentifier', 'token', 'type']);
    expect((sent[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((sent[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
  });

  test('app password dibersihkan segera saat dibaca dari input, tanpa state/storage', async () => {
    const input = { value: APP_PASSWORD };
    expect(takeBlueskyPassword(input)).toBe(APP_PASSWORD);
    expect(input.value).toBe('');
    expect(takeBlueskyPassword(null)).toBe('');

    const source = await Bun.file(new URL(
      '../components/channels/BlueskyChannelCard.tsx', import.meta.url,
    )).text();
    expect(source).toContain('useRef<HTMLInputElement | null>(null)');
    expect(source).toContain('takeBlueskyPassword(passwordRef.current)');
    expect(source).toContain("type=\"password\"");
    expect(source).toContain('autoComplete="off"');
    expect(source).not.toContain('localStorage');
    expect(source).not.toContain('sessionStorage');
    expect(source).not.toContain('console.');
    expect(source).not.toContain('setPassword(');
    expect(source).not.toContain('value={password}');
    expect(source).not.toContain('defaultValue');

    const api = await Bun.file(new URL('./bluesky-connect.ts', import.meta.url)).text();
    expect(api).not.toContain('localStorage');
    expect(api).not.toContain('sessionStorage');
    expect(api).not.toContain('console.');
  });

  test('validasi lokal menolak kolom kosong/terlalu panjang tanpa request', async () => {
    const c = stubFetch({ success: true, data: {} });
    expect(validateBlueskyCredentials('  ', APP_PASSWORD)).toEqual({ name: BLUESKY_HANDLE_REQUIRED_COPY });
    expect(validateBlueskyCredentials('nama.bsky.social', '')).toEqual({ token: BLUESKY_APP_PASSWORD_REQUIRED_COPY });
    expect(validateBlueskyCredentials('a'.repeat(257), APP_PASSWORD).name).toContain('256');
    expect(validateBlueskyCredentials('nama.bsky.social', 'p'.repeat(1025)).token).toContain('1024');
    expect(c).toHaveLength(0);
  });

  test('error 400/401/402/403/409/5xx manusiawi tanpa handle/password/kode mentah', () => {
    expect(mapBlueskyCreateError(new ApiError('VALIDATION_ERROR', 400, 'Invalid handle secret')))
      .not.toContain('secret');
    expect(mapBlueskyCreateError(new ApiError('VALIDATION_ERROR', 400))).toContain('Periksa kembali');
    expect(mapBlueskyCreateError(new ApiError('NOT_AUTHENTICATED', 401))).toContain('Sesi Anda berakhir');
    expect(mapBlueskyCreateError(new ApiError('PAYMENT_REQUIRED', 402))).toContain('Langganan aktif');
    expect(mapBlueskyCreateError(new ApiError('FORBIDDEN', 403))).toContain('izin');
    expect(mapBlueskyCreateError(new ApiError('CONFLICT', 409))).toContain('sudah terhubung');
    expect(mapBlueskyCreateError(new ApiError('INTERNAL_ERROR', 502))).toContain('Coba lagi nanti');
    for (const status of [400, 401, 402, 403, 409, 502]) {
      expect(mapBlueskyCreateError(new ApiError('X', status, 'SECRET_INTERNAL'))).not.toContain('SECRET_INTERNAL');
    }
  });
});

describe('kartu Bluesky: status 4c, copy jujur, 4 state & regresi', () => {
  test('status murni dari integrasi 4c tanpa token/internalId, tanpa form edit palsu', () => {
    const channels = normalizeIntegrations({
      success: true,
      data: {
        integrations: [{
          id: 'int_secret_1',
          internalId: 'bluesky-nama-secret',
          name: 'Bluesky Saya',
          providerIdentifier: 'bluesky',
          type: 'social',
          disabled: false,
          hasToken: true,
          token: REAL_TOKEN,
        }],
      },
    });
    const connected = channels.find((c) => c.providerIdentifier === 'bluesky');
    expect(connected).toEqual({
      id: 'int_secret_1',
      label: 'Bluesky Saya',
      statusText: 'Aktif',
      tokenText: 'Token tersimpan',
      providerIdentifier: 'bluesky',
    });
    expect(JSON.stringify(channels)).not.toContain(REAL_TOKEN);
    expect(JSON.stringify(channels)).not.toContain('bluesky-nama-secret');

    const markup = renderCard({ connectedChannel: connected! });
    expect(markup).toContain('>Bluesky<');
    expect(markup).toContain('Bluesky Saya · Token tersimpan');
    expect(markup).toContain('Aktif');
    expect(markup).toContain(BLUESKY_CAPABILITY_COPY);
    expect(markup).toContain(BLUESKY_CONNECTED_NOTE_COPY);
    for (const forbidden of [
      REAL_TOKEN, 'int_secret_1', 'bluesky-nama-secret', APP_PASSWORD,
      'bluesky-app-password', 'Simpan channel Bluesky', 'Ubah', 'Edit',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
    expect([...markup.matchAll(/<button[^>]*>(.*?)<\/button>/g)]).toHaveLength(0);
  });

  test('belum terhubung → form handle + app password dengan copy batasan & error per field', () => {
    const markup = renderCard({ status: 'empty' });
    expect(markup).toContain(BLUESKY_CAPABILITY_COPY);
    expect(markup).toContain(BLUESKY_APP_PASSWORD_HELP_COPY);
    expect(markup).toContain('Handle Bluesky');
    expect(markup).toContain('App password');
    expect(markup).toContain('id="bluesky-handle"');
    expect(markup).toContain('id="bluesky-app-password"');
    expect(markup).toContain('type="password"');
    expect(markup).toContain('autoComplete="off"');
    expect(markup).toContain('placeholder="nama.bsky.social"');
    expect(markup).toContain('Simpan channel Bluesky');
    expect(markup).not.toContain('authorize');
    expect(markup).not.toContain('callback');
    expect(markup).not.toContain('Hubungkan');
    expect(markup).not.toContain(APP_PASSWORD);

    const invalid = renderCard({
      handleError: BLUESKY_HANDLE_REQUIRED_COPY,
      passwordError: BLUESKY_APP_PASSWORD_REQUIRED_COPY,
    });
    expect(invalid).toContain(BLUESKY_HANDLE_REQUIRED_COPY);
    expect(invalid).toContain(BLUESKY_APP_PASSWORD_REQUIRED_COPY);
    expect(invalid).toContain('id="bluesky-handle-error"');
    expect(invalid).toContain('id="bluesky-app-password-error"');
  });

  test('4 state loading/error/empty/sukses', () => {
    expect(renderCard({ status: 'loading' })).not.toContain('Simpan channel Bluesky');
    const failed = renderCard({ status: 'error', error: 'Daftar channel belum dapat dimuat.' });
    expect(failed).toContain('Daftar channel belum dapat dimuat.');
    expect(failed).toContain('Coba lagi');
    expect(failed).not.toContain('Simpan channel Bluesky');
    expect(renderCard({ status: 'ready' })).toContain('Simpan channel Bluesky');
    expect(renderCard({
      status: 'ready',
      connectedChannel: {
        id: 'int_2', label: 'Bluesky Kerja', statusText: 'Nonaktif',
        tokenText: 'Token belum tersimpan', providerIdentifier: 'bluesky',
      },
    })).toContain('Token belum tersimpan');
  });

  test('wiring ChannelsPage refetch & regresi seluruh kartu/provider lama', async () => {
    const channels = await Bun.file(new URL('../pages/ChannelsPage.tsx', import.meta.url)).text();
    expect(channels).toContain('<BlueskyChannelCard');
    expect(channels).toContain('onCreated={integrationsQuery.refetch}');
    expect(channels).not.toContain('/integrations/social/bluesky');
    expect(channels).toContain('<HashnodeChannelCard');
    expect(channels).toContain('<DevToChannelCard');
    expect(channels).toContain('<FacebookConnectCard');
    expect(channels).toContain('family="misskey"');
    expect(channels).toContain('<MastodonConnectCard');

    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    expect(children.map((c) => c.path)).not.toContain('integrations/social/bluesky');
    expect(children.map((c) => c.path)).toContain('integrations/social/facebook');
    expect((await import('./oauth2-connect')).OAUTH2_PROVIDER_IDS)
      .toEqual(['tumblr', 'kick', 'reddit', 'slack']);
    const devto = await Bun.file(new URL('../components/channels/DevToChannelCard.tsx', import.meta.url)).text();
    expect(devto).toContain('DEVTO_DIRECT_SPEC');
    const hashnode = await Bun.file(new URL('../components/channels/HashnodeChannelCard.tsx', import.meta.url)).text();
    expect(hashnode).toContain('HASHNODE_DIRECT_SPEC');
  });
});
