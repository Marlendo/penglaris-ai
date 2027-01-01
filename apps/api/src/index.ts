import { applyMigrations, createLocalDb, seedRbacCatalog } from '@penglaris/db';
import { createApp } from './app';
import { getEncryptionKey } from './lib/config';
import { getAllowedPrivateCidrs } from './lib/webhook-url';
import { isJobsEnabled } from './lib/job-config';
import { ChannelCredentialsService } from './services/channel-credentials-service';
import { JobRunner } from './services/job-runner';
import { NotificationService } from './services/notification-service';

// Fail-closed bila ENCRYPTION_KEY diset namun bukan 32 byte hex/base64 valid.
if (process.env.ENCRYPTION_KEY) getEncryptionKey();
// S3: fail-fast bila SSRF_ALLOWED_PRIVATE_CIDRS malformed — operator tahu saat startup.
if (process.env.SSRF_ALLOWED_PRIVATE_CIDRS !== undefined) getAllowedPrivateCidrs();

const port = Number(process.env.PORT ?? 3000);
const { db, sqlite } = createLocalDb();
// Lokal/dev: terapkan migrasi SQLite yang ter-commit sebelum seed katalog RBAC.
applyMigrations(sqlite);
seedRbacCatalog(db);

const notificationService = new NotificationService(db);
const app = createApp({ db, notificationService });

const runner = new JobRunner({
  db,
  notificationService,
  credentialsService: new ChannelCredentialsService(db),
});
if (isJobsEnabled()) runner.start();

const server = Bun.serve({
  port,
  fetch: app.fetch,
});

function shutdown(): void {
  runner.stop();
  server.stop(true);
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

console.log(`penglaris-api berjalan di port ${port}`);
