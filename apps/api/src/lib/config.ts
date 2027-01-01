export function getJwtSecret(explicit?: string): string {
  const secret = explicit ?? process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('Kunci penandatanganan sesi belum dikonfigurasi');
  }
  return secret;
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

/** Self-host tanpa payment provider dapat mematikan gate billing secara eksplisit. */
export function isBillingEnabled(): boolean {
  return process.env.BILLING_ENABLED !== 'false';
}
