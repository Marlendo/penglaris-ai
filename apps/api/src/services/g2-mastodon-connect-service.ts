import { AppError, type CacheStore } from '@penglaris/domain';
import { randomToken } from '../lib/crypto';
import { createG2InstanceEgress, g2InvalidRequest, type G2EgressDeps } from '../lib/g2-egress';
import { assertG2CanonicalHost, normalizeG2InstanceHost } from '../lib/g2-instance-host';
import {
  G2_MASTODON_ACCOUNT_ID_PATTERN,
  G2_MASTODON_APP_NAME,
  G2_MASTODON_AUTH_RESPONSE_MAX_BYTES,
  G2_MASTODON_CLIENT_MAX_CHARS,
  G2_MASTODON_PATHS,
  G2_MASTODON_SCOPE_FORM,
  G2_MASTODON_SCOPE_QUERY,
  G2_MASTODON_STATE_KEY_PREFIX,
  G2_MASTODON_STATE_TTL_SECONDS,
  G2_MASTODON_TOKEN_MAX_CHARS,
  isG2MastodonIdentifier,
  type G2MastodonIdentifier,
} from '../lib/g2-mastodon';
import { resolveHostPinnedRedirectUri } from '../lib/oauth2-provider-spec';
import type { HostPinnedOAuthProviderSpec } from '../lib/oauth2-provider-spec';
import { IntegrationService } from './integration-service';

interface G2State {
  orgId: string;
  userId: string;
  identifier: G2MastodonIdentifier;
  hostnameKanonis: string;
  clientId: string;
  clientSecret: string;
  createdAt: number;
}

const AUTH_FAILED = 'Autentikasi instance tidak berhasil. Silakan coba lagi.';

/** Callback path per identifier — operator origin + suffix, tanpa input user. */
function callbackSpec(identifier: G2MastodonIdentifier): HostPinnedOAuthProviderSpec {
  return { callbackPath: `/integrations/social/${identifier}` } as HostPinnedOAuthProviderSpec;
}

function whitelistClient(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > G2_MASTODON_CLIENT_MAX_CHARS) {
    throw new Error('invalid client credentials');
  }
  return value;
}

/**
 * Connect Mastodon-API G2a (A4/A6/A7/A9; laporan §3.2–3.4):
 * - POST authorize memicu registrasi dinamis `POST {origin}/api/v1/apps`;
 * - state terikat org+user+identifier+hostname+client di CacheStore bersama TTL 3600,
 *   delete-gate atomik sebelum exchange;
 * - endpoint konstan, respons registrasi/exchange di-whitelist, verify wajib 2xx;
 * - model A: writer `upsertDynamicInstanceIntegration` menyimpan token + blob v2:,
 *   `providerConfigId=null`, tanpa config org/env sama sekali.
 */
export class G2MastodonConnectService {
  private readonly egress: ReturnType<typeof createG2InstanceEgress>;

  constructor(
    deps: G2EgressDeps & {
      cache: CacheStore;
      integrations: IntegrationService;
    },
  ) {
    this.cache = deps.cache;
    this.integrations = deps.integrations;
    this.egress = createG2InstanceEgress('g2-mastodon', Object.values(G2_MASTODON_PATHS), deps);
  }

  private readonly cache: CacheStore;
  private readonly integrations: IntegrationService;

  async authorize(
    orgId: string,
    userId: string,
    identifier: G2MastodonIdentifier,
    instanceInput: string,
  ): Promise<{ url: string }> {
    if (!isG2MastodonIdentifier(identifier)) throw g2InvalidRequest();
    const hostname = normalizeG2InstanceHost(instanceInput);
    const origin = `https://${hostname}`;
    const redirectUri = resolveHostPinnedRedirectUri(callbackSpec(identifier), undefined);
    const website = new URL(redirectUri).origin;

    let registered: unknown;
    try {
      registered = await this.egress.jsonFetch<unknown>(hostname, G2_MASTODON_PATHS.apps, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_name: G2_MASTODON_APP_NAME,
          redirect_uris: redirectUri,
          scopes: G2_MASTODON_SCOPE_FORM,
          website,
        }),
        maxBytes: G2_MASTODON_AUTH_RESPONSE_MAX_BYTES,
      });
    } catch {
      throw new AppError(502, 'INTERNAL_ERROR', AUTH_FAILED);
    }
    // Whitelist ketat: hanya client_id/client_secret ≤256; field lain diabaikan total.
    const data = registered && typeof registered === 'object' ? registered as Record<string, unknown> : {};
    let clientId: string;
    let clientSecret: string;
    try {
      clientId = whitelistClient(data.client_id);
      clientSecret = whitelistClient(data.client_secret);
    } catch {
      throw new AppError(502, 'INTERNAL_ERROR', AUTH_FAILED);
    }

    const state = randomToken(16);
    const stored: G2State = {
      orgId, userId, identifier, hostnameKanonis: hostname,
      clientId, clientSecret, createdAt: Date.now(),
    };
    await this.cache.set(`${G2_MASTODON_STATE_KEY_PREFIX}${state}`, stored, G2_MASTODON_STATE_TTL_SECONDS);
    const params = new URLSearchParams();
    params.set('client_id', clientId);
    params.set('response_type', 'code');
    params.set('redirect_uri', redirectUri);
    params.set('scope', G2_MASTODON_SCOPE_QUERY);
    params.set('state', state);
    return { url: `${origin}${G2_MASTODON_PATHS.authorize}?${params.toString()}` };
  }

  async callback(
    orgId: string,
    userId: string,
    identifier: G2MastodonIdentifier,
    code: string,
    state: string,
  ) {
    if (!isG2MastodonIdentifier(identifier)) throw g2InvalidRequest();
    if (!/^[a-f0-9]{32,128}$/.test(state)) throw g2InvalidRequest();
    const key = `${G2_MASTODON_STATE_KEY_PREFIX}${state}`;
    const stored = await this.cache.get<G2State>(key);
    if (!stored || typeof stored.orgId !== 'string' || typeof stored.userId !== 'string') {
      throw g2InvalidRequest();
    }
    if (stored.orgId !== orgId || stored.userId !== userId || stored.identifier !== identifier) {
      throw new AppError(403, 'FORBIDDEN', 'State OAuth tidak cocok dengan sesi ini.');
    }
    // delete-gate atomik SEBELUM exchange apa pun (A6).
    if (!(await this.cache.delete(key))) throw g2InvalidRequest();

    let hostname: string;
    let clientId: string;
    let clientSecret: string;
    try {
      hostname = assertG2CanonicalHost(stored.hostnameKanonis);
      clientId = whitelistClient(stored.clientId);
      clientSecret = whitelistClient(stored.clientSecret);
    } catch {
      throw g2InvalidRequest();
    }
    const redirectUri = resolveHostPinnedRedirectUri(callbackSpec(identifier), undefined);

    let exchange: unknown;
    let verified: unknown;
    try {
      exchange = await this.egress.jsonFetch<unknown>(hostname, G2_MASTODON_PATHS.token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: redirectUri,
          scope: G2_MASTODON_SCOPE_FORM,
        }).toString(),
        maxBytes: G2_MASTODON_AUTH_RESPONSE_MAX_BYTES,
      });
      const token = exchange && typeof exchange === 'object'
        ? (exchange as Record<string, unknown>).access_token
        : undefined;
      if (typeof token !== 'string' || !token.trim() || token.length > G2_MASTODON_TOKEN_MAX_CHARS) {
        throw new AppError(502, 'INTERNAL_ERROR', AUTH_FAILED);
      }
      verified = await this.egress.jsonFetch<unknown>(hostname, G2_MASTODON_PATHS.verify, {
        headers: { Authorization: `Bearer ${token}` },
        maxBytes: G2_MASTODON_AUTH_RESPONSE_MAX_BYTES,
      });
    } catch {
      throw new AppError(502, 'INTERNAL_ERROR', AUTH_FAILED);
    }

    const account = verified && typeof verified === 'object' ? verified as Record<string, unknown> : {};
    if (typeof account.id !== 'string' || !G2_MASTODON_ACCOUNT_ID_PATTERN.test(account.id)) {
      throw new AppError(502, 'INTERNAL_ERROR', AUTH_FAILED);
    }
    const accessToken = (exchange as Record<string, unknown>).access_token as string;
    const name = typeof account.display_name === 'string' && account.display_name.trim()
      ? account.display_name.trim().slice(0, 128)
      : typeof account.acct === 'string' && account.acct.trim()
        ? account.acct.trim().slice(0, 128)
        : `${account.id}@${hostname}`;
    const profile = typeof account.username === 'string' ? account.username.slice(0, 128) : undefined;
    const picture = typeof account.avatar === 'string' && account.avatar.startsWith('https://')
      ? account.avatar.slice(0, 2048)
      : undefined;

    // Model A: blob tepat {instanceUrl, client_id, client_secret} terenkripsi v2:.
    const blob = JSON.stringify({
      instanceUrl: hostname,
      client_id: clientId,
      client_secret: clientSecret,
    });
    const result = await this.integrations.upsertDynamicInstanceIntegration(orgId, {
      providerIdentifier: identifier,
      internalId: `${account.id}@${hostname}`,
      name,
      token: accessToken,
      customInstanceDetails: blob,
      ...(picture ? { picture } : {}),
      ...(profile ? { profile } : {}),
    });
    return result;
  }
}
