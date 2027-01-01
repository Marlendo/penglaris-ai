import { and, eq, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { sessions, userOrganizations, userProfiles, users } from '@penglaris/db';
import { getJwtSecret } from '../lib/config';
import { hashPassword, randomToken, sha256Hex, verifyPassword } from '../lib/crypto';
import { signAccessToken } from '../lib/jwt';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class AuthService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly jwtSecret?: string,
  ) {}

  private secret(): string {
    return getJwtSecret(this.jwtSecret);
  }

  private async issueTokens(userId: string, email: string, isSuperAdmin: boolean): Promise<IssuedTokens> {
    const refreshToken = randomToken(64);
    const tokenHash = await sha256Hex(refreshToken);
    this.db
      .insert(sessions)
      .values({
        id: randomToken(16),
        userId,
        tokenHash,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      })
      .run();
    return {
      accessToken: await signAccessToken({ id: userId, email, isSuperAdmin }, this.secret()),
      refreshToken,
      csrfToken: randomToken(32),
    };
  }

  async register(input: { email: string; password: string; name?: string }) {
    const email = input.email.trim().toLowerCase();
    const existing = this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, email), eq(users.providerName, 'LOCAL')))
      .get();
    if (existing) {
      throw new AppError(409, 'CONFLICT', 'Akun dengan alamat email ini sudah terdaftar.');
    }

    const passwordHash = await hashPassword(input.password);
    const id = randomToken(16);
    this.db
      .insert(users)
      .values({ id, email, password: passwordHash, providerName: 'LOCAL' })
      .run();
    if (input.name) {
      this.db.insert(userProfiles).values({ id: randomToken(16), userId: id, name: input.name }).run();
    }

    const tokens = await this.issueTokens(id, email, false);
    return { user: { id, email, isSuperAdmin: false }, tokens };
  }

  async login(input: { email: string; password: string }) {
    const email = input.email.trim().toLowerCase();
    const user = this.db
      .select()
      .from(users)
      .where(and(eq(users.email, email), eq(users.providerName, 'LOCAL')))
      .get();
    // Pesan seragam untuk email tak ditemukan maupun kata sandi salah.
    if (!user?.password || !(await verifyPassword(input.password, user.password))) {
      throw new AppError(401, 'UNAUTHORIZED', 'Email atau kata sandi tidak sesuai.');
    }

    const tokens = await this.issueTokens(user.id, user.email, user.isSuperAdmin);
    return { user: { id: user.id, email: user.email, isSuperAdmin: user.isSuperAdmin }, tokens };
  }

  async refresh(refreshToken: string) {
    const tokenHash = await sha256Hex(refreshToken);
    const active = this.db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash)).get();

    if (!active) {
      // Reuse token yang sudah dirotasi → revoke sesi hidup terkait (auth.service.ts:539-550).
      const rotated = this.db
        .select()
        .from(sessions)
        .where(eq(sessions.previousTokenHash, tokenHash))
        .get();
      if (rotated && !rotated.revokedAt) {
        this.db
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(eq(sessions.id, rotated.id))
          .run();
        throw new AppError(401, 'UNAUTHORIZED', 'Sesi berakhir karena token dipakai ulang. Silakan masuk lagi.');
      }
      throw new AppError(401, 'UNAUTHORIZED', 'Sesi tidak valid. Silakan masuk lagi.');
    }

    if (active.revokedAt) {
      throw new AppError(401, 'UNAUTHORIZED', 'Sesi sudah berakhir. Silakan masuk lagi.');
    }
    if (active.expiresAt < new Date()) {
      this.db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, active.id)).run();
      throw new AppError(401, 'UNAUTHORIZED', 'Sesi sudah kedaluwarsa. Silakan masuk lagi.');
    }

    const user = this.db.select().from(users).where(eq(users.id, active.userId)).get();
    if (!user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Sesi tidak valid. Silakan masuk lagi.');
    }

    const newRefreshToken = randomToken(64);
    const newHash = await sha256Hex(newRefreshToken);
    this.db
      .update(sessions)
      .set({ tokenHash: newHash, previousTokenHash: tokenHash, lastUsedAt: new Date() })
      .where(and(eq(sessions.id, active.id), eq(sessions.tokenHash, tokenHash)))
      .run();

    return {
      user: { id: user.id, email: user.email, isSuperAdmin: user.isSuperAdmin },
      tokens: {
        accessToken: await signAccessToken(
          { id: user.id, email: user.email, isSuperAdmin: user.isSuperAdmin },
          this.secret(),
        ),
        refreshToken: newRefreshToken,
        csrfToken: randomToken(32),
      },
    };
  }

  async logout(refreshToken?: string): Promise<void> {
    if (!refreshToken) return;
    const tokenHash = await sha256Hex(refreshToken);
    this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)))
      .run();
  }

  me(userId: string) {
    const user = this.db.select().from(users).where(eq(users.id, userId)).get();
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Sesi Anda tidak valid. Silakan masuk lagi.');

    const profile = this.db.select().from(userProfiles).where(eq(userProfiles.userId, userId)).get();
    const memberships = this.db
      .select({ id: userOrganizations.organizationId })
      .from(userOrganizations)
      .where(and(eq(userOrganizations.userId, userId), eq(userOrganizations.disabled, false)))
      .all();

    return {
      id: user.id,
      email: user.email,
      isSuperAdmin: user.isSuperAdmin,
      name: profile?.name ?? null,
      organizations: memberships.map((m) => m.id),
    };
  }
}
