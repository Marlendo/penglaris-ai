import type { Context } from 'hono';

export interface AuthUser {
  id: string;
  email: string;
  isSuperAdmin: boolean;
}

export type AuthSource = 'cookie' | 'bearer';

export type AppVariables = {
  requestId: string;
  user?: AuthUser;
  authSource?: AuthSource;
  /** ID organisasi yang sudah terverifikasi keanggotaannya, bukan input mentah. */
  orgId?: string;
  accessTokenExp?: number;
};

export type AppEnv = { Variables: AppVariables };
export type AppContext = Context<AppEnv>;
