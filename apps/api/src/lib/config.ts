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

/**
 * Kunci AES-GCM 32 byte dari ENCRYPTION_KEY (base64 44 char atau hex 64 char).
 * Fail-closed: tanpa kunci valid, enkripsi/dekripsi tidak dijalankan.
 * Tidak ada fallback ke JWT_SECRET atau env AI-key.
 */
export function getEncryptionKey(explicit?: string): Uint8Array {
  const raw = explicit ?? process.env.ENCRYPTION_KEY;
  if (!raw) {
    throw new Error('ENCRYPTION_KEY belum dikonfigurasi');
  }
  let bytes: Uint8Array | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    bytes = Uint8Array.from(raw.match(/.{2}/g)!.map((pair) => parseInt(pair, 16)));
  } else if (raw.length === 44 && /^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    const binary = atob(raw);
    if (binary.length === 32) {
      bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    }
  }
  if (!bytes || bytes.length !== 32) {
    throw new Error('ENCRYPTION_KEY harus berupa 32 byte hex (64 char) atau base64 (44 char)');
  }
  return bytes;
}
