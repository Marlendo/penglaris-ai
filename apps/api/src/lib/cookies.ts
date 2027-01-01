import { isProduction } from './config';
import type { AppContext } from './context';

export const AUTH_COOKIE = 'auth';
export const REFRESH_COOKIE = 'refresh_token';
export const CSRF_COOKIE = 'csrf_token';
export const SHOW_ORG_COOKIE = 'showorg';

const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

export function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 1) continue;
    const name = part.slice(0, idx).trim();
    const raw = part.slice(idx + 1).trim();
    try {
      result[name] = decodeURIComponent(raw);
    } catch {
      result[name] = raw;
    }
  }
  return result;
}

function serialize(
  name: string,
  value: string,
  options: { httpOnly?: boolean; maxAge?: number },
): string {
  const production = isProduction();
  const segments = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${options.maxAge ?? THIRTY_DAYS_SECONDS}`,
    options.httpOnly ? 'HttpOnly' : '',
    production ? 'Secure' : '',
    `SameSite=${production ? 'None' : 'Lax'}`,
  ];
  return segments.filter(Boolean).join('; ');
}

function appendCookie(c: AppContext, cookie: string): void {
  c.res.headers.append('Set-Cookie', cookie);
}

export function setAuthCookies(
  c: AppContext,
  tokens: { accessToken: string; refreshToken: string; csrfToken: string },
): void {
  appendCookie(c, serialize(AUTH_COOKIE, tokens.accessToken, { httpOnly: true }));
  appendCookie(c, serialize(REFRESH_COOKIE, tokens.refreshToken, { httpOnly: true }));
  appendCookie(c, serialize(CSRF_COOKIE, tokens.csrfToken, { httpOnly: false }));
}

export function setAccessCookie(c: AppContext, accessToken: string, csrfToken: string): void {
  appendCookie(c, serialize(AUTH_COOKIE, accessToken, { httpOnly: true }));
  appendCookie(c, serialize(CSRF_COOKIE, csrfToken, { httpOnly: false }));
}

export function clearAuthCookies(c: AppContext): void {
  appendCookie(c, serialize(AUTH_COOKIE, '', { httpOnly: true, maxAge: 0 }));
  appendCookie(c, serialize(REFRESH_COOKIE, '', { httpOnly: true, maxAge: 0 }));
  appendCookie(c, serialize(CSRF_COOKIE, '', { httpOnly: false, maxAge: 0 }));
}
