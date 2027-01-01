import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { DeveloperHubView } from '../pages/DevelopersHubPage';
import { normalizeApiKeys } from './api-keys';
import { normalizeWebhooks } from './webhooks';
import { normalizeShortlinks } from './shortlinks';
import {
  DEVELOPER_HUB_LINKS,
  buildDeveloperHubCards,
  countActiveApiKeys,
  countShortlinks,
  countWebhooks,
} from './developer-hub';

const RAW_KEYS = {
  apiKeys: [
    { id: 'key_secret_1', name: 'Produksi', prefix: 'pm_live_secretprefix', status: 'active', createdAt: '2027-05-01T09:00:00.000Z' },
    { id: 'key_secret_2', name: 'Cadangan', prefix: 'pm_live_otherprefix', status: 'active' },
    { id: 'key_secret_3', name: 'Lama', prefix: 'pm_live_revokedprefix', status: 'revoked' },
  ],
};
const RAW_WEBHOOKS = {
  webhooks: [
    {
      id: 'wh_secret',
      name: 'Internal hook',
      url: 'https://rahasia.example/hook-token-xyz',
      events: ['post.published'],
      integrations: [{ id: 'int_secret', name: 'Instagram Utama', picture: null }],
      createdAt: '2027-05-01T09:00:00.000Z',
    },
  ],
};
const RAW_SHORTLINKS = {
  shortLinks: [
    {
      id: 'link_secret',
      shortUrl: 'http://localhost:3000/s/kode-rahasia',
      originalUrl: 'https://contoh.id/artikel-rahasia',
      createdAt: '2027-05-01T09:00:00.000Z',
    },
  ],
};

const keys = normalizeApiKeys(RAW_KEYS);
const webhooks = normalizeWebhooks(RAW_WEBHOOKS);
const shortlinks = normalizeShortlinks(RAW_SHORTLINKS);

const readyInput = {
  keys: { status: 'ready' as const, data: keys, retry: () => {} },
  webhooks: { status: 'ready' as const, items: webhooks, retry: () => {} },
  shortlinks: { status: 'ready' as const, data: shortlinks, retry: () => {} },
};

const renderCards = (cards: ReturnType<typeof buildDeveloperHubCards>) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <DeveloperHubView cards={cards} />
    </MemoryRouter>,
  );

describe('kartu menampilkan hitungan dari normalizer existing', () => {
  test('hanya menghitung kunci aktif & jumlah webhook/tautan dari normalizer', () => {
    expect(countActiveApiKeys(keys)).toBe(2);
    expect(countWebhooks(webhooks)).toBe(1);
    expect(countShortlinks(shortlinks)).toBe(1);
    const markup = renderCards(buildDeveloperHubCards(readyInput));
    expect(markup).toContain('2 kunci aktif');
    expect(markup).toContain('1 webhook tersimpan');
    expect(markup).toContain('1 tautan pendek');
  });

  test('loading teks tenang & empty menghasilkan angka 0 jujur', () => {
    const loading = renderCards(
      buildDeveloperHubCards({
        keys: { status: 'loading', data: null, retry: () => {} },
        webhooks: { status: 'loading', items: [], retry: () => {} },
        shortlinks: { status: 'loading', data: null, retry: () => {} },
      }),
    );
    expect(loading).toContain('Memuat jumlah kunci…');
    expect(loading).toContain('Memuat jumlah webhook…');
    expect(loading).toContain('Memuat jumlah tautan…');
    const empty = renderCards(
      buildDeveloperHubCards({
        keys: { status: 'empty', data: [], retry: () => {} },
        webhooks: { status: 'empty', items: [], retry: () => {} },
        shortlinks: { status: 'empty', data: [], retry: () => {} },
      }),
    );
    expect(empty).toContain('0 kunci aktif');
    expect(empty).toContain('0 webhook tersimpan');
    expect(empty).toContain('0 tautan pendek');
  });
});

describe('kegagalan satu sumber terisolasi', () => {
  test('satu kartu gagal tidak menumbangkan dua kartu lain', () => {
    const markup = renderCards(
      buildDeveloperHubCards({
        ...readyInput,
        webhooks: { status: 'error', items: [], retry: () => {} },
      }),
    );
    expect(markup).toContain('Jumlah webhook tidak tersedia');
    expect(markup).toContain('2 kunci aktif');
    expect(markup).toContain('1 tautan pendek');
    expect(markup).toContain('Coba lagi');
  });
});

describe('copy jujur, tanpa data mentah & tanpa gate tier', () => {
  test('tidak ada key/webhook/link/id mentah yang tampil', () => {
    const markup = renderCards(buildDeveloperHubCards(readyInput));
    for (const forbidden of [
      'pm_live_secretprefix',
      'pm_live_otherprefix',
      'pm_live_revokedprefix',
      'wh_secret',
      'int_secret',
      'rahasia.example',
      'hook-token-xyz',
      'kode-rahasia',
      'artikel-rahasia',
      'key_secret_1',
      'link_secret',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
    expect(markup).toContain('Kunci hanya ditampilkan sekali saat dibuat');
    expect(markup).toContain('Webhook akan dikirim untuk peristiwa postingan dan komentar. Peristiwa analitik belum dikirim.');
    expect(markup).not.toContain('Pengiriman webhook belum aktif');
    expect(markup).not.toContain('Upgrade');
    expect(markup).not.toContain('Tier');
    expect(markup).not.toContain('<form');
  });
});

describe('route, tautan & jangkar terdaftar', () => {
  test('/settings/developers terdaftar, ditautkan dari settings & mengarah ke 3 UI existing', async () => {
    const routes = await import('../app/routes');
    const group = routes.routeObjects.find(
      (route) =>
        route.element &&
        typeof route.element === 'object' &&
        'type' in route.element &&
        (route.element.type as { name?: string }).name === 'ProtectedLayout',
    );
    expect((group?.children || []).map((c) => c.path)).toContain('settings/developers');
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    expect(settings).toContain('to="/settings/developers"');
    expect(settings).toContain("location.hash !== '#bagian-kunci-api'");
    const apiKeysSection = await Bun.file(
      new URL('../components/settings/ApiKeysSection.tsx', import.meta.url),
    ).text();
    expect(apiKeysSection).toContain('id="bagian-kunci-api"');
    expect(DEVELOPER_HUB_LINKS).toEqual({
      apiKeys: '/settings#bagian-kunci-api',
      webhooks: '/settings/webhooks',
      shortlinks: '/settings/shortlinks',
    });
    const markup = renderCards(buildDeveloperHubCards(readyInput));
    expect(markup).toContain('href="/settings#bagian-kunci-api"');
    expect(markup).toContain('href="/settings/webhooks"');
    expect(markup).toContain('href="/settings/shortlinks"');
  });
});
