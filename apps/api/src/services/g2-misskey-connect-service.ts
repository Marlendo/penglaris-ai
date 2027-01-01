import { AppError, type CacheStore } from '@penglaris/domain';
import { randomToken } from '../lib/crypto';
import { createG2InstanceEgress, g2InvalidRequest, type G2EgressDeps } from '../lib/g2-egress';
import { assertG2CanonicalHost, normalizeG2InstanceHost } from '../lib/g2-instance-host';
import {
  G2_MISSKEY_ACCOUNT_ID_PATTERN,
  G2_MISSKEY_APP_NAME,
  G2_MISSKEY_AUTH_RESPONSE_MAX_BYTES,
  G2_MISSKEY_CHECK_PATH_PATTERN,
  G2_MISSKEY_META_VERSION_MAX_CHARS,
  G2_MISSKEY_PATHS,
  G2_MISSKEY_SCOPES,
  G2_MISSKEY_STATE_KEY_PREFIX,
  G2_MISSKEY_STATE_TTL_SECONDS,
  G2_MISSKEY_TOKEN_MAX_CHARS,
  isG2MisskeyIdentifier,
  type G2MisskeyIdentifier,
} from '../lib/g2-misskey';
import { resolveHostPinnedRedirectUri, type HostPinnedOAuthProviderSpec } from '../lib/oauth2-provider-spec';
import { IntegrationService } from './integration-service';

interface G2MisskeyState {
  orgId: string;
  userId: string;
  identifier: G2MisskeyIdentifier;
  hostnameKanonis: string;
  createdAt: number;
}

const AUTH_FAILED = 'Autentikasi instance tidak berhasil. Silakan coba lagi.';

function callbackSpec(identifier: G2MisskeyIdentifier): HostPinnedOAuthProviderSpec {
  return { callbackPath: `/integrations/social/${identifier}` } as HostPinnedOAuthProviderSpec;
}

/**
 * Connect Misskey-API G2b (A1–A7/A9/A13; misskey-base.ts:139-164,189-260):
 * - POST authorize: probe `POST /api/meta {detail:false}` ke host G2-H,
 *   hanya `version` string ≤64 dibaca (boolean keputusan);
 * - MiAuth session = state CSPRNG 128-bit tersimpan di CacheStore bersama TTL 3600
 *   terikat org+user+identifier+hostname, delete-gate sebelum check (A6);
 * - callback mewajibkan `code === state === state tersimpan` (A13) sebelum
 *   POST `/api/miauth/<state>/check` body `{}` lewat egress no-follow;
 * - model A: blob `{instanceUrl}` terenkripsi v2:, tanpa config org/env.
 */
export class G2MisskeyConnectService {
  private readonly cache: CacheStore;
  private readonly integrations: IntegrationService;
  private readonly egress: ReturnType<typeof createG2InstanceEgress>;

  constructor(deps: G2EgressDeps & { cache: CacheStore; integrations: IntegrationService }) {
    this.cache = deps.cache;
    this.integrations = deps.integrations;
    this.egress = createG2InstanceEgress(
      'g2-misskey',
      [G2_MISSKEY_PATHS.meta],
      deps,
      [G2_MISSKEY_CHECK_PATH_PATTERN],
    );
  }

  async authorize(
    orgId: string,
    userId: string,
    identifier: G2MisskeyIdentifier,
    instanceInput: string,
  ): Promise<{ url: string }> {
    if (!isG2MisskeyIdentifier(identifier)) throw g2InvalidRequest();
    const hostname = normalizeG2InstanceHost(instanceInput);
    const redirectUri = resolveHostPinnedRedirectUri(callbackSpec(identifier), undefined);

    let meta: unknown;
    try {
      meta = await this.egress.jsonFetch<unknown>(hostname, G2_MISSKEY_PATHS.meta, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ detail: false }),
        maxBytes: G2_MISSKEY_AUTH_RESPONSE_MAX_BYTES,
      });
    } catch {
      throw new AppError(502, 'INTERNAL_ERROR', AUTH_FAILED);
    }
    const version = meta && typeof meta === 'object'
      ? (meta as Record<string, unknown>).version
      : undefined;
    if (
      typeof version !== 'string' || !version.trim() ||
      version.length > G2_MISSKEY_META_VERSION_MAX_CHARS
    ) {
      throw new AppError(502, 'INTERNAL_ERROR', AUTH_FAILED);
    }

    const state = randomToken(16);
    const stored: G2MisskeyState = {
      orgId, userId, identifier, hostnameKanonis: hostname, createdAt: Date.now(),
    };
    await this.cache.set(`${G2_MISSKEY_STATE_KEY_PREFIX}${state}`, stored, G2_MISSKEY_STATE_TTL_SECONDS);

    const params = new URLSearchParams();
    params.set('name', G2_MISSKEY_APP_NAME);
    params.set('callback', redirectUri);
    params.set('permission', G2_MISSKEY_SCOPES.join(','));
    return { url: `https://${hostname}/miauth/${state}?${params.toString()}` };
  }

  async callback(
    orgId: string,
    userId: string,
    identifier: G2MisskeyIdentifier,
    code: string,
    state: string,
  ) {
    if (!isG2MisskeyIdentifier(identifier)) throw g2InvalidRequest();
    // A13: MiAuth mengembalikan ?session=<uuid>; FE memetakannya ke {state, code}
    // sehingga keduanya wajib identik dengan state tersimpan sebelum check.
    if (!/^[a-f0-9]{32}$/.test(state) || code !== state) throw g2InvalidRequest();
    const key = `${G2_MISSKEY_STATE_KEY_PREFIX}${state}`;
    const stored = await this.cache.get<G2MisskeyState>(key);
    if (!stored || typeof stored.orgId !== 'string' || typeof stored.userId !== 'string') {
      throw g2InvalidRequest();
    }
    if (stored.orgId !== orgId || stored.userId !== userId || stored.identifier !== identifier) {
      throw new AppError(403, 'FORBIDDEN', 'State OAuth tidak cocok dengan sesi ini.');
    }
    if (!(await this.cache.delete(key))) throw g2InvalidRequest();

    let hostname: string;
    try {
      hostname = assertG2CanonicalHost(stored.hostnameKanonis);
    } catch {
      throw g2InvalidRequest();
    }

    let data: unknown;
    try {
      data = await this.egress.jsonFetch<unknown>(hostname, `/api/miauth/${state}/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        maxBytes: G2_MISSKEY_AUTH_RESPONSE_MAX_BYTES,
      });
    } catch {
      throw new AppError(502, 'INTERNAL_ERROR', AUTH_FAILED);
    }
    const payload = data && typeof data === 'object' ? data as Record<string, unknown> : {};
    const token = payload.token;
    const user = payload.user && typeof payload.user === 'object'
      ? payload.user as Record<string, unknown>
      : {};
    if (
      payload.ok !== true ||
      typeof token !== 'string' || !token.trim() || token.length > G2_MISSKEY_TOKEN_MAX_CHARS ||
      typeof user.id !== 'string' || !G2_MISSKEY_ACCOUNT_ID_PATTERN.test(user.id)
    ) {
      throw new AppError(502, 'INTERNAL_ERROR', AUTH_FAILED);
    }

    const name = typeof user.name === 'string' && user.name.trim()
      ? user.name.trim().slice(0, 128)
      : typeof user.username === 'string' && user.username.trim()
        ? user.username.trim().slice(0, 128)
        : user.id;
    const profile = typeof user.username === 'string' ? user.username.slice(0, 128) : undefined;
    const picture = typeof user.avatarUrl === 'string' && user.avatarUrl.startsWith('https://')
      ? user.avatarUrl.slice(0, 2048)
      : undefined;

    // Model A Misskey: blob tepat {instanceUrl} (tanpa client_id/secret — MiAuth tanpa registrasi).
    const result = await this.integrations.upsertDynamicInstanceIntegration(orgId, {
      providerIdentifier: identifier,
      internalId: `${user.id}@${hostname}`,
      name,
      token,
      customInstanceDetails: JSON.stringify({ instanceUrl: hostname }),
      ...(picture ? { picture } : {}),
      ...(profile ? { profile } : {}),
    });
    return result;
  }
}
