import { and, desc, eq, gt, isNull, lt, or } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { apiKeys } from '@penglaris/db';
import { sha256Hex } from '../lib/crypto';

const KEY_PREFIX = 'pm_live_';
const RANDOM_BYTES = 32;
const TOUCH_THROTTLE_MS = 60_000;

type ApiKeyRow = typeof apiKeys.$inferSelect;

/** CSPRNG Web Standards, base64url 43 char (bentuk pm_live_<random> seperti legacy). */
function generateRawKey(): { plaintext: string; prefix: string } {
  const bytes = crypto.getRandomValues(new Uint8Array(RANDOM_BYTES));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const random = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const plaintext = KEY_PREFIX + random;
  return { plaintext, prefix: `${KEY_PREFIX}${random.slice(0, 4)}` };
}

function statusOf(row: ApiKeyRow): 'active' | 'expired' | 'revoked' {
  if (row.revokedAt) return 'revoked';
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return 'expired';
  return 'active';
}

/** Metadata saja: `hashedKey` TIDAK PERNAH dikembalikan ke HTTP. */
function toMetadata(row: ApiKeyRow) {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    status: statusOf(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
  };
}

export interface VerifiedApiKey {
  id: string;
  organizationId: string;
  userId: string;
  name: string;
  prefix: string;
}

export class ApiKeyService {
  constructor(private readonly db: LocalDbClient) {}

  private scoped(id: string, userId: string, orgId: string): ApiKeyRow {
    const row = this.db
      .select()
      .from(apiKeys)
      .where(
        and(
          eq(apiKeys.id, id),
          eq(apiKeys.userId, userId),
          eq(apiKeys.organizationId, orgId),
        ),
      )
      .get();
    if (!row) {
      throw new AppError(404, 'NOT_FOUND', 'Kunci API tidak ditemukan.');
    }
    return row;
  }

  /** Key mentah dikembalikan HANYA sekali di sini; DB hanya menyimpan SHA-256 + prefix. */
  async createKey(
    userId: string,
    orgId: string,
    name: string,
    expiresAt?: string | null,
  ) {
    const expiresAtDate = expiresAt ? new Date(expiresAt) : null;
    if (expiresAtDate && expiresAtDate.getTime() <= Date.now()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Tanggal kedaluwarsa harus di masa depan.');
    }
    const { plaintext, prefix } = generateRawKey();
    const hashedKey = await sha256Hex(plaintext);
    this.db
      .insert(apiKeys)
      .values({
        id: crypto.randomUUID(),
        organizationId: orgId,
        userId,
        name,
        hashedKey,
        prefix,
        expiresAt: expiresAtDate,
      })
      .run();
    return {
      plaintext,
      prefix,
      name,
      expiresAt: expiresAtDate?.toISOString() ?? null,
    };
  }

  /** Legacy listForUserOrg: scoped ke (userId, organizationId). */
  listKeys(userId: string, orgId: string) {
    return this.db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.userId, userId), eq(apiKeys.organizationId, orgId)))
      .orderBy(desc(apiKeys.createdAt))
      .all()
      .map(toMetadata);
  }

  revokeKey(id: string, userId: string, orgId: string) {
    const row = this.scoped(id, userId, orgId);
    if (row.revokedAt) return toMetadata(row);
    this.db
      .update(apiKeys)
      .set({ revokedAt: new Date(), updatedAt: new Date() })
      .where(eq(apiKeys.id, row.id))
      .run();
    return toMetadata(this.scoped(id, userId, orgId));
  }

  async rotateKey(
    id: string,
    userId: string,
    orgId: string,
    name?: string,
    expiresAt?: string | null,
  ) {
    const old = this.scoped(id, userId, orgId);
    this.revokeKey(id, userId, orgId);
    return this.createKey(userId, orgId, name ?? old.name, expiresAt ?? null);
  }

  /** Verifikasi internal server-side; TIDAK dipasang sebagai auth middleware publik. */
  async verifyApiKey(raw: string): Promise<VerifiedApiKey | null> {
    if (!raw.startsWith(KEY_PREFIX) || raw.length > 128) return null;
    const hashedKey = await sha256Hex(raw);
    const now = new Date();
    const row = this.db
      .select()
      .from(apiKeys)
      .where(
        and(
          eq(apiKeys.hashedKey, hashedKey),
          isNull(apiKeys.revokedAt),
          or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now)),
        ),
      )
      .get();
    if (!row) return null;

    // Throttle writes agar pemakaian sibuk tidak menulis setiap request (legacy:60s).
    const threshold = new Date(Date.now() - TOUCH_THROTTLE_MS);
    this.db
      .update(apiKeys)
      .set({ lastUsedAt: now })
      .where(
        and(
          eq(apiKeys.id, row.id),
          eq(apiKeys.organizationId, row.organizationId),
          or(isNull(apiKeys.lastUsedAt), lt(apiKeys.lastUsedAt, threshold)),
        ),
      )
      .run();

    return {
      id: row.id,
      organizationId: row.organizationId,
      userId: row.userId,
      name: row.name,
      prefix: row.prefix,
    };
  }
}
