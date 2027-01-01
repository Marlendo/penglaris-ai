import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { isValidElement } from 'react';
import {
  DEVTO_API_KEY_COPY,
  DEVTO_CAPABILITY_COPY,
  DEVTO_NOT_CONNECTED_COPY,
  DEVTO_PROVIDER_IDENTIFIER,
  DevToChannelCardView,
  type DevToChannelCardViewProps,
} from '../components/channels/DevToChannelCard';
import { normalizeIntegrations } from './integrations';

const baseProps: DevToChannelCardViewProps = {
  status: 'ready',
  error: null,
  onRetry: () => {},
  connectedChannel: null,
  onFocusAddChannel: () => {},
};

const renderCard = (extra: Partial<DevToChannelCardViewProps> = {}) =>
  renderToStaticMarkup(<DevToChannelCardView {...baseProps} {...extra} />);

describe('identifier devto persis kontrak BE G3', () => {
  test('kode BE memakai devto & API-key langsung tanpa OAuth', async () => {
    expect(DEVTO_PROVIDER_IDENTIFIER).toBe('devto');
    const publisher = await Bun.file(new URL(
      '../../../../apps/api/src/services/devto-publisher.ts', import.meta.url,
    )).text();
    expect(publisher).toContain("identifier: 'devto'");
    expect(publisher).toContain("integration.providerIdentifier !== 'devto'");
    expect(publisher).toContain('DEVTO_API_KEY_HEADER');
    expect(publisher).toMatch(/Media, tags, main_image/i);
  });
});

describe('kartu status dari integrasi 4c & tanpa OAuth palsu', () => {
  test('status terhubung murni dari metadata integrations 4c, tanpa token ter-render', () => {
    const channels = normalizeIntegrations({
      success: true,
      data: {
        integrations: [
          {
            id: 'int_secret_1',
            name: 'Dev.to Saya',
            providerIdentifier: 'devto',
            type: 'social',
            disabled: false,
            hasToken: true,
            token: 'DEVTO_SECRET_API_KEY',
            refreshToken: 'DEVTO_SECRET_REFRESH',
          },
        ],
      },
    });
    expect(channels.find((c) => c.providerIdentifier === 'devto')).toEqual({
      id: 'int_secret_1',
      label: 'Dev.to Saya',
      statusText: 'Aktif',
      tokenText: 'Token tersimpan',
      providerIdentifier: 'devto',
    });
    expect(JSON.stringify(channels)).not.toContain('DEVTO_SECRET_API_KEY');
    expect(JSON.stringify(channels)).not.toContain('DEVTO_SECRET_REFRESH');

    const markup = renderCard({ connectedChannel: channels[0]! });
    expect(markup).toContain('>Dev.to<');
    expect(markup).toContain('Dev.to Saya');
    expect(markup).toContain('Token tersimpan');
    expect(markup).toContain('Aktif');
    expect(markup).toContain(DEVTO_CAPABILITY_COPY);
    expect(markup).toContain(DEVTO_API_KEY_COPY);
    for (const forbidden of [
      'DEVTO_SECRET_API_KEY', 'DEVTO_SECRET_REFRESH', 'int_secret_1',
      'Hubungkan', 'authorize', 'callback', 'api-key', 'clientId', 'clientSecret',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
    expect([...markup.matchAll(/<button[^>]*>(.*?)<\/button>/g)]).toHaveLength(0);
  });

  test('belum terhubung → arah jujur ke form Tambah channel existing, bukan OAuth/token baru', () => {
    const markup = renderCard({ status: 'empty' });
    expect(markup).toContain(DEVTO_NOT_CONNECTED_COPY);
    expect(markup).toContain(DEVTO_CAPABILITY_COPY);
    expect(markup).toContain(DEVTO_API_KEY_COPY);
    expect(markup).toContain('>Tambah channel<');
    expect(markup).not.toContain('>Hubungkan<');
    expect(markup).not.toContain('authorize');
    expect(markup).not.toContain('api-key');
    expect([...markup.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1]))
      .toEqual(['<div class="flex-1 items-center justify-center flex">Tambah channel</div>']);
  });

  test('4 state loading/error/empty/sukses & tanpa indikator karangan', () => {
    const loading = renderCard({ status: 'loading' });
    expect(loading).toContain('Dev.to');
    expect(loading).not.toContain('Token tersimpan');

    const failed = renderCard({ status: 'error', error: 'Daftar channel belum dapat dimuat.' });
    expect(failed).toContain('Daftar channel belum dapat dimuat.');
    expect(failed).toContain('Coba lagi');
    expect(failed).not.toContain('Hubungkan');
    expect(failed).not.toContain('Tambah channel');

    expect(renderCard({ status: 'empty' })).toContain(DEVTO_NOT_CONNECTED_COPY);
    expect(renderCard({ status: 'ready' })).toContain(DEVTO_NOT_CONNECTED_COPY);
    expect(renderCard({
      status: 'ready',
      connectedChannel: {
        id: 'int_2', label: 'Dev.to Kerja', statusText: 'Nonaktif',
        tokenText: 'Token belum tersimpan', providerIdentifier: 'devto',
      },
    })).toContain('Token belum tersimpan');
  });
});

describe('wiring halaman channel & regresi Tumblr/Kick/Reddit', () => {
  test('ChannelsPage memasang kartu Dev.to dengan focusForm existing, OAuth 3 provider utuh', async () => {
    const channels = await Bun.file(new URL('../pages/ChannelsPage.tsx', import.meta.url)).text();
    expect(channels).toContain('<DevToChannelCard');
    expect(channels).toContain('onFocusAddChannel={focusForm}');
    expect(channels).toContain('providerId="kick"');
    expect(channels).toContain('providerId="reddit"');
    expect(channels).toContain('<TumblrConnectCard');
    expect(channels).not.toContain('/integrations/social/devto');

    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const paths = children.map((c) => c.path);
    expect(paths).toContain('integrations/social/tumblr');
    expect(paths).toContain('integrations/social/kick');
    expect(paths).toContain('integrations/social/reddit');
    expect(paths).not.toContain('integrations/social/devto');
    expect(paths).not.toContain('integrations/social/:provider');
    const registry = await Bun.file(new URL('../api/oauth2-connect.ts', import.meta.url)).text();
    expect(registry).toContain("'tumblr', 'kick', 'reddit'");
    expect(registry).not.toContain("'devto'");
  });
});
