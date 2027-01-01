import { createMiddleware } from 'hono/factory';
import { AppError } from '@penglaris/domain';
import { CSRF_COOKIE, parseCookies } from '../lib/cookies';
import { timingSafeEqualStrings } from '../lib/crypto';
import type { AppEnv } from '../lib/context';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_HEADER = 'x-csrf-token';
// AuthController lama berada di controllers publik (api.module.ts:190), bukan
// authenticatedController (:120), sehingga register/login tidak memakai CSRF.
const PUBLIC_AUTH_ENTRYPOINTS = new Set(['/auth/register', '/auth/login']);

/**
 * Double-submit CSRF untuk mutasi cookie-auth (csrf.middleware.ts:14-45).
 * Header `auth` / Authorization Bearer dibebaskan sebagaimana pola existing.
 */
export const csrfGuard = createMiddleware<AppEnv>(async (c, next) => {
  if (!UNSAFE_METHODS.has(c.req.method.toUpperCase())) return next();
  if (PUBLIC_AUTH_ENTRYPOINTS.has(c.req.path)) return next();

  const cookies = parseCookies(c.req.header('Cookie'));
  const authFromCookie = Boolean(cookies.auth);
  const authFromHeader = Boolean(c.req.header('auth') || c.req.header('Authorization'));

  if (!authFromCookie || authFromHeader) return next();

  const csrfCookie = cookies[CSRF_COOKIE];
  const csrfHeader = c.req.header(CSRF_HEADER);
  if (
    !csrfCookie ||
    !csrfHeader ||
    !timingSafeEqualStrings(csrfCookie, csrfHeader)
  ) {
    throw new AppError(403, 'FORBIDDEN', 'Token keamanan tidak valid. Muat ulang halaman lalu coba lagi.');
  }

  await next();
});
