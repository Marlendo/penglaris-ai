import { and, eq, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { integrations, orgProviderConfigurations } from '@penglaris/db';
import { encryptSecret } from '../lib/encryption';
import { randomToken } from '../lib/crypto';

export interface CreateIntegrationInput {
  internalId: string;
  name: string;
  providerIdentifier: string;
  type?: string;
  token: string;
  providerConfigId?: string;
  providerVersion?: string;
  disabled?: boolean;
  refreshToken?: string;
  tokenExpiration?: string;
  profile?: string;
  picture?: string;
  inBetweenSteps?: boolean;
  refreshNeeded?: boolean;
}

export interface UpdateIntegrationInput {
  name?: string;
  token?: string;
  refreshToken?: string;
  tokenExpiration?: string | null;
  profile?: string;
  picture?: string;
  disabled?: boolean;
  inBetweenSteps?: boolean;
  refreshNeeded?: boolean;
  providerConfigId?: string | null;
  providerVersion?: string;
}

type IntegrationRow = typeof integrations.$inferSelect;

/** Metadata saja: `token` dan `refreshToken` tidak pernah dikirim ke HTTP. */
function toMetadata(row: IntegrationRow) {
  return {
    id: row.id,
    internalId: row.internalId,
    organizationId: row.organizationId,
    name: row.name,
    picture: row.picture,
    providerIdentifier: row.providerIdentifier,
    type: row.type,
    disabled: row.disabled,
    tokenExpiration: row.tokenExpiration,
    profile: row.profile,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    inBetweenSteps: row.inBetweenSteps,
    refreshNeeded: row.refreshNeeded,
    postingTimes: row.postingTimes,
    // G2-A5: blob `customInstanceDetails` berisi client_secret terenkripsi;
    // ciphertext tidak boleh keluar lewat read-model (hanya boolean keberadaan).
    hasCustomInstanceDetails: Boolean(row.customInstanceDetails),
    rootInternalId: row.rootInternalId,
    additionalSettings: row.additionalSettings,
    providerConfigId: row.providerConfigId,
    providerVersion: row.providerVersion,
    hasToken: Boolean(row.token),
    hasRefreshToken: Boolean(row.refreshToken),
  };
}

export class IntegrationService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly encryptionKey?: string,
  ) {}

  private scoped(orgId: string, id: string): IntegrationRow {
    const row = this.db
      .select()
      .from(integrations)
      .where(
        and(
          eq(integrations.id, id),
          eq(integrations.organizationId, orgId),
          isNull(integrations.deletedAt),
        ),
      )
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Channel tidak ditemukan.');
    return row;
  }

  private assertProviderConfig(orgId: string, configId?: string | null): void {
    if (!configId) return;
    const config = this.db
      .select({ id: orgProviderConfigurations.id })
      .from(orgProviderConfigurations)
      .where(
        and(
          eq(orgProviderConfigurations.id, configId),
          eq(orgProviderConfigurations.organizationId, orgId),
        ),
      )
      .get();
    if (!config) {
      throw new AppError(404, 'NOT_FOUND', 'Konfigurasi channel tidak ditemukan.');
    }
  }

  async create(orgId: string, input: CreateIntegrationInput) {
    this.assertProviderConfig(orgId, input.providerConfigId);
    const encryptedToken = await encryptSecret(input.token, this.encryptionKey);
    const encryptedRefresh = input.refreshToken
      ? await encryptSecret(input.refreshToken, this.encryptionKey)
      : null;
    const id = randomToken(16);
    try {
      this.db
        .insert(integrations)
        .values({
          id,
          internalId: input.internalId,
          organizationId: orgId,
          name: input.name,
          providerIdentifier: input.providerIdentifier,
          type: input.type ?? 'social',
          token: encryptedToken,
          refreshToken: encryptedRefresh,
          providerConfigId: input.providerConfigId,
          providerVersion: input.providerVersion ?? 'v1',
          disabled: input.disabled ?? false,
          tokenExpiration: input.tokenExpiration ? new Date(input.tokenExpiration) : null,
          profile: input.profile,
          picture: input.picture,
          inBetweenSteps: input.inBetweenSteps ?? false,
          refreshNeeded: input.refreshNeeded ?? false,
        })
        .run();
    } catch {
      throw new AppError(409, 'CONFLICT', 'Channel dengan identitas ini sudah terhubung.');
    }
    return toMetadata(this.scoped(orgId, id));
  }

  list(orgId: string) {
    return this.db
      .select()
      .from(integrations)
      .where(and(eq(integrations.organizationId, orgId), isNull(integrations.deletedAt)))
      .all()
      .map(toMetadata);
  }

  get(orgId: string, id: string) {
    return toMetadata(this.scoped(orgId, id));
  }

  async patch(orgId: string, id: string, input: UpdateIntegrationInput) {
    this.scoped(orgId, id);
    if (input.providerConfigId !== undefined) {
      this.assertProviderConfig(orgId, input.providerConfigId);
    }
    const token = input.token !== undefined ? await encryptSecret(input.token, this.encryptionKey) : undefined;
    const refreshToken =
      input.refreshToken !== undefined
        ? input.refreshToken
          ? await encryptSecret(input.refreshToken, this.encryptionKey)
          : null
        : undefined;
    this.db
      .update(integrations)
      .set({
        name: input.name,
        ...(token !== undefined ? { token } : {}),
        ...(refreshToken !== undefined ? { refreshToken } : {}),
        tokenExpiration:
          input.tokenExpiration === null
            ? null
            : input.tokenExpiration
              ? new Date(input.tokenExpiration)
              : undefined,
        profile: input.profile,
        picture: input.picture,
        disabled: input.disabled,
        inBetweenSteps: input.inBetweenSteps,
        refreshNeeded: input.refreshNeeded,
        providerConfigId: input.providerConfigId,
        providerVersion: input.providerVersion,
      })
      .where(and(eq(integrations.id, id), eq(integrations.organizationId, orgId), isNull(integrations.deletedAt)))
      .run();
    return toMetadata(this.scoped(orgId, id));
  }

  /**
   * Upsert hasil OAuth callback pilot (P1-6): selalu mengenkripsi token dengan
   * `encryptSecret` (`v2:`) — dilarang insert mentah dari route/publisher.
   * Tidak menyimpan token/secret ke `additionalSettings`/`customInstanceDetails`/`profile`.
   */
  async upsertOAuthIntegration(
    orgId: string,
    input: {
      providerIdentifier: string;
      internalId: string;
      name: string;
      token: string;
      refreshToken?: string;
      tokenExpiration?: Date;
      providerConfigId: string;
      providerVersion?: string;
      picture?: string;
      profile?: string;
    },
  ): Promise<{ integration: ReturnType<typeof toMetadata>; created: boolean }> {
    const encryptedToken = await encryptSecret(input.token, this.encryptionKey);
    const encryptedRefresh = input.refreshToken
      ? await encryptSecret(input.refreshToken, this.encryptionKey)
      : null;
    const existing = this.db
      .select({ id: integrations.id })
      .from(integrations)
      .where(
        and(
          eq(integrations.organizationId, orgId),
          eq(integrations.providerIdentifier, input.providerIdentifier),
          eq(integrations.internalId, input.internalId),
          isNull(integrations.deletedAt),
        ),
      )
      .get();

    if (existing) {
      this.db
        .update(integrations)
        .set({
          name: input.name,
          token: encryptedToken,
          refreshToken: encryptedRefresh,
          tokenExpiration: input.tokenExpiration ?? null,
          providerConfigId: input.providerConfigId,
          providerVersion: input.providerVersion ?? 'v1',
          ...(input.picture ? { picture: input.picture } : {}),
          ...(input.profile ? { profile: input.profile } : {}),
          disabled: false,
          inBetweenSteps: false,
          refreshNeeded: false,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(integrations.id, existing.id),
            eq(integrations.organizationId, orgId),
            isNull(integrations.deletedAt),
          ),
        )
        .run();
      return { integration: toMetadata(this.scoped(orgId, existing.id)), created: false };
    }

    const id = randomToken(16);
    try {
      this.db
        .insert(integrations)
        .values({
          id,
          organizationId: orgId,
          providerIdentifier: input.providerIdentifier,
          internalId: input.internalId,
          name: input.name,
          type: 'social',
          token: encryptedToken,
          refreshToken: encryptedRefresh,
          tokenExpiration: input.tokenExpiration ?? null,
          providerConfigId: input.providerConfigId,
          providerVersion: input.providerVersion ?? 'v1',
          ...(input.picture ? { picture: input.picture } : {}),
          ...(input.profile ? { profile: input.profile } : {}),
          disabled: false,
          inBetweenSteps: false,
          refreshNeeded: false,
        })
        .run();
    } catch {
      throw new AppError(409, 'CONFLICT', 'Channel dengan identitas ini sudah terhubung.');
    }
    return { integration: toMetadata(this.scoped(orgId, id)), created: true };
  }

  /**
   * Writer model A G2 (G2-A5/A9, laporan §4/§5): token akun dan blob kredensial
   * dinamis dienkripsi `v2:`; `providerConfigId=null`, `tokenExpiration=null`,
   * `refreshToken=null`. Lookup/kunci unik memakai `internalId` komposit
   * `<accountId>@<hostnameKanonis>` agar dua instance tak bertabrakan.
   * Dilarang insert mentah dari route/publisher.
   */
  async upsertDynamicInstanceIntegration(
    orgId: string,
    input: {
      providerIdentifier: string;
      internalId: string;
      name: string;
      token: string;
      customInstanceDetails: string;
      picture?: string;
      profile?: string;
    },
  ): Promise<{ integration: ReturnType<typeof toMetadata>; created: boolean }> {
    const encryptedToken = await encryptSecret(input.token, this.encryptionKey);
    const encryptedBlob = await encryptSecret(input.customInstanceDetails, this.encryptionKey);
    const existing = this.db
      .select({ id: integrations.id })
      .from(integrations)
      .where(
        and(
          eq(integrations.organizationId, orgId),
          eq(integrations.providerIdentifier, input.providerIdentifier),
          eq(integrations.internalId, input.internalId),
          isNull(integrations.deletedAt),
        ),
      )
      .get();

    if (existing) {
      this.db
        .update(integrations)
        .set({
          name: input.name,
          token: encryptedToken,
          refreshToken: null,
          tokenExpiration: null,
          providerConfigId: null,
          customInstanceDetails: encryptedBlob,
          ...(input.picture ? { picture: input.picture } : {}),
          ...(input.profile ? { profile: input.profile } : {}),
          disabled: false,
          inBetweenSteps: false,
          refreshNeeded: false,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(integrations.id, existing.id),
            eq(integrations.organizationId, orgId),
            isNull(integrations.deletedAt),
          ),
        )
        .run();
      return { integration: toMetadata(this.scoped(orgId, existing.id)), created: false };
    }

    const id = randomToken(16);
    try {
      this.db
        .insert(integrations)
        .values({
          id,
          organizationId: orgId,
          providerIdentifier: input.providerIdentifier,
          internalId: input.internalId,
          name: input.name,
          type: 'social',
          token: encryptedToken,
          refreshToken: null,
          tokenExpiration: null,
          providerConfigId: null,
          customInstanceDetails: encryptedBlob,
          ...(input.picture ? { picture: input.picture } : {}),
          ...(input.profile ? { profile: input.profile } : {}),
          disabled: false,
          inBetweenSteps: false,
          refreshNeeded: false,
        })
        .run();
    } catch {
      throw new AppError(409, 'CONFLICT', 'Channel dengan identitas ini sudah terhubung.');
    }
    return { integration: toMetadata(this.scoped(orgId, id)), created: true };
  }

  /**
   * CAS rotasi pasangan token (P1-4): syarat `refreshToken` = ciphertext lama
   * yang terbaca, bukan `updatedAt` (resolusi ms bisa bertabrakan). Mengembalikan
   * false bila baris berubah di antara baca & tulis — pemanggil wajib abort.
   */
  async casRotateTokens(
    orgId: string,
    integrationId: string,
    oldRefreshCiphertext: string,
    next: { accessToken: string; refreshToken: string; expiresAt: Date },
  ): Promise<boolean> {
    const access = await encryptSecret(next.accessToken, this.encryptionKey);
    const refresh = await encryptSecret(next.refreshToken, this.encryptionKey);
    const updated = this.db
      .update(integrations)
      .set({
        token: access,
        refreshToken: refresh,
        tokenExpiration: next.expiresAt,
        refreshNeeded: false,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(integrations.id, integrationId),
          eq(integrations.organizationId, orgId),
          eq(integrations.refreshToken, oldRefreshCiphertext),
          isNull(integrations.deletedAt),
        ),
      )
      .returning({ id: integrations.id })
      .all();
    return updated.length === 1;
  }

  /** Mark `refreshNeeded=true` dengan CAS ciphertext refresh yang sama (P1-4). */
  casMarkRefreshNeeded(orgId: string, integrationId: string, oldRefreshCiphertext: string): void {
    this.db
      .update(integrations)
      .set({ refreshNeeded: true, updatedAt: new Date() })
      .where(
        and(
          eq(integrations.id, integrationId),
          eq(integrations.organizationId, orgId),
          eq(integrations.refreshToken, oldRefreshCiphertext),
          isNull(integrations.deletedAt),
        ),
      )
      .run();
  }

  /** Soft-delete mengikuti integration.repository.ts:193-204. */
  remove(orgId: string, id: string): { deleted: boolean } {
    this.scoped(orgId, id);
    this.db
      .update(integrations)
      .set({ deletedAt: new Date() })
      .where(and(eq(integrations.id, id), eq(integrations.organizationId, orgId), isNull(integrations.deletedAt)))
      .run();
    return { deleted: true };
  }
}
