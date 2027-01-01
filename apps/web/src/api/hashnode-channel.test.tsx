import { describe, expect, test } from 'bun:test';
import { isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  HASHNODE_CAPABILITY_COPY,
  HASHNODE_NOT_CONNECTED_COPY,
  HASHNODE_PROVIDER_IDENTIFIER,
  HASHNODE_TOKEN_COPY,
  HashnodeChannelCardView,
  type HashnodeChannelCardViewProps,
} from '../components/channels/HashnodeChannelCard';
import {
  DEVTO_API_KEY_COPY,
  DEVTO_CAPABILITY_COPY,
  DEVTO_NOT_CONNECTED_COPY,
  DevToChannelCardView,
} from '../components/channels/DevToChannelCard';
import { normalizeIntegrations } from './integrations';

const baseProps: HashnodeChannelCardViewProps = {
  status: 'ready',
  error: null,
  onRetry: () => {},
  connectedChannel: null,
  onFocusAddChannel: () => {},
};

const renderCard = (extra: Partial<HashnodeChannelCardViewProps> = {}) =>
  renderToStaticMarkup(<HashnodeChannelCardView {...baseProps} {...extra} />);

describe('identifier hashnode & batasan persis kontrak BE 4av', () => {
  test('publisher memakai hashnode, judul wajib, tepat satu publikasi, media ditolak', async () => {
    expect(HASHNODE_PROVIDER_IDENTIFIER).toBe('hashnode');
    const publisher = await Bun.file(new URL(
      '../../../../apps/api/src/services/hashnode-publisher.ts', import.meta.url,
    )).text();
    expect(publisher).toContain("integration.providerIdentifier !== 'hashnode'");
    expect(publisher).toContain('HASHNODE_TITLE_MIN_CHARS');
    expect(publisher).toContain('HASHNODE_TITLE_MAX_CHARS');
    expect(publisher).toContain('HASHNODE_BODY_MAX_CHARS');
    expect(publisher).toContain('resolveSinglePublicationId');
    expect(publisher).toContain('ids.size !== 1');
    expect(publisher).toContain('if (post.image !== undefined && post.image !== null && post.image !== \'\')');
    expect(publisher).toContain('[HASHNODE_AUTH_HEADER]: token');
    const lib = await Bun.file(new URL(
      '../../../../apps/api/src/lib/hashnode.ts', import.meta.url,
    )).text();
    expect(lib).toContain('HASHNODE_TITLE_MIN_CHARS = 6');
    expect(lib).toContain('HASHNODE_TITLE_MAX_CHARS = 255');
    expect(lib).toContain('HASHNODE_BODY_MAX_CHARS = 10_000');
    expect(lib).toContain('publications (first: 50)');
    expect(HASHNODE_CAPABILITY_COPY).toBe(
      'Hashnode menerbitkan artikel teks; postingan memerlukan judul dan diterbitkan ke satu-satunya publikasi akun Anda; media belum tersedia.',
    );
  });
});

describe('kartu Hashnode: status 4c tanpa token/internalId & tanpa OAuth', () => {
  test('status murni dari metadata integrasi 4c, tanpa token/internalId ter-render', () => {
    const channels = normalizeIntegrations({
      success: true,
      data: {
        integrations: [
          {
            id: 'int_hashnode_secret',
            name: 'Hashnode Saya',
            providerIdentifier: 'hashnode',
            type: 'social',
            disabled: false,
            hasToken: true,
            token: 'HASHNODE_SECRET_PERSONAL_TOKEN',
            refreshToken: 'HASHNODE_SECRET_REFRESH',
            internalId: 'pub_secret_123',
          },
        ],
      },
    });
    expect(channels.find((c) => c.providerIdentifier === 'hashnode')).toEqual({
      id: 'int_hashnode_secret',
      label: 'Hashnode Saya',
      statusText: 'Aktif',
      tokenText: 'Token tersimpan',
      providerIdentifier: 'hashnode',
    });
    expect(JSON.stringify(channels)).not.toContain('HASHNODE_SECRET_PERSONAL_TOKEN');
    expect(JSON.stringify(channels)).not.toContain('HASHNODE_SECRET_REFRESH');
    expect(JSON.stringify(channels)).not.toContain('pub_secret_123');

    const markup = renderCard({ connectedChannel: channels[0]! });
    expect(markup).toContain('>Hashnode<');
    expect(markup).toContain('Hashnode Saya');
    expect(markup).toContain('Token tersimpan');
    expect(markup).toContain('Aktif');
    expect(markup).toContain(HASHNODE_CAPABILITY_COPY);
    expect(markup).toContain(HASHNODE_TOKEN_COPY);
    for (const forbidden of [
      'HASHNODE_SECRET_PERSONAL_TOKEN', 'HASHNODE_SECRET_REFRESH',
      'int_hashnode_secret', 'pub_secret_123',
      'Hubungkan', 'authorize', 'callback', 'clientId', 'clientSecret', 'API key',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
    expect([...markup.matchAll(/<button[^>]*>(.*?)<\/button>/g)]).toHaveLength(0);
  });

  test('belum terhubung → fokus form Tambah channel existing, tanpa tombol OAuth/token baru', () => {
    const markup = renderCard({ status: 'empty' });
    expect(markup).toContain(HASHNODE_NOT_CONNECTED_COPY);
    expect(markup).toContain(HASHNODE_CAPABILITY_COPY);
    expect(markup).toContain(HASHNODE_TOKEN_COPY);
    expect(markup).toContain('>Tambah channel<');
    expect(markup).not.toContain('>Hubungkan<');
    expect(markup).not.toContain('authorize');
    expect(markup).not.toContain('callback');
    expect([...markup.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1]))
      .toEqual(['<div class="flex-1 items-center justify-center flex">Tambah channel</div>']);
  });

  test('4 state loading/error/empty/sukses tanpa indikator karangan', () => {
    const loading = renderCard({ status: 'loading' });
    expect(loading).toContain('Hashnode');
    expect(loading).not.toContain('Token tersimpan');
    const failed = renderCard({ status: 'error', error: 'Daftar channel belum dapat dimuat.' });
    expect(failed).toContain('Daftar channel belum dapat dimuat.');
    expect(failed).toContain('Coba lagi');
    expect(failed).not.toContain('Hubungkan');
    expect(failed).not.toContain('Tambah channel');
    expect(renderCard({ status: 'ready' })).toContain(HASHNODE_NOT_CONNECTED_COPY);
    expect(renderCard({
      status: 'ready',
      connectedChannel: {
        id: 'int_2', label: 'Hashnode Kerja', statusText: 'Nonaktif',
        tokenText: 'Token belum tersimpan', providerIdentifier: 'hashnode',
      },
    })).toContain('Token belum tersimpan');
  });
});

describe('wiring halaman channel & regresi Dev.to / provider lama', () => {
  test('Dev.to identik perilakunya setelah generalisasi kartu direct', () => {
    const markup = renderToStaticMarkup(
      <DevToChannelCardView
        status="empty" error={null} onRetry={() => {}}
        connectedChannel={null} onFocusAddChannel={() => {}}
      />,
    );
    expect(markup).toContain('>Dev.to<');
    expect(markup).toContain(DEVTO_CAPABILITY_COPY);
    expect(markup).toContain(DEVTO_API_KEY_COPY);
    expect(markup).toContain(DEVTO_NOT_CONNECTED_COPY);
    expect(markup).toContain('>Tambah channel<');
    expect(markup).not.toContain('>Hubungkan<');
  });

  test('ChannelsPage memasang kartu Hashnode tanpa endpoint OAuth hashnode', async () => {
    const channels = await Bun.file(new URL('../pages/ChannelsPage.tsx', import.meta.url)).text();
    expect(channels).toContain('<HashnodeChannelCard');
    expect(channels).toContain('<DevToChannelCard');
    expect(channels).toContain('onFocusAddChannel={focusForm}');
    expect(channels).not.toContain('/integrations/social/hashnode');

    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const paths = children.map((c) => c.path);
    expect(paths).not.toContain('integrations/social/hashnode');
    expect(paths).toContain('integrations/social/facebook');
    for (const id of ['tumblr', 'kick', 'reddit', 'slack', 'mastodon', 'akkoma', 'friendica', 'gotosocial', 'misskey', 'sharkey']) {
      expect(paths).toContain(`integrations/social/${id}`);
    }
    expect((await import('./oauth2-connect')).OAUTH2_PROVIDER_IDS)
      .toEqual(['tumblr', 'kick', 'reddit', 'slack']);
    const registry = await Bun.file(new URL('./oauth2-connect.ts', import.meta.url)).text();
    expect(registry).not.toContain("'hashnode'");
    expect(registry).not.toContain("'devto'");
  });
});
