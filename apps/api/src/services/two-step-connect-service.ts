import { AppError, type CacheStore } from '@penglaris/domain';
import { encryptSecret, decryptSecret } from '../lib/encryption';
import type { PinnedEgress } from '../lib/oauth2-egress';
import {
  consumeOAuth2State,
  createOAuth2State,
  resolveHostPinnedRedirectUri,
} from '../lib/oauth2-provider-spec';
import {
  consumeIntermediateState,
  newIntermediateState,
  toAssetViews,
  type TwoStepAssetView,
  type TwoStepProviderSpec,
} from '../lib/two-step-provider-spec';
import { ChannelCredentialsService } from './channel-credentials-service';
import { IntegrationService } from './integration-service';

export interface TwoStepOAuth2ServiceDeps {
  spec: TwoStepProviderSpec;
  credentials: ChannelCredentialsService;
  integrations: IntegrationService;
  /** Satu instance bersama dengan framework satu-langkah (T2). */
  cache: CacheStore;
  /** Egress terpin yang dibuat wiring produksi / harness test (T9). */
  egress: PinnedEgress;
  encryptionKey?: string;
}

/**
 * State machine OAuth2 dua-langkah cache-only (T1–T13):
 * authorize → callback (tukar code, daftar aset server-side, simpan ciphertext
 * v2: di CacheStore) → /select (delete-gate, daftar segar, bukti keanggotaan,
 * writer final tunggal). TIDAK ADA baris integrasi sebelum /select sukses.
 */
export class TwoStepOAuth2Service {
  readonly spec: TwoStepProviderSpec;
  private readonly credentials: ChannelCredentialsService;
  private readonly integrations: IntegrationService;
  private readonly cache: CacheStore;
  private readonly egress: PinnedEgress;
  private readonly encryptionKey?: string;

  constructor(deps: TwoStepOAuth2ServiceDeps) {
    this.spec = deps.spec;
    this.credentials = deps.credentials;
    this.integrations = deps.integrations;
    this.cache = deps.cache;
    this.egress = deps.egress;
    this.encryptionKey = deps.encryptionKey;
  }

  async authorize(orgId: string, userId: string, configId?: string): Promise<{ url: string }> {
    if (!configId) {
      throw new AppError(409, 'CONFLICT', 'Konfigurasi channel belum tersedia.');
    }
    // BYO per-org scoped; TIDAK memanggil getEnvClientInfo / fallback env (T11).
    const config = await this.credentials.resolveOrgOAuthConfig(orgId, configId, this.spec.identifier);
    const redirectUri = resolveHostPinnedRedirectUri(
      { callbackPath: this.spec.callbackPath }, config.redirectUri,
    );
    const { state } = await createOAuth2State(
      this.cache, this.spec, orgId, userId, config.configId,
    );
    const fbConfigId = this.spec.parseConfigId?.(config.additionalConfig) ?? null;
    const url = await this.spec.buildAuthorizeUrl({
      clientId: config.clientId,
      redirectUri,
      state,
      scope: config.scopes,
      configId: fbConfigId,
    });
    return { url };
  }

  async callback(
    orgId: string,
    userId: string,
    code: string,
    state: string,
  ): Promise<{ intermediateState: string; pages: TwoStepAssetView[] }> {
    // Gerbang pertama: OAuth state dikonsumsi SEBELUM exchange (T3).
    const stored = await consumeOAuth2State(this.cache, this.spec, orgId, userId, state);
    const config = await this.credentials.resolveOrgOAuthConfig(
      orgId, stored.providerConfigId, this.spec.identifier,
    );
    const redirectUri = resolveHostPinnedRedirectUri(
      { callbackPath: this.spec.callbackPath }, config.redirectUri,
    );

    let accessToken: string;
    let records: Awaited<ReturnType<TwoStepProviderSpec['listAssets']>>;
    try {
      const exchanged = await this.spec.exchangeUserToken({
        egress: this.egress,
        clientId: config.clientId,
        clientSecret: config.clientSecret,
        redirectUri,
        code,
        configId: this.spec.parseConfigId?.(config.additionalConfig) ?? null,
      });
      accessToken = exchanged.accessToken;
      // Daftar tampilan & verifikasi keberadaan aset diambil server-side dengan
      // token var lokal; bila kosong/gagal, token dibuang tanpa state tersimpan.
      records = await this.spec.listAssets({ egress: this.egress, token: accessToken });
    } catch {
      throw new AppError(502, 'INTERNAL_ERROR', this.spec.errorText);
    }
    if (records.length === 0) {
      throw new AppError(502, 'INTERNAL_ERROR', this.spec.errorText);
    }

    const tokenCiphertext = await encryptSecret(accessToken, this.encryptionKey);
    const intermediateState = newIntermediateState();
    await this.cache.set(
      `${this.spec.intermediateKeyPrefix}${intermediateState}`,
      {
        orgId,
        userId,
        providerConfigId: config.configId,
        identifier: this.spec.identifier,
        tokenCiphertext,
        createdAt: Date.now(),
      },
      this.spec.intermediateTtlSeconds,
    );
    return { intermediateState, pages: toAssetViews(records) };
  }

  async select(
    orgId: string,
    userId: string,
    state: string,
    assetId: string,
  ): Promise<Awaited<ReturnType<IntegrationService['upsertOAuthIntegration']>>> {
    // Gerbang kedua: delete-return SEBELUM dekripsi/pemakaian token (T3).
    const intermediate = await consumeIntermediateState(
      this.cache, this.spec, orgId, userId, state,
    );
    let userToken: string;
    let records: Awaited<ReturnType<TwoStepProviderSpec['listAssets']>>;
    try {
      userToken = await decryptSecret(intermediate.tokenCiphertext, this.encryptionKey);
      if (!userToken || userToken.length > 4096) {
        throw new Error('invalid intermediate token');
      }
      // Bukti keanggotaan selalu segar dari provider pada sesi ini (T5).
      records = await this.spec.listAssets({ egress: this.egress, token: userToken });
    } catch {
      throw new AppError(400, 'VALIDATION_ERROR', this.spec.errorText);
    }
    const record = records.find((r) => r.id === assetId);
    if (!record) {
      throw new AppError(400, 'VALIDATION_ERROR', this.spec.errorText);
    }
    const finalToken = this.spec.tokenMode === 'exchange' ? record.finalToken : userToken;
    const result = await this.integrations.upsertOAuthIntegration(orgId, {
      providerIdentifier: this.spec.identifier,
      internalId: assetId,
      name: record.name,
      token: finalToken,
      providerConfigId: intermediate.providerConfigId,
      ...(record.picture ? { picture: record.picture } : {}),
      ...(record.username ? { profile: record.username } : {}),
    });
    return result;
  }
}
