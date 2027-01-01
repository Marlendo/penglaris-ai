import { createHash } from 'node:crypto';
import { AppError } from '@penglaris/domain';

export const PUBLIC_SHARE_RATE_LIMIT = 30;
export const PUBLIC_SHARE_RATE_WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 5_000;

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Rate-limit in-memory per endpoint + hash(token) + IP.
 * Token mentah tidak pernah dipakai sebagai key yang dicetak/disimpan.
 */
export class PublicShareRateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly limit = PUBLIC_SHARE_RATE_LIMIT,
    private readonly windowMs = PUBLIC_SHARE_RATE_WINDOW_MS,
  ) {}

  private key(endpoint: string, token: string, ip: string): string {
    const digest = createHash('sha256').update(token).digest('hex').slice(0, 16);
    return `${endpoint}:${digest}:${ip}`;
  }

  assertAllowed(endpoint: string, token: string, ip: string): void {
    const now = Date.now();
    const key = this.key(endpoint, token, ip);
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      if (this.buckets.size > MAX_TRACKED_KEYS) {
        for (const [k, v] of this.buckets) {
          if (v.resetAt <= now) this.buckets.delete(k);
        }
        if (this.buckets.size > MAX_TRACKED_KEYS) this.buckets.clear();
      }
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return;
    }
    existing.count += 1;
    if (existing.count > this.limit) {
      throw new AppError(429, 'RATE_LIMITED', 'Terlalu banyak permintaan. Coba beberapa saat lagi.');
    }
  }
}
