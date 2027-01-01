import { createMiddleware } from 'hono/factory';
import { eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { users } from '@penglaris/db';
import { getJwtSecret } from '../lib/config';
import { parseCookies, AUTH_COOKIE, setAccessCookie } from '../lib/cookies';
import { signAccessToken, verifyAccessToken } from '../lib/jwt';
import { randomToken } from '../lib/crypto';
import type { AppEnv } from '../lib/context';

export interface AuthGuardOptions {
  db: LocalDbClient;
  jwtSecret?: string;
  /** Rute publik yang ingin mengetahui identitas bila cookie tersedia. */
  optional?: boolean;
}

const SLIDING_WINDOW_SECONDS = 7 * 24 * 60 * 60;

/** Verifikasi JWT HS256 + exp wajib; identitas selalu diambil ulang dari DB. */
export function authGuard(options: AuthGuardOptions) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const bearer = c.req.header('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    const headerToken = c.req.header('auth');
    const cookies = parseCookies(c.req.header('Cookie'));
    const cookieToken = cookies[AUTH_COOKIE];
    const token = bearer ?? headerToken ?? cookieToken;

    if (!token) {
      if (options.optional) return next();
      throw new AppError(401, 'UNAUTHORIZED', 'Silakan masuk terlebih dahulu untuk melanjutkan.');
    }

    const verified = await verifyAccessToken(token, getJwtSecret(options.jwtSecret));
    if (!verified) {
      if (options.optional) return next();
      throw new AppError(401, 'UNAUTHORIZED', 'Sesi Anda tidak valid atau sudah berakhir. Silakan masuk lagi.');
    }

    const row = dbUser(options.db, verified.user.id);
    if (!row) {
      if (options.optional) return next();
      throw new AppError(401, 'UNAUTHORIZED', 'Sesi Anda tidak valid atau sudah berakhir. Silakan masuk lagi.');
    }

    c.set('user', { id: row.id, email: row.email, isSuperAdmin: row.isSuperAdmin });
    c.set('authSource', bearer || headerToken ? 'bearer' : 'cookie');
    c.set('accessTokenExp', verified.exp);

    // Sliding re-issue mengikuti auth.middleware.ts:83-101.
    if (
      !bearer &&
      !headerToken &&
      verified.exp * 1000 - Date.now() < SLIDING_WINDOW_SECONDS * 1000
    ) {
      const fresh = await signAccessToken(c.get('user')!, getJwtSecret(options.jwtSecret));
      setAccessCookie(c, fresh, cookies.csrf_token ?? randomToken(32));
    }

    await next();
  });
}

function dbUser(db: LocalDbClient, id: string) {
  return db.select().from(users).where(eq(users.id, id)).get();
}
