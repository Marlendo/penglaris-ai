import { defineConfig } from 'drizzle-kit';

/**
 * Dialect SQLite dipilih sejak awal agar schema yang sama berjalan
 * di bun:sqlite (lokal) dan Cloudflare D1 (phase akhir) tanpa rewrite.
 */
export default defineConfig({
  schema: './src/schema/index.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: {
    url: process.env.DB_PATH ?? './dev.db',
  },
  verbose: true,
  strict: true,
});
