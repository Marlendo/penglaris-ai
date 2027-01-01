/**
 * Abstraksi cache tanpa ketergantungan runtime.
 * Implementasi lokal: InMemoryCacheStore. Implementasi Cloudflare: KV binding.
 */
export interface CacheStore {
  /** Mengembalikan null bila kunci tidak ada atau sudah kedaluwarsa. */
  get<T>(key: string): Promise<T | null>;
  /** ttlSeconds opsional mengikuti semantik expirationTtl KV. */
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  /** Mengembalikan true bila kunci benar-benar terhapus. */
  delete(key: string): Promise<boolean>;
}
