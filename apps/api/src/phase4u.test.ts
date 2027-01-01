import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { and, eq, isNull } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  seedRbacCatalog,
  appRoles,
  commsProviderConfigs,
  commsUserLinks,
  contentPackConfigs,
  organizations,
  orgVpnConfigs,
  userOrganizations,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { decryptSecret } from './lib/encryption';

const JWT_SECRET = 'pm0001-phase4u-test-jwt-secret-at-least-32-chars';
const ENCRYPTION_KEY = 'b'.repeat(64);

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;

function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((e) => e.split(';')[0])
    .filter((p) => !/=$/.test(p))
    .join('; ');
}
function accessFromCookie(cookie: string): string {
  return decodeURIComponent(cookie.split('; ').find((p) => p.startsWith('auth='))!.slice('auth='.length));
}
function csrfFromCookie(cookie: string): string {
  return decodeURIComponent(
    cookie.split('; ').find((p) => p.startsWith('csrf_token='))!.slice('csrf_token='.length),
  );
}
async function register(email: string) {
  const res = await app.request('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'SandiKuat123!' }),
  });
  return { cookie: cookiesFrom(res), userId: (await res.json()).data.user.id as string };
}
async function createOrg(cookie: string, name: string): Promise<string> {
  const res = await app.request('/organizations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
      'x-csrf-token': csrfFromCookie(cookie),
    },
    body: JSON.stringify({ name }),
  });
  expect(res.status).toBe(201);
  return (await res.json()).data.organization.id as string;
}
function authHeader(cookie: string, orgId: string): Record<string, string> {
  return { Authorization: `Bearer ${accessFromCookie(cookie)}`, 'X-Org-Id': orgId };
}
async function req(method: string, path: string, cookie: string, orgId: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeader(cookie, orgId) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
async function assertCommonGuards(path: string, ownerCookie: string, viewerCookie: string, orgId: string, body: unknown) {
  // 401 tanpa token (PUT: route ada, authGuard menolak sebelum handler)
  expect((await app.request(path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })).status).toBe(401);
  // CSRF 403 (cookie auth tanpa x-csrf-token)
  expect((await app.request(path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie, 'X-Org-Id': orgId },
    body: JSON.stringify(body),
  })).status).toBe(403);
  // RBAC 403 (viewer: settings:read, tidak ada update / media-config:manage)
  expect((await req('PUT', path, viewerCookie, orgId, body)).status).toBe(403);
  // Zod strict 400 (field asing)
  expect((await req('PUT', path, ownerCookie, orgId, { ...(body as object), unknownField: 1 })).status).toBe(400);
}

let owner: Awaited<ReturnType<typeof register>>;
let other: Awaited<ReturnType<typeof register>>;
let viewer: Awaited<ReturnType<typeof register>>;
let orgA: string;
let orgB: string;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY });
  owner = await register('u-owner@contoh.id');
  other = await register('u-other@contoh.id');
  viewer = await register('u-viewer@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Ext A');
  orgB = await createOrg(other.cookie, 'Org Ext B');
  const viewerRole = db.select({ id: appRoles.id }).from(appRoles)
    .where(and(eq(appRoles.key, 'viewer'), isNull(appRoles.organizationId)))
    .get()!.id;
  db.insert(userOrganizations)
    .values({ userId: viewer.userId, organizationId: orgA, roleId: viewerRole, disabled: false })
    .run();
});

afterAll(() => local.close());

describe('Phase 4u — Comms config & CommsUserLink read-only', () => {
  test('katalog persis 5 provider; env bootstrap hanya indikator presence', async () => {
    const before = (await (await req('GET', '/settings/comms/catalog', owner.cookie, orgA)).json()).data.providers;
    expect(before.map((p: any) => p.identifier)).toEqual(['slack', 'discord', 'telegram', 'line', 'matrix']);
    expect(before.find((p: any) => p.identifier === 'telegram').platformEnvVars).toEqual(['TELEGRAM_TOKEN']);
    expect(before.find((p: any) => p.identifier === 'telegram').platformConfigured).toBe(false);
    process.env.TELEGRAM_TOKEN = 'token-uji-presence';
    try {
      const after = (await (await req('GET', '/settings/comms/catalog', owner.cookie, orgA)).json()).data.providers;
      expect(after.find((p: any) => p.identifier === 'telegram').platformConfigured).toBe(true);
      expect(JSON.stringify(after)).not.toContain('token-uji-presence');
    } finally {
      delete process.env.TELEGRAM_TOKEN;
    }
  });

  test('PUT → GET metadata tanpa secret (DB v2:) → toggle enabled → links read-only → delete', async () => {
    const put = await req('PUT', '/settings/comms/config/slack', owner.cookie, orgA, {
      credentials: { botToken: 'xoxb-rahasia', signingSecret: 'secret-slack' },
      enabled: true,
    });
    expect(put.status).toBe(200);
    expect((await put.json()).data).toEqual({ identifier: 'slack', success: true });

    const row = db.select().from(commsProviderConfigs)
      .where(and(eq(commsProviderConfigs.organizationId, orgA), eq(commsProviderConfigs.identifier, 'slack')))
      .get()!;
    expect(row.credentials).toMatch(/^v2:/);
    expect(row.webhookToken).toHaveLength(32);
    expect(JSON.parse(await decryptSecret(row.credentials!, ENCRYPTION_KEY))).toEqual({
      botToken: 'xoxb-rahasia', signingSecret: 'secret-slack',
    });

    const cfg = (await (await req('GET', '/settings/comms/config', owner.cookie, orgA)).json()).data;
    expect(cfg.providers).toEqual([{
      id: row.id, identifier: 'slack', version: 'v1', enabled: true, hasCredentials: true,
      platformApp: false, webhookRegistered: false,
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    }]);
    expect(JSON.stringify(cfg)).not.toContain('xoxb-rahasia');
    expect(JSON.stringify(cfg)).not.toContain(row.webhookToken);

    // Toggle enabled tanpa mengirim credentials → secret tetap utuh.
    expect((await req('PUT', '/settings/comms/config/slack', owner.cookie, orgA, { enabled: false })).status).toBe(200);
    const row2 = db.select().from(commsProviderConfigs).where(eq(commsProviderConfigs.id, row.id)).get()!;
    expect(row2.credentials).toBe(row.credentials);
    expect(row2.enabled).toBe(false);

    // CommsUserLink read-only: tanpa connectCode / organizationId / externalUserId.
    db.insert(commsUserLinks)
      .values({
        id: 'link-a1', organizationId: orgA, configId: row.id, userId: owner.userId,
        status: 'linked', connectCode: 'RAHASIA', externalUserId: 'U-EXT',
        externalDisplayName: 'Ana', agentChatEnabled: true, categories: {}, linkedAt: new Date(0),
      })
      .run();
    const links = (await (await req('GET', '/settings/comms/links', owner.cookie, orgA)).json()).data.links;
    expect(links).toHaveLength(1);
    expect(links[0].identifier).toBe('slack');
    expect(links[0].status).toBe('linked');
    expect(links[0]).not.toHaveProperty('connectCode');
    expect(links[0]).not.toHaveProperty('externalUserId');
    expect(links[0]).not.toHaveProperty('organizationId');
    expect(JSON.stringify(links)).not.toContain('RAHASIA');
    expect((await (await req('GET', '/settings/comms/links/link-a1', owner.cookie, orgA)).json()).data.link.id).toBe('link-a1');

    // IDOR & 404.
    expect((await req('GET', '/settings/comms/config', other.cookie, orgB)).status).toBe(200);
    expect((await (await req('GET', '/settings/comms/config', other.cookie, orgB)).json()).data.providers).toEqual([]);
    expect((await req('DELETE', '/settings/comms/config/slack', other.cookie, orgB)).status).toBe(404);
    expect((await req('GET', '/settings/comms/links/link-a1', other.cookie, orgB)).status).toBe(404);

    expect((await req('DELETE', '/settings/comms/config/slack', owner.cookie, orgA)).status).toBe(200);
    expect((await req('DELETE', '/settings/comms/config/slack', owner.cookie, orgA)).status).toBe(404);
    // Setup OAuth / platform-connect / test / link mutasi sengaja tidak ada.
    for (const [m, p] of [
      ['GET', '/settings/comms/oauth/slack/url'],
      ['POST', '/settings/comms/platform-connect/slack'],
      ['POST', '/settings/comms/config/slack/test'],
      ['POST', '/settings/comms/links'],
    ] as const) {
      expect((await req(m, p, owner.cookie, orgA, {})).status).toBe(404);
    }
  });

  test('guard umum comms: 401/CSRF/RBAC/Zod + identifier asing 400', async () => {
    await assertCommonGuards('/settings/comms/config/telegram', owner.cookie, viewer.cookie, orgA, { enabled: true });
    expect((await req('PUT', '/settings/comms/config/tidak-ada', owner.cookie, orgA, { enabled: true })).status).toBe(400);
  });
});

describe('Phase 4u — VPN config', () => {
  test('katalog 2 provider; PUT → GET tanpa secret (DB v2:) → patch → delete; IDOR 404', async () => {
    const cat = (await (await req('GET', '/settings/vpn/providers', owner.cookie, orgA)).json()).data.providers;
    expect(cat.map((p: any) => p.identifier)).toEqual(['nordvpn', 'custom']);
    expect(cat).toEqual([
      { identifier: 'nordvpn', name: 'NordVPN', regionModel: 'static', status: 'active' },
      { identifier: 'custom', name: 'Custom VPN / Proxy', regionModel: 'dynamic', status: 'active' },
    ]);

    expect((await req('PUT', '/settings/vpn/config/nordvpn', owner.cookie, orgA, {
      name: 'NordVPN Tim', credentials: { username: 'vpn-user', password: 'vpn-rahasia' },
      regions: ['us-atlanta'], enabled: true,
    })).status).toBe(200);

    const row = db.select().from(orgVpnConfigs)
      .where(and(eq(orgVpnConfigs.organizationId, orgA), eq(orgVpnConfigs.identifier, 'nordvpn')))
      .get()!;
    expect(row.credentials).toMatch(/^v2:/);
    expect(JSON.parse(await decryptSecret(row.credentials!, ENCRYPTION_KEY))).toEqual({
      username: 'vpn-user', password: 'vpn-rahasia',
    });

    const cfg = (await (await req('GET', '/settings/vpn/config', owner.cookie, orgA)).json()).data.providers;
    expect(cfg).toEqual([{
      id: row.id, identifier: 'nordvpn', version: 'v1', name: 'NordVPN Tim',
      enabled: true, hasCredentials: true, regions: ['us-atlanta'],
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    }]);
    expect(JSON.stringify(cfg)).not.toContain('vpn-rahasia');

    expect((await req('PUT', '/settings/vpn/config/nordvpn', owner.cookie, orgA, { enabled: false })).status).toBe(200);
    const row2 = db.select().from(orgVpnConfigs).where(eq(orgVpnConfigs.id, row.id)).get()!;
    expect(row2.credentials).toBe(row.credentials);
    expect(row2.enabled).toBe(false);

    expect((await req('GET', '/settings/vpn/config', other.cookie, orgB)).status).toBe(200);
    expect((await (await req('GET', '/settings/vpn/config', other.cookie, orgB)).json()).data.providers).toEqual([]);
    expect((await req('DELETE', '/settings/vpn/config/nordvpn', other.cookie, orgB)).status).toBe(404);
    expect((await req('DELETE', '/settings/vpn/config/nordvpn', owner.cookie, orgA)).status).toBe(200);
    expect((await req('POST', '/settings/vpn/config/nordvpn/test', owner.cookie, orgA)).status).toBe(404);
  });

  test('guard umum VPN: 401/CSRF/RBAC/Zod', async () => {
    await assertCommonGuards('/settings/vpn/config/custom', owner.cookie, viewer.cookie, orgA, {
      credentials: { host: 'proxy.example', port: '1080' },
    });
    expect((await req('PUT', '/settings/vpn/config/asing', owner.cookie, orgA, { enabled: true })).status).toBe(400);
  });
});

describe('Phase 4u — Content-pack config', () => {
  test('katalog 4 provider; PUT → GET tanpa secret (DB v2:) → set-active/deactivate → delete; IDOR 404', async () => {
    const cat = (await (await req('GET', '/settings/content-packs/providers', owner.cookie, orgA)).json()).data.providers;
    expect(cat.map((p: any) => p.identifier)).toEqual(['envato', 'vecteezy', 'magnific', 'adobe-stock']);

    expect((await req('PUT', '/settings/content-packs/config/envato', owner.cookie, orgA, {
      credentials: { apiKey: 'envato-rahasia' }, extraConfig: { locale: 'id' },
    })).status).toBe(200);

    const row = db.select().from(contentPackConfigs)
      .where(and(eq(contentPackConfigs.organizationId, orgA), eq(contentPackConfigs.identifier, 'envato')))
      .get()!;
    expect(row.credentials).toMatch(/^v2:/);
    expect(JSON.parse(await decryptSecret(row.credentials!, ENCRYPTION_KEY))).toEqual({ apiKey: 'envato-rahasia' });

    const cfg = (await (await req('GET', '/settings/content-packs/config', owner.cookie, orgA)).json()).data;
    expect(cfg.active).toBeNull();
    expect(cfg.providers).toHaveLength(1);
    expect(cfg.providers[0]).toMatchObject({ identifier: 'envato', version: 'v1', hasCredentials: true, isActive: false });
    expect(JSON.stringify(cfg)).not.toContain('envato-rahasia');

    expect((await req('POST', '/settings/content-packs/config/envato/set-active', owner.cookie, orgA)).status).toBe(200);
    expect(db.select({ active: organizations.activeContentPackIdentifier }).from(organizations).where(eq(organizations.id, orgA)).get()?.active).toBe('envato@v1');
    expect((await (await req('GET', '/settings/content-packs/config', owner.cookie, orgA)).json()).data.active.identifier).toBe('envato');
    expect((await req('POST', '/settings/content-packs/deactivate', owner.cookie, orgA)).status).toBe(200);
    expect(db.select({ active: organizations.activeContentPackIdentifier }).from(organizations).where(eq(organizations.id, orgA)).get()?.active).toBeNull();

    // Set-active tanpa API key → 400.
    expect((await req('PUT', '/settings/content-packs/config/vecteezy', owner.cookie, orgA, { credentials: { apiKey: '' } })).status).toBe(200);
    expect((await req('POST', '/settings/content-packs/config/vecteezy/set-active', owner.cookie, orgA)).status).toBe(400);

    expect((await req('GET', '/settings/content-packs/config', other.cookie, orgB)).status).toBe(200);
    expect((await (await req('GET', '/settings/content-packs/config', other.cookie, orgB)).json()).data.providers).toEqual([]);
    expect((await req('DELETE', '/settings/content-packs/config/envato', other.cookie, orgB)).status).toBe(404);
    // Hapus config aktif mengosongkan pointer.
    expect((await req('POST', '/settings/content-packs/config/envato/set-active', owner.cookie, orgA)).status).toBe(200);
    expect((await req('DELETE', '/settings/content-packs/config/envato', owner.cookie, orgA)).status).toBe(200);
    expect(db.select({ active: organizations.activeContentPackIdentifier }).from(organizations).where(eq(organizations.id, orgA)).get()?.active).toBeNull();
    expect((await req('POST', '/settings/content-packs/config/envato/test', owner.cookie, orgA, {})).status).toBe(404);
  });

  test('guard umum content-pack: 401/CSRF/RBAC(media-config:manage)/Zod', async () => {
    expect((await req('GET', '/settings/content-packs/config', viewer.cookie, orgA)).status).toBe(403);
    await assertCommonGuards('/settings/content-packs/config/magnific', owner.cookie, viewer.cookie, orgA, {
      credentials: { apiKey: 'k' },
    });
    expect((await req('PUT', '/settings/content-packs/config/asing', owner.cookie, orgA, {})).status).toBe(400);
  });
});
