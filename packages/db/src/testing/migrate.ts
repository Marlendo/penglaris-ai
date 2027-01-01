import { readdirSync, readFileSync } from 'node:fs';
import type { Database } from 'bun:sqlite';

/** Apply seluruh migrasi Drizzle yang ter-commit ke instance SQLite lokal. */
export function applyMigrations(sqlite: Database): void {
  const dir = new URL('../../drizzle/', import.meta.url);
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  sqlite.exec('PRAGMA foreign_keys = ON;');
  for (const file of files) {
    const statements = readFileSync(new URL(file, dir), 'utf8').split('--> statement-breakpoint');
    for (const statement of statements) {
      const trimmed = statement.trim();
      if (trimmed) sqlite.exec(trimmed);
    }
  }
}
