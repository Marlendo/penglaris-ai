import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  applyMigrations,
  createLocalDb,
  federationGrants,
  files,
  oauthApps,
  oauthAuthorizations,
  seedRbacCatalog,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { FEDERATION_AUDIENCE } from './services/approved-apps-service';

const JWT_SECRET = 'pm0001-phase4ab-test-jwt-secret-at-least-32-chars-long';

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;

function cookiesFrom(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((entry) => entry.split(';')[0])
    .filter((pair) => !/=$/.test(pair))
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
function authHeader(cookie: string): Record<string, string> {
  return { Authorization: `Bearer ${accessFromCookie(cookie)}` };
}
async function req(method: string, path: string, cookie: string) {
  return app.request(path, { method, headers: authHeader(cookie) });
}

let owner: Awaited<ReturnType<typeof register>>;
let other: Awaited<ReturnType<typeof register>>;
let orgA: string;
let orgB: string;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  app = createApp({ db, jwtSecret: JWT_SECRET });
  owner = await register('apps-owner@contoh.id');
  other = await register('apps-other@contoh.id');
  orgA = await createOrg(owner.cookie, 'Org Apps A');
  orgB = await createOrg(other.cookie, 'Org Apps B');

  db.insert(files)
    .values({ id: 'app-logo', organizationId: orgA, name: 'logo.png', path: 'apps/logo.png' })
    .run();
  db.insert(oauthApps)
    .values([
      {
        id: 'oauth-app-a', organizationId: orgA, name: 'Aplikasi Eksternal A',
        description: 'Integrasi pihak ketiga', redirectUrl: 'https://app.example/cb',
        clientId: 'cid-rahasia-a', clientSecret: 'csecret-rahasia-a', pictureId: 'app-logo',
      },
      {
        id: 'oauth-app-b', organizationId: orgB, name: 'Aplikasi Eksternal B',
        redirectUrl: 'https://b.example/cb', clientId: 'cid-rahasia-b', clientSecret: 'csecret-rahasia-b',
      },
    ])
    .run();
  db.insert(oauthAuthorizations)
    .values([
      {
        id: 'auth-a1', oauthAppId: 'oauth-app-a', userId: owner.userId, organizationId: orgA,
        accessToken: 'tok-rahasia-a1', refreshToken: 'ref-rahasia-a1',
        authorizationCode: 'code-rahasia-a1', codeChallenge: 'challenge-rahasia',
        scope: 'profile:read library:read', createdAt: new Date(1000),
      },
      {
        id: 'auth-a-revoked', oauthAppId: 'oauth-app-b', userId: owner.userId, organizationId: orgB,
        accessToken: 'tok-lama', scope: 'profile:read', revokedAt: new Date(2000),
      },
      {
        id: 'auth-b1', oauthAppId: 'oauth-app-b', userId: other.userId, organizationId: orgB,
        accessToken: 'tok-rahasia-b1', scope: 'orders:read',
      },
    ])
    .run();
  db.insert(federationGrants)
    .values([
      {
        id: 'fed-a1', userId: owner.userId, organizationId: orgA,
        accessToken: 'fed-tok-rahasia-a1', authorizationCode: 'fed-code-rahasia',
        nonce: 'nonce-rahasia', scope: 'profile:read templates:publish',
        redirectUri: 'https://store.example/cb', createdAt: new Date(3000),
      },
      {
        id: 'fed-a-revoked', userId: owner.userId, organizationId: orgB,
        accessToken: 'fed-tok-lama', scope: 'profile:read', redirectUri: 'https://store.example/cb',
        revokedAt: new Date(4000),
      },
      {
        id: 'fed-b1', userId: other.userId, organizationId: orgB,
        accessToken: 'fed-tok-rahasia-b1', scope: 'profile:read', redirectUri: 'https://store.example/cb',
      },
    ])
    .run();
});

afterAll(() => local.close());

describe('Phase 4ab — approved apps & federation grants (user-scoped)', () => {
  test('list user-scoped whitelist tanpa token/secret; revoke set revokedAt; orang lain 404', async () => {
    const list = (await (await req('GET', '/user/approved-apps', owner.cookie)).json()).data;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: 'auth-a1',
      oauthApp: {
        id: 'oauth-app-a', name: 'Aplikasi Eksternal A', description: 'Integrasi pihak ketiga',
        picture: { id: 'app-logo', path: 'apps/logo.png' },
      },
      scope: 'profile:read library:read',
    });
    const serialized = JSON.stringify(list);
    for (const secret of [
      'tok-rahasia-a1', 'ref-rahasia-a1', 'code-rahasia-a1', 'challenge-rahasia',
      'cid-rahasia-a', 'csecret-rahasia-a', 'tok-rahasia-b1',
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(list[0]).not.toHaveProperty('userId');
    expect(list[0]).not.toHaveProperty('organizationId');
    expect(list[0].oauthApp).not.toHaveProperty('clientId');
    expect(list[0].oauthApp).not.toHaveProperty('clientSecret');
    expect(list[0].oauthApp).not.toHaveProperty('redirectUrl');

    // User B hanya melihat grant miliknya.
    const otherList = (await (await req('GET', '/user/approved-apps', other.cookie)).json()).data;
    expect(otherList.map((a: any) => a.id)).toEqual(['auth-b1']);
    expect(JSON.stringify(otherList)).not.toContain('tok-rahasia-a1');
    expect((await req('DELETE', '/user/approved-apps/auth-a1', other.cookie)).status).toBe(404);

    // Revoke milik sendiri → revokedAt diset, baris + accessToken tetap ada (semantics lama).
    expect((await req('DELETE', '/user/approved-apps/auth-a1', owner.cookie)).status).toBe(200);
    const row = db.select().from(oauthAuthorizations)
      .where(eq(oauthAuthorizations.id, 'auth-a1')).get()!;
    expect(row.revokedAt).not.toBeNull();
    expect(row.accessToken).toBe('tok-rahasia-a1');
    expect((await (await req('GET', '/user/approved-apps', owner.cookie)).json()).data).toEqual([]);
    expect((await req('DELETE', '/user/approved-apps/auth-a1', owner.cookie)).status).toBe(404);
    expect((await req('DELETE', '/user/approved-apps/auth-a-revoked', owner.cookie)).status).toBe(404);
  });

  test('federation: list/revoke user-scoped tanpa token/nonce', async () => {
    const list = (await (await req('GET', '/user/approved-apps/federation', owner.cookie)).json()).data;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: 'fed-a1',
      client: { name: 'Penglaris Template Store', audience: FEDERATION_AUDIENCE },
      organization: { id: orgA, name: 'Org Apps A' },
      scope: 'profile:read templates:publish',
    });
    const serialized = JSON.stringify(list);
    for (const secret of ['fed-tok-rahasia-a1', 'fed-code-rahasia', 'nonce-rahasia', 'fed-tok-rahasia-b1']) {
      expect(serialized).not.toContain(secret);
    }
    expect(list[0]).not.toHaveProperty('userId');
    expect(list[0].organization).not.toHaveProperty('organizationId');

    const otherList = (await (await req('GET', '/user/approved-apps/federation', other.cookie)).json()).data;
    expect(otherList.map((g: any) => g.id)).toEqual(['fed-b1']);
    expect((await req('DELETE', '/user/approved-apps/federation/fed-a1', other.cookie)).status).toBe(404);

    expect((await req('DELETE', '/user/approved-apps/federation/fed-a1', owner.cookie)).status).toBe(200);
    expect(db.select({ revokedAt: federationGrants.revokedAt }).from(federationGrants)
      .where(eq(federationGrants.id, 'fed-a1')).get()!.revokedAt).not.toBeNull();
    expect((await (await req('GET', '/user/approved-apps/federation', owner.cookie)).json()).data).toEqual([]);
    expect((await req('DELETE', '/user/approved-apps/federation/fed-a1', owner.cookie)).status).toBe(404);
  });

  test('guard umum: 401, CSRF 403 pada revoke, identifier tidak valid 400, tanpa RBAC/billing', async () => {
    expect((await app.request('/user/approved-apps')).status).toBe(401);
    expect((await app.request('/user/approved-apps/federation')).status).toBe(401);
    expect((await app.request('/user/approved-apps/auth-b1', { method: 'DELETE' })).status).toBe(401);
    expect((await app.request('/user/approved-apps/auth-b1', {
      method: 'DELETE',
      headers: { Cookie: other.cookie },
    })).status).toBe(403);
    expect((await app.request('/user/approved-apps/federation/fed-b1', {
      method: 'DELETE',
      headers: { Cookie: other.cookie },
    })).status).toBe(403);
    expect((await req('DELETE', '/user/approved-apps/bad;id', owner.cookie)).status).toBe(400);
    expect((await req('DELETE', '/user/approved-apps/federation/bad;id', owner.cookie)).status).toBe(400);
    // Tidak ada endpoint OAuth client creation / token exchange di phase ini.
    expect((await app.request('/user/approved-apps', {
      method: 'POST', headers: { ...authHeader(owner.cookie), 'Content-Type': 'application/json' }, body: '{}',
    })).status).toBe(404);
    // Tidak ada @RequirePermission / @CheckPolicies: user berhak atas grant miliknya sendiri.
    expect((await req('GET', '/user/approved-apps', owner.cookie)).status).toBe(200);
  });
});
