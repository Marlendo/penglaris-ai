import { getEncryptionKey } from './config';

const V2_PREFIX = 'v2:';
const GCM_IV_BYTES = 12;

/** Format kompatibel `encryptGcm` lama (libraries/helpers/src/auth/auth.service.ts:34-41):
 * `v2:` + base64(iv 12 byte || ciphertext || authTag 16 byte). */
export function isEncrypted(value: string): boolean {
  return value.startsWith(V2_PREFIX);
}

export async function encryptSecret(plaintext: string, explicitKey?: string): Promise<string> {
  const keyBytes = getEncryptionKey(explicitKey);
  const iv = crypto.getRandomValues(new Uint8Array(GCM_IV_BYTES));
  const key = await crypto.subtle.importKey('raw', keyBytes as BufferSource, 'AES-GCM', false, ['encrypt']);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, tagLength: 128 },
    key,
    new TextEncoder().encode(plaintext),
  );
  const payload = new Uint8Array(GCM_IV_BYTES + cipher.byteLength);
  payload.set(iv, 0);
  payload.set(new Uint8Array(cipher), GCM_IV_BYTES);
  return V2_PREFIX + bytesToBase64(payload);
}

export async function decryptSecret(stored: string, explicitKey?: string): Promise<string> {
  if (!isEncrypted(stored)) {
    throw new Error('Format kredensial tidak dikenali');
  }
  const payload = base64ToBytes(stored.slice(V2_PREFIX.length));
  if (payload.length <= GCM_IV_BYTES + 16) {
    throw new Error('Payload terenkripsi tidak valid');
  }
  const iv = payload.subarray(0, GCM_IV_BYTES);
  const ciphertextAndTag = payload.subarray(GCM_IV_BYTES);
  const keyBytes = getEncryptionKey(explicitKey);
  const key = await crypto.subtle.importKey('raw', keyBytes as BufferSource, 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, tagLength: 128 },
    key,
    ciphertextAndTag as BufferSource,
  );
  return new TextDecoder().decode(plain);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}
