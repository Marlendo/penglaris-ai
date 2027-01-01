import { applyMigrations, createLocalDb, seedRbacCatalog } from '@penglaris/db';
import { createApp } from './app';
import { getEncryptionKey } from './lib/config';

// Fail-closed bila ENCRYPTION_KEY diset namun bukan 32 byte hex/base64 valid.
if (process.env.ENCRYPTION_KEY) getEncryptionKey();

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
