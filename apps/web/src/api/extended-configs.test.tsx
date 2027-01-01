import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { isValidElement } from 'react';
import { CommsSettingsView, type CommsSettingsViewProps } from '../pages/CommsSettingsPage';
import { VpnSettingsView, type VpnSettingsViewProps } from '../pages/VpnSettingsPage';
import { ContentPackSettingsView, type ContentPackSettingsViewProps } from '../pages/ContentPackSettingsPage';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  COMMS_CONNECT_NOT_AVAILABLE_COPY,
  EMPTY_COMMS_FORM,
  EMPTY_CONTENT_PACK_FORM,
  EMPTY_VPN_FORM,
  VPN_EGRESS_NOT_ACTIVE_COPY,
  buildCommsUpsertBody,
  buildContentPackUpsertBody,
  buildVpnUpsertBody,
  commsConfigApi,
  contentPackConfigApi,
  mapExtendedConfigError,
  normalizeCommsCatalog,
  normalizeCommsConfigs,
  normalizeCommsLinks,
  normalizeContentPackCatalog,
  normalizeContentPackConfigState,
  normalizeVpnCatalog,
  normalizeVpnConfigs,
  validateCommsForm,
  validateContentPackForm,
  validateVpnForm,
  vpnConfigApi,
} from './extended-configs';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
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

const RAW_COMMS_CATALOG = {
  providers: [
    { identifier: 'slack', name: 'Slack', platformConnect: 'oauth', platformEnvVars: ['SLACK_SECRET'], platformConfigured: true, status: 'active' },
    { identifier: 'discord', name: 'Discord', platformConnect: 'env', platformEnvVars: ['DISCORD_BOT_TOKEN'], platformConfigured: false, status: 'active' },
    { identifier: 'telegram', name: 'Telegram', platformConnect: 'env', platformEnvVars: [], platformConfigured: false, status: 'active' },
    { identifier: 'line', name: 'LINE', platformConnect: 'env', platformEnvVars: [], platformConfigured: false, status: 'active' },
    { identifier: 'matrix', name: 'Matrix', platformConnect: null, platformEnvVars: [], platformConfigured: false, status: 'active' },
  ],
};
const RAW_COMMS_CONFIG = {
  providers: [
    {
      id: 'cfg_comms_secret',
      identifier: 'slack',
      version: 'v1',
      enabled: true,
      hasCredentials: true,
      platformApp: false,
      webhookRegistered: true,
      createdAt: '2027-05-01T09:00:00.000Z',
      updatedAt: '2027-05-02T09:00:00.000Z',
    },
  ],
};
const RAW_COMMS_LINKS = {
  links: [
    {
      id: 'link_secret',
      identifier: 'slack',
      userId: 'user_secret',
      userEmail: 'anggota@contoh.id',
      userName: 'Rina',
      status: 'linked',
      externalDisplayName: 'Rina di Slack',
      agentChatEnabled: true,
      categories: {},
      connectCode: 'SECRET_CONNECT_CODE_XYZ',
      connectCodeExpiresAt: '2027-06-01T09:00:00.000Z',
      externalUserId: 'U_SECRET_EXT',
      externalChannelId: 'C_SECRET',
      linkedAt: '2027-05-03T09:00:00.000Z',
    },
  ],
};

const RAW_VPN_CATALOG = {
  providers: [
    { identifier: 'nordvpn', name: 'NordVPN', regionModel: 'static', status: 'active' },
    { identifier: 'custom', name: 'Custom VPN / Proxy', regionModel: 'dynamic', status: 'active' },
  ],
};
const RAW_VPN_CONFIG = {
  providers: [
    {
      id: 'cfg_vpn_secret',
      identifier: 'nordvpn',
      version: 'v1',
      name: 'VPN Kantor',
      enabled: true,
      hasCredentials: true,
      regions: ['Singapore', 'Japan'],
      createdAt: '2027-05-01T09:00:00.000Z',
      updatedAt: '2027-05-02T09:00:00.000Z',
    },
  ],
};

const RAW_PACK_CATALOG = {
  providers: [
    { identifier: 'envato', name: 'Envato', status: 'active' },
    { identifier: 'vecteezy', name: 'Vecteezy', status: 'active' },
    { identifier: 'magnific', name: 'Magnific', status: 'active' },
    { identifier: 'adobe-stock', name: 'Adobe Stock', status: 'active' },
  ],
};
const RAW_PACK_CONFIG = {
  active: { identifier: 'envato', name: 'Envato', status: 'active' },
  activeIdentifier: 'envato@v1',
  providers: [
    {
      id: 'cfg_pack_secret',
      identifier: 'envato',
      version: 'v1',
      hasCredentials: true,
      extraConfig: { secretHint: 'jangan-tampil' },
      isActive: true,
      createdAt: '2027-05-01T09:00:00.000Z',
      updatedAt: '2027-05-02T09:00:00.000Z',
    },
  ],
};

const commsCatalog = normalizeCommsCatalog(RAW_COMMS_CATALOG);
const commsConfigs = normalizeCommsConfigs(RAW_COMMS_CONFIG, commsCatalog);
const commsLinks = normalizeCommsLinks(RAW_COMMS_LINKS, commsCatalog);
const vpnCatalog = normalizeVpnCatalog(RAW_VPN_CATALOG);
const vpnConfigs = normalizeVpnConfigs(RAW_VPN_CONFIG, vpnCatalog);
const packCatalog = normalizeContentPackCatalog(RAW_PACK_CATALOG);
const packState = normalizeContentPackConfigState(RAW_PACK_CONFIG, packCatalog);

const commsView: CommsSettingsViewProps = {
  catalogStatus: 'ready', catalogError: null, onCatalogRetry: () => {}, catalog: commsCatalog,
  configStatus: 'ready', configError: null, onConfigRetry: () => {}, configs: commsConfigs,
  linksStatus: 'ready', linksError: null, onLinksRetry: () => {}, links: commsLinks,
  form: EMPTY_COMMS_FORM, errors: {}, busy: false, actionError: null, actionSuccess: null,
  onFormChange: () => {}, onSave: () => {}, confirmDeleteIdentifier: null, deleteBusy: false,
  onConfirmDeleteChange: () => {}, onDelete: () => {},
};
const vpnView: VpnSettingsViewProps = {
  catalogStatus: 'ready', catalogError: null, onCatalogRetry: () => {}, catalog: vpnCatalog,
  configStatus: 'ready', configError: null, onConfigRetry: () => {}, configs: vpnConfigs,
  form: EMPTY_VPN_FORM, errors: {}, busy: false, actionError: null, actionSuccess: null,
  onFormChange: () => {}, onSave: () => {}, confirmDeleteIdentifier: null, deleteBusy: false,
  onConfirmDeleteChange: () => {}, onDelete: () => {},
};
const packView: ContentPackSettingsViewProps = {
  catalogStatus: 'ready', catalogError: null, onCatalogRetry: () => {}, catalog: packCatalog,
  configStatus: 'ready', configError: null, onConfigRetry: () => {}, configs: packState.items,
  activeName: packState.activeName,
  form: EMPTY_CONTENT_PACK_FORM, errors: {}, busy: null, actionError: null, actionSuccess: null,
  onFormChange: () => {}, onSave: () => {}, onSetActive: () => {}, onDeactivate: () => {},
  confirmDeleteIdentifier: null, onConfirmDeleteChange: () => {}, onDelete: () => {},
};

const renderComms = (extra: Partial<CommsSettingsViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><CommsSettingsView {...commsView} {...extra} /></MemoryRouter>);
const renderVpn = (extra: Partial<VpnSettingsViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><VpnSettingsView {...vpnView} {...extra} /></MemoryRouter>);
const renderPack = (extra: Partial<ContentPackSettingsViewProps> = {}) =>
  renderToStaticMarkup(<MemoryRouter><ContentPackSettingsView {...packView} {...extra} /></MemoryRouter>);

describe('mapping katalog/config tanpa secret tampil', () => {
  test('comms: 5 provider, label manusiawi, config metadata & copy jujur tanpa env/secret', () => {
    expect(commsCatalog).toHaveLength(5);
    expect(commsConfigs[0]?.providerName).toBe('Slack');
    const markup = renderComms();
    expect(markup).toContain(COMMS_CONNECT_NOT_AVAILABLE_COPY);
    expect(markup).toContain('Slack');
    expect(markup).toContain('Kredensial tersimpan');
    expect(markup).toContain('Webhook terdaftar');
    expect(markup).toContain('Penghubungan akun platform belum tersedia');
    for (const forbidden of ['cfg_comms_secret', 'SLACK_SECRET', 'DISCORD_BOT_TOKEN', 'oauth', 'webhookToken']) {
      expect(markup).not.toContain(forbidden);
    }
  });

  test('vpn: 2 provider, regions & copy jujur tanpa id/secret', () => {
    expect(vpnCatalog).toHaveLength(2);
    expect(vpnConfigs[0]?.regions).toEqual(['Singapore', 'Japan']);
    const markup = renderVpn();
    expect(markup).toContain(VPN_EGRESS_NOT_ACTIVE_COPY);
    expect(markup).toContain('NordVPN');
    expect(markup).toContain('Singapore, Japan');
    expect(markup).toContain('Meski ditandai aktif, lalu lintas channel belum memakai sambungan ini.');
    for (const forbidden of ['cfg_vpn_secret', 'static', 'dynamic']) {
      expect(markup).not.toContain(forbidden);
    }
    expect(markup).not.toContain('>nordvpn<');
  });

  test('content-pack: 4 provider, badge aktif & tanpa activeIdentifier/extraConfig mentah', () => {
    expect(packCatalog).toHaveLength(4);
    expect(packState.activeName).toBe('Envato');
    const markup = renderPack();
    expect(markup).toContain('Aktif: Envato');
    expect(markup).toContain('Nonaktifkan');
    expect(markup).toContain('Adobe Stock');
    for (const forbidden of ['cfg_pack_secret', 'envato@v1', 'secretHint', 'jangan-tampil', 'extraConfig']) {
      expect(markup).not.toContain(forbidden);
    }
  });
});

describe('comms links read-only tanpa connectCode', () => {
  test('normalizer & markup hanya kontak/status/tanggal whitelist', () => {
    expect(commsLinks).toHaveLength(1);
    expect(commsLinks[0]?.statusLabel).toBe('Terhubung');
    expect(commsLinks[0]?.userEmail).toBe('anggota@contoh.id');
    const markup = renderComms();
    expect(markup).toContain('anggota@contoh.id');
    expect(markup).toContain('Terhubung');
    for (const forbidden of [
      'SECRET_CONNECT_CODE_XYZ', 'U_SECRET_EXT', 'C_SECRET', 'connectCode',
      'externalUserId', 'link_secret', 'user_secret', 'categories',
    ]) {
      expect(markup).not.toContain(forbidden);
    }
    expect(markup).not.toContain('Buat tautan');
    expect(markup).not.toContain('Buat ulang');
  });
});

describe('body PUT persis BE per resource & credentials kosong tidak dikirim', () => {
  test('commsUpsertSchema: {credentials?, enabled?, extraConfig?}', () => {
    expect(validateCommsForm(EMPTY_COMMS_FORM, commsCatalog.map((c) => c.identifier))).toEqual({});
    expect(buildCommsUpsertBody(EMPTY_COMMS_FORM)).toEqual({ enabled: true });
    const form = {
      ...EMPTY_COMMS_FORM,
      credentials: [{ key: 'botToken', value: 'rahasia' }, { key: '', value: '' }],
      extraConfigJson: '{"notify":true}',
    };
    expect(validateCommsForm(form, commsCatalog.map((c) => c.identifier))).toEqual({});
    expect(buildCommsUpsertBody(form)).toEqual({
      enabled: true,
      credentials: { botToken: 'rahasia' },
      extraConfig: { notify: true },
    });
  });

  test('vpnUpsertSchema: {name?, credentials?, regions?, enabled?}', () => {
    expect(validateVpnForm(EMPTY_VPN_FORM, vpnCatalog.map((c) => c.identifier))).toEqual({});
    expect(buildVpnUpsertBody(EMPTY_VPN_FORM)).toEqual({ enabled: false });
    const form = {
      ...EMPTY_VPN_FORM,
      name: 'VPN Kantor',
      enabled: true,
      regionsText: 'Singapore\nJapan\n',
      credentials: [{ key: 'username', value: 'rahasia' }],
    };
    expect(validateVpnForm(form, vpnCatalog.map((c) => c.identifier))).toEqual({});
    expect(buildVpnUpsertBody(form)).toEqual({
      enabled: true,
      name: 'VPN Kantor',
      regions: ['Singapore', 'Japan'],
      credentials: { username: 'rahasia' },
    });
    expect('identifier' in buildVpnUpsertBody(form)).toBe(false);
  });

  test('contentPackUpsertSchema: {credentials?, extraConfig?} tanpa field lain', () => {
    expect(validateContentPackForm(EMPTY_CONTENT_PACK_FORM, packCatalog.map((c) => c.identifier))).toEqual({});
    expect(buildContentPackUpsertBody(EMPTY_CONTENT_PACK_FORM)).toEqual({});
    const form = {
      ...EMPTY_CONTENT_PACK_FORM,
      credentials: [{ key: 'apiKey', value: 'kunci-rahasia' }],
    };
    expect(buildContentPackUpsertBody(form)).toEqual({ credentials: { apiKey: 'kunci-rahasia' } });
    expect(validateContentPackForm({ ...form, extraConfigJson: '{' }, packCatalog.map((c) => c.identifier)).extraConfigJson).toContain('JSON');
  });

  test('endpoint PUT/POST/DELETE, CSRF & set-active/deactivate body persis', async () => {
    const c = stubFetch({ success: true, data: { identifier: 'slack', success: true } });
    await commsConfigApi.upsert('slack', buildCommsUpsertBody(EMPTY_COMMS_FORM));
    expect(c[0]?.url).toBe('/api/settings/comms/config/slack');
    expect(c[0]?.init?.method).toBe('PUT');
    expect(JSON.parse(String(c[0]?.init?.body))).toEqual({ enabled: true });
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((c[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');

    const v = stubFetch({ success: true, data: { identifier: 'nordvpn', success: true } });
    await vpnConfigApi.upsert('nordvpn', buildVpnUpsertBody(EMPTY_VPN_FORM));
    expect(v[0]?.url).toBe('/api/settings/vpn/config/nordvpn');
    expect(JSON.parse(String(v[0]?.init?.body))).toEqual({ enabled: false });

    const p = stubFetch({ success: true, data: { identifier: 'envato', isActive: true } });
    await contentPackConfigApi.upsert('envato', buildContentPackUpsertBody(EMPTY_CONTENT_PACK_FORM));
    expect(p[0]?.url).toBe('/api/settings/content-packs/config/envato');
    expect(p[0]?.init?.body).toBe('{}');

    const act = stubFetch({ success: true, data: { identifier: 'envato', isActive: true } });
    await contentPackConfigApi.setActive('envato');
    expect(act[0]?.url).toBe('/api/settings/content-packs/config/envato/set-active');
    expect(act[0]?.init?.method).toBe('POST');
    expect(act[0]?.init?.body).toBeUndefined();

    const deact = stubFetch({ success: true, data: { isActive: false } });
    await contentPackConfigApi.deactivate();
    expect(deact[0]?.url).toBe('/api/settings/content-packs/deactivate');
    expect(deact[0]?.init?.method).toBe('POST');
    expect(deact[0]?.init?.body).toBeUndefined();

    const del = stubFetch({ success: true, data: { success: true } });
    await contentPackConfigApi.remove('envato');
    expect(del[0]?.url).toBe('/api/settings/content-packs/config/envato');
    expect(del[0]?.init?.method).toBe('DELETE');
  });
});

describe('403 manusiawi per resource & 4 state terisolasi', () => {
  test('403 & 400 activate dipetakan manusiawi tanpa kode internal', () => {
    expect(mapExtendedConfigError(new ApiError('FORBIDDEN', 403), 'x', 'comms')).toContain('penghubung pesan');
    expect(mapExtendedConfigError(new ApiError('FORBIDDEN', 403), 'x', 'vpn')).toContain('VPN');
    expect(mapExtendedConfigError(new ApiError('FORBIDDEN', 403), 'x', 'content-packs')).toContain('paket konten');
    const act = mapExtendedConfigError(new ApiError('VALIDATION_ERROR', 400), 'x', 'content-packs', 'activate');
    expect(act).toContain('kunci API');
    expect(act).not.toContain('VALIDATION_ERROR');
  });

  test('satu section gagal tidak menumbangkan section lain', () => {
    const markup = renderComms({ linksStatus: 'error', linksError: 'Gagal memuat tautan' });
    expect(markup).toContain('Gagal memuat tautan');
    expect(markup).toContain('Slack');
    expect(markup).toContain('Konfigurasi organisasi');
    expect(renderVpn({ catalogStatus: 'error', catalogError: 'Gagal' })).toContain('VPN Kantor');
    expect(renderPack({ configStatus: 'error', configError: 'Gagal' })).toContain('Adobe Stock');
  });
});

describe('route terdaftar & tautan settings', () => {
  test('/settings/comms, /settings/vpn & /settings/content/content-packs terdaftar & ditautkan', async () => {
    const children = (await import('../app/routes')).routeObjects.find(
      (route) => isValidElement(route.element) && (route.element.type as { name?: string }).name === 'ProtectedLayout',
    )?.children ?? [];
    const byPath = new Map(children.map((c) => [c.path || '', c.element]));
    expect((byPath.get('settings/comms') as { type: { name?: string } }).type.name).toBe('CommsSettingsPage');
    expect((byPath.get('settings/vpn') as { type: { name?: string } }).type.name).toBe('VpnSettingsPage');
    expect((byPath.get('settings/content/content-packs') as { type: { name?: string } }).type.name).toBe('ContentPackSettingsPage');
    const settings = await Bun.file(new URL('../pages/SettingsPage.tsx', import.meta.url)).text();
    for (const to of ['/settings/comms', '/settings/vpn', '/settings/content/content-packs']) {
      expect(settings).toContain(`to="${to}"`);
    }
  });
});
