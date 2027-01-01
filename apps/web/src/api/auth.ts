import { apiRequest } from './client';

export interface AuthUser {
  id?: string;
  email?: string;
  name?: string;
}

export interface AuthSession {
  user?: AuthUser;
  token?: string;
  [key: string]: unknown;
}

export interface RegisterBody {
  email: string;
  password: string;
  name?: string;
}

export interface LoginBody {
  email: string;
  password: string;
}

/** Kontrak Phase 4a: semua jalur relatif terhadap proxy `/api`. */
export const authApi = {
  register: (body: RegisterBody) =>
    apiRequest<AuthSession>('/auth/register', { method: 'POST', body }),
  login: (body: LoginBody) =>
    apiRequest<AuthSession>('/auth/login', { method: 'POST', body }),
  refresh: () => apiRequest<AuthSession>('/auth/refresh', { method: 'POST' }),
  logout: () => apiRequest<unknown>('/auth/logout', { method: 'POST' }),
  me: () => apiRequest<AuthUser | AuthSession>('/auth/me'),
};

/** Menerima baik envelope data berisi {user} maupun objek user datar. */
export function extractUser(data: AuthUser | AuthSession | undefined | null): AuthUser | null {
  if (!data || typeof data !== 'object') return null;
  const nested = (data as AuthSession).user;
  if (nested && typeof nested === 'object') return nested;
  if (data.email || data.name) return data as AuthUser;
  return null;
}
