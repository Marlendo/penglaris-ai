import { and, eq, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { authTokens, sessions, users } from '@penglaris/db';
import { hashPassword, randomToken, sha256Hex } from '../lib/crypto';

const TOKEN_TTL_MS = 20 * 60 * 1000; // auth.service.ts:389 (20 menit)
const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT = 3; // auth.controller.ts:229,309 (@Throttle limit 3 / 60s)

const GENERIC_MESSAGE = 'Jika akun memenuhi syarat, kami telah menyiapkan tautan selanjutnya.';
const INVALID_TOKEN_MESSAGE = 'Tautan atau kode tidak valid atau sudah kedaluwarsa.';

/** Rate-limit in-memory per email + IP; bukan pengganti throttler produksi. */
const attempts = new Map<string, number[]>();

function checkRateLimit(bucket: string): void {
  const now = Date.now();
  const recent = (attempts.get(bucket) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    attempts.set(bucket, recent);
    throw new AppError(429, 'RATE_LIMITED', 'Terlalu banyak permintaan. Coba lagi beberapa saat.');
  }
  recent.push(now);
  attempts.set(bucket, recent);
}

export class AuthRecoveryService {
  constructor(private readonly db: LocalDbClient) {}

  private async storeToken(userId: string, kind: 'reset_password' | 'activation', token: string): Promise<void> {
    const tokenHash = await sha256Hex(token);
    // Token lama yang belum terpakai untuk kind yang sama dicabut.
    this.db
      .update(authTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(authTokens.userId, userId),
          eq(authTokens.kind, kind),
          isNull(authTokens.usedAt),
        ),
      )
      .run();
    this.db
      .insert(authTokens)
      .values({
        id: randomToken(16),
        userId,
        kind,
        tokenHash,
        expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
      })
      .run();
  }

  /**
   * SELALU sukses generik (anti-enumerasi), termasuk email tak terdaftar.
   * Mengembalikan token HANYA ke pemanggil server-side (simulasi pengiriman
   * email) — endpoint HTTP tidak pernah mengeksposnya karena email dispatch
   * ditunda di Phase 4e.
   */
  async forgot(email: string, ip?: string): Promise<{ message: string; token?: string }> {
    const normalized = email.trim().toLowerCase();
    checkRateLimit(`email:${normalized}`);
    if (ip) checkRateLimit(`ip:${ip}`);

    const user = this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, normalized), eq(users.providerName, 'LOCAL')))
      .get();
    if (!user) return { message: GENERIC_MESSAGE };

    const token = randomToken(48);
    await this.storeToken(user.id, 'reset_password', token);
    return { message: GENERIC_MESSAGE, token };
  }

  async resetPassword(token: string, password: string): Promise<{ success: true }> {
    const tokenHash = await sha256Hex(token);
    const row = this.db
      .select()
      .from(authTokens)
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.kind, 'reset_password'),
          isNull(authTokens.usedAt),
        ),
      )
      .get();
    if (!row || row.expiresAt.getTime() < Date.now()) {
      throw new AppError(400, 'VALIDATION_ERROR', INVALID_TOKEN_MESSAGE);
    }

    const passwordHash = await hashPassword(password);
    const now = new Date();
    // Tandai terpakai lebih dulu agar use-ulang (termasuk konkuren) ditolak.
    this.db
      .update(authTokens)
      .set({ usedAt: now })
      .where(and(eq(authTokens.id, row.id), isNull(authTokens.usedAt)))
      .run();
    this.db
      .update(users)
      .set({ password: passwordHash, updatedAt: now })
      .where(eq(users.id, row.userId))
      .run();
    // Cabut semua sesi aktif setelah ganti password (auth-service.ts:145-150).
    this.db
      .update(sessions)
      .set({ revokedAt: now })
      .where(and(eq(sessions.userId, row.userId), isNull(sessions.revokedAt)))
      .run();
    return { success: true };
  }

  async resendActivation(email: string, ip?: string): Promise<{ message: string; token?: string }> {
    const normalized = email.trim().toLowerCase();
    checkRateLimit(`activation-email:${normalized}`);
    if (ip) checkRateLimit(`activation-ip:${ip}`);

    const user = this.db
      .select({ id: users.id, activated: users.activated })
      .from(users)
      .where(and(eq(users.email, normalized), eq(users.providerName, 'LOCAL')))
      .get();
    if (!user || user.activated !== false) return { message: GENERIC_MESSAGE };

    const token = randomToken(48);
    await this.storeToken(user.id, 'activation', token);
    return { message: GENERIC_MESSAGE, token };
  }

  async activate(code: string): Promise<{ activated: true }> {
    const tokenHash = await sha256Hex(code);
    const row = this.db
      .select()
      .from(authTokens)
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          eq(authTokens.kind, 'activation'),
          isNull(authTokens.usedAt),
        ),
      )
      .get();
    if (!row || row.expiresAt.getTime() < Date.now()) {
      throw new AppError(400, 'VALIDATION_ERROR', INVALID_TOKEN_MESSAGE);
    }

    const now = new Date();
    this.db
      .update(authTokens)
      .set({ usedAt: now })
      .where(and(eq(authTokens.id, row.id), isNull(authTokens.usedAt)))
      .run();
    this.db
      .update(users)
      .set({ activated: true, updatedAt: now })
      .where(eq(users.id, row.userId))
      .run();
    return { activated: true };
  }
}
