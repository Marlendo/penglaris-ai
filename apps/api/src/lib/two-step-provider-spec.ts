import { AppError, type CacheStore } from '@penglaris/domain';
import { randomToken } from './crypto';
import type { PinnedEgress } from './oauth2-egress';
import type { OAuth2StateContract } from './oauth2-provider-spec';

/**
 * Kontrak generik framework OAuth2 dua-langkah cache-only (security
 * `plan/security_0001_two-step-facebook.md` T1–T13):
 * - callback menukar code → user token sementara, mengambil daftar aset
 *   server-side, lalu menyimpan HANYA ciphertext `v2:` di CacheStore;
 * - `/select` mengonsumsi intermediate state (delete-gate sebelum dekripsi),
 *   mengambil daftar segar, membuktikan keanggotaan aset, lalu menanam token
 *   final yang diekstrak server via writer existing.
 * Bagian yang Facebook-spesifik (tukar user→page token, `config_id`, paginasi
 * cursor `after`, id numerik) berada di spec provider, bukan di sini (T13).
 */
export interface TwoStepAssetRecord {
  /** id tervalidasi pola provider (FB: /^[0-9]{1,32}$/). */
  readonly id: string;
  readonly name: string;
  readonly picture?: string;
  readonly username?: string;
  /** Satu-satunya sumber token final (FB: dari record me/accounts). */
  readonly finalToken: string;
}

/** Whitelist tampilan ke FE — TIDAK PERNAH mengandung token apa pun (T6). */
export interface TwoStepAssetView {
  readonly id: string;
  readonly name: string;
  readonly picture?: string;
}

export interface TwoStepIntermediateState {
  orgId: string;
  userId: string;
  providerConfigId: string;
  identifier: string;
  /** Hasil encryptSecret(userToken) dengan awalan v2: — T2. */
  tokenCiphertext: string;
  createdAt: number;
}

export interface TwoStepExchangeInput {
  egress: PinnedEgress;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
  configId?: string | null;
}

export interface TwoStepProviderSpec extends OAuth2StateContract {
  readonly identifier: string;
  readonly displayName: string;
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  readonly callbackPath: string;
  readonly scopes: readonly string[];
  readonly scopeSeparator: string;
  readonly configIdParam?: string;
  readonly intermediateTtlSeconds: number;
  readonly intermediateKeyPrefix: string;
  readonly authResponseMaxBytes: number;
  readonly assetResponseMaxBytes: number;
  readonly publishResponseMaxBytes: number;
  /** Pola id aset — divalidasi Zod di `/select` & record server (T4/T5). */
  readonly assetIdPattern: RegExp;
  /** exchange = token final dari record server; passthrough = token sesi. */
  readonly tokenMode: 'exchange' | 'passthrough';
  readonly errorText: string;
  /** FB-spesifik: config_id dari additionalConfig (FBfB) atau null (scope klasik). */
  parseConfigId?(additionalConfig: Record<string, unknown> | undefined): string | null;
  buildAuthorizeUrl(input: {
    clientId: string;
    redirectUri: string;
    state: string;
    scope?: string | null;
    configId?: string | null;
  }): Promise<string>;
  exchangeUserToken(input: TwoStepExchangeInput): Promise<{ accessToken: string }>;
  listAssets(input: { egress: PinnedEgress; token: string }): Promise<TwoStepAssetRecord[]>;
}

/** Whitelist record menjadi tampilan FE tanpa token (T6). */
export function toAssetViews(records: readonly TwoStepAssetRecord[]): TwoStepAssetView[] {
  return records.map((r) => ({
    id: r.id,
    name: r.name,
    ...(r.picture ? { picture: r.picture } : {}),
  }));
}

/**
 * Gerbang kedua (T3): format sudah divalidasi Zod → ikat org+user+identifier,
 * lalu `cache.delete()` adalah gerbang SEBELUM dekripsi/pemakaian token.
 * Gagal setelah gerbang = state mati (fail-closed).
 */
export async function consumeIntermediateState(
  cache: CacheStore,
  spec: TwoStepProviderSpec,
  orgId: string,
  userId: string,
  state: string,
): Promise<TwoStepIntermediateState> {
  if (!/^[a-f0-9]{32}$/.test(state)) {
    throw new AppError(400, 'VALIDATION_ERROR', spec.errorText);
  }
  const key = `${spec.intermediateKeyPrefix}${state}`;
  const stored = await cache.get<TwoStepIntermediateState>(key);
  if (
    !stored || typeof stored.orgId !== 'string' || typeof stored.userId !== 'string' ||
    typeof stored.tokenCiphertext !== 'string' || !stored.tokenCiphertext.startsWith('v2:')
  ) {
    throw new AppError(400, 'VALIDATION_ERROR', spec.errorText);
  }
  if (stored.orgId !== orgId || stored.userId !== userId || stored.identifier !== spec.identifier) {
    throw new AppError(403, 'FORBIDDEN', 'State OAuth tidak cocok dengan sesi ini.');
  }
  if (!(await cache.delete(key))) {
    throw new AppError(400, 'VALIDATION_ERROR', spec.errorText);
  }
  return stored;
}

/** Capability handle baru (CSPRNG 128-bit), bukan turunan OAuth state (T2). */
export function newIntermediateState(): string {
  return randomToken(16);
}
