import { apiRequest, ApiError } from './client';

/**
 * Kontrak BE 4e (apps/api/src/routes/auth-recovery.ts + auth-recovery-service.ts):
 * - POST /auth/forgot strict { email } → 200 generik anti-enumerasi { success: true, message }
 * - POST /auth/reset-password strict { token, password, repeatPassword? } → { success: true }
 * - POST /auth/resend-activation strict { email } → 200 generik { success: true, message }
 * - POST /auth/activate strict { code } → { activated: true } (tanpa auto-cookie)
 * Token/kode hanya dikembalikan ke pemanggil server-side; transport email belum ada.
 */
export const FORGOT_GENERIC_NOTICE =
  'Jika akun memenuhi syarat, kami telah menyiapkan tautan selanjutnya.';
export const RESEND_ACTIVATION_GENERIC_NOTICE =
  'Jika akun memenuhi syarat, kami telah menyiapkan tautan aktivasi selanjutnya.';

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmailField(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return 'Masukkan alamat email Anda.';
  if (!EMAIL_PATTERN.test(trimmed)) return 'Masukkan alamat email yang valid.';
  if (trimmed.length > 255) return 'Alamat email terlalu panjang.';
  return null;
}

/**
 * BE memakai VALIDATION_ERROR untuk token/kode tidak valid atau kedaluwarsa.
 * Di konteks token, dipetakan ke pesan kerja yang jelas + arahan minta ulang.
 */
export function mapRecoveryError(
  err: unknown,
  context: 'token' | 'email',
): ApiError {
  const apiError = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
  if (context === 'token' && (apiError.status === 400 || apiError.status === 422)) {
    return new ApiError('AUTH_TOKEN_INVALID', apiError.status);
  }
  return apiError;
}

export const authRecoveryApi = {
  forgot: (email: string) =>
    apiRequest<unknown>('/auth/forgot', {
      method: 'POST',
      body: { email: email.trim().toLowerCase() },
    }),
  resetPassword: (input: { token: string; password: string; repeatPassword: string }) =>
    apiRequest<unknown>('/auth/reset-password', {
      method: 'POST',
      body: input,
    }),
  resendActivation: (email: string) =>
    apiRequest<unknown>('/auth/resend-activation', {
      method: 'POST',
      body: { email: email.trim().toLowerCase() },
    }),
  activate: (code: string) =>
    apiRequest<unknown>('/auth/activate', {
      method: 'POST',
      body: { code },
    }),
};
