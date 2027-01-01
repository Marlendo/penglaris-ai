import { SignJWT, jwtVerify } from 'jose';
import type { AuthUser } from './context';

const keyFor = (secret: string) => new TextEncoder().encode(secret);

/** HS256 + exp 30 hari, mengikuti libraries/helpers/src/auth/auth.service.ts:62-67. */
export async function signAccessToken(user: AuthUser, secret: string): Promise<string> {
  return new SignJWT({ email: user.email, isSuperAdmin: user.isSuperAdmin })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(keyFor(secret));
}

/** Pin HS256 dan mewajibkan `exp` (agents/security.md:100-108). */
export async function verifyAccessToken(
  token: string,
  secret: string,
): Promise<{ user: AuthUser; exp: number } | null> {
  try {
    const { payload } = await jwtVerify(token, keyFor(secret), { algorithms: ['HS256'] });
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    return {
      user: {
        id: payload.sub,
        email: payload.email,
        isSuperAdmin: payload.isSuperAdmin === true,
      },
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}
