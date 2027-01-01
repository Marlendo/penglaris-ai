import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ApiError } from '../api/client';
import { authApi, extractUser, type AuthUser } from '../api/auth';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error';

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  error: ApiError | null;
  retry: () => void;
  markAuthenticated: (user: AuthUser | null) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Menangani satu query `me` dengan 4 state eksplisit + rotasi refresh saat 401. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  const bootstrap = useCallback(async () => {
    setStatus('loading');
    setError(null);
    try {
      const me = await authApi.me();
      setUser(extractUser(me));
      setStatus('authenticated');
      return;
    } catch (firstError) {
      const err = firstError instanceof ApiError ? firstError : new ApiError('NETWORK_ERROR', 0);
      if (err.status !== 401) {
        setUser(null);
        setError(err);
        setStatus('error');
        return;
      }
    }

    // Sesi lama: coba rotasi refresh sekali sebelum menyatakan belum masuk.
    try {
      const refreshed = await authApi.refresh();
      const me = await authApi.me();
      setUser(extractUser(me) ?? extractUser(refreshed));
      setStatus('authenticated');
    } catch (refreshError) {
      const err =
        refreshError instanceof ApiError ? refreshError : new ApiError('NETWORK_ERROR', 0);
      if (err.kind === 'network') {
        setUser(null);
        setError(err);
        setStatus('error');
      } else {
        setUser(null);
        setError(null);
        setStatus('unauthenticated');
      }
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const markAuthenticated = useCallback((nextUser: AuthUser | null) => {
    setUser(nextUser);
    setError(null);
    setStatus('authenticated');
  }, []);

  const signOut = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      //logout tetap mengosongkan state lokal walau jaringan gagal.
    }
    setUser(null);
    setError(null);
    setStatus('unauthenticated');
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, error, retry, markAuthenticated, signOut }),
    [status, user, error, retry, markAuthenticated, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useMe(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useMe harus dipakai di dalam AuthProvider');
  return ctx;
}
