import type { AuthStatus } from './AuthProvider';

export type GuardDecision = 'bootstrap' | 'redirect' | 'render';

/** Keputusan guard untuk layout terproteksi; loading/error ditangani AuthBootstrapState. */
export function resolveGuardDecision(status: AuthStatus): GuardDecision {
  if (status === 'loading' || status === 'error') return 'bootstrap';
  if (status === 'unauthenticated') return 'redirect';
  return 'render';
}
