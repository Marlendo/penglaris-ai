import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import * as schema from './schema';

export interface LocalDbOptions {
  /** Path file SQLite; ':memory:' untuk database sementara. */
  path?: string;
}

export type LocalDbClient = ReturnType<typeof drizzle<typeof schema>>;

export interface LocalDb {
  db: LocalDbClient;
  sqlite: Database;
  close: () => void;
}

/**
 * Factory SQLite lokal untuk pengembangan dan pengujian.
 * Schema di ./schema sengaja bebas dari API bun:sqlite agar dapat
 * dipakai ulang oleh `drizzle-orm/d1` ketika target berpindah ke Cloudflare D1.
 */
export function createLocalDb(options: LocalDbOptions = {}): LocalDb {
  const path = options.path ?? process.env.DB_PATH ?? ':memory:';
  const sqlite = new Database(path);
  const db = drizzle(sqlite, { schema });
  return { db, sqlite, close: () => sqlite.close() };
}
