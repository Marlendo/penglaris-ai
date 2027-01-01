import { AppError } from '@penglaris/domain';

/** Lifecycle kernel (agents/providers/overview.md:39-44). */
export type ProviderStatus = 'preview' | 'active' | 'deprecated' | 'retired';

export const PROVIDER_DOMAINS = [
  'social', 'ai', 'media', 'storage', 'short-link', 'vpn',
  'content-pack', 'email', 'auth', 'comms', 'payments',
] as const;
export type ProviderDomain = (typeof PROVIDER_DOMAINS)[number];

export function assertProviderWritable(status: ProviderStatus): void {
  if (status === 'retired') {
    throw new AppError(410, 'NOT_FOUND', 'Provider ini sudah tidak tersedia.');
  }
  if (status === 'deprecated') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Provider ini tidak menerima konfigurasi baru.');
  }
}
