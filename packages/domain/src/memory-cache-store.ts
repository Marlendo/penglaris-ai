import type { CacheStore } from './cache';

interface Entry {
  value: unknown;
  expiresAt: number | null;
}

/** Cache in-memory untuk pengembangan lokal; tidak memakai Redis. */
export class InMemoryCacheStore implements CacheStore {
  private readonly entries = new Map<string, Entry>();

  async get<T>(key: string): Promise<T | null> {
    const entry = this.entries.get(key);
    if (!entry) return null;

    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }

    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const expiresAt =
      ttlSeconds !== undefined && ttlSeconds > 0
        ? Date.now() + ttlSeconds * 1000
        : null;
    this.entries.set(key, { value, expiresAt });
  }

  async delete(key: string): Promise<boolean> {
    return this.entries.delete(key);
  }
}
