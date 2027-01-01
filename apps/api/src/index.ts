import { applyMigrations, createLocalDb, seedRbacCatalog } from '@penglaris/db';
import { createApp } from './app';

const port = Number(process.env.PORT ?? 3000);
const { db, sqlite } = createLocalDb();
// Lokal/dev: terapkan migrasi SQLite yang ter-commit sebelum seed katalog RBAC.
applyMigrations(sqlite);
seedRbacCatalog(db);

const app = createApp({ db });

Bun.serve({
  port,
  fetch: app.fetch,
});

console.log(`penglaris-api berjalan di port ${port}`);
