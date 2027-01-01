import { Hono } from 'hono';
import { z } from 'zod';
import { AppError } from '@penglaris/domain';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { clearAuthCookies, parseCookies, REFRESH_COOKIE, setAuthCookies } from '../lib/cookies';
import type { AuthService } from '../services/auth-service';
import { authGuard } from '../middleware/auth-guard';
import type { LocalDbClient } from '@penglaris/db';

const registerSchema = z
  .object({
    email: z.string().email().max(255),
    password: z.string().min(8).max(128),
    name: z.string().min(1).max(120).optional(),
  })
  .strict();

const loginSchema = z
  .object({ email: z.string().email().max(255), password: z.string().min(1).max(128) })
  .strict();

const refreshSchema = z.object({ refreshToken: z.string().min(16).max(256).optional() }).strict();

export function createAuthRoute(
  service: AuthService,
  deps: { db: LocalDbClient; jwtSecret?: string },
) {
  const route = new Hono<AppEnv>();
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });

  route.post('/auth/register', async (c) => {
    const body = await parseJson(c, registerSchema);
    const { user, tokens } = await service.register(body);
    setAuthCookies(c, tokens);
    return success(c, { user }, { status: 201, message: 'Akun berhasil dibuat.' });
  });

  route.post('/auth/login', async (c) => {
    const body = await parseJson(c, loginSchema);
    const { user, tokens } = await service.login(body);
    setAuthCookies(c, tokens);
    return success(c, { user }, { message: 'Berhasil masuk.' });
  });

  route.post('/auth/refresh', async (c) => {
    const body = await parseJson(c, refreshSchema);
    const token = body.refreshToken ?? parseCookies(c.req.header('Cookie'))[REFRESH_COOKIE];
    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Sesi tidak valid. Silakan masuk lagi.');
    }
    const { user, tokens } = await service.refresh(token);
    setAuthCookies(c, tokens);
    return success(c, { user }, { message: 'Sesi berhasil diperbarui.' });
  });

  route.post('/auth/logout', async (c) => {
    const token = parseCookies(c.req.header('Cookie'))[REFRESH_COOKIE];
    await service.logout(token);
    clearAuthCookies(c);
    return success(c, { loggedOut: true });
  });

  route.get('/auth/me', requireAuth, (c) => {
    const user = c.get('user')!;
    return success(c, service.me(user.id));
  });

  return route;
}
