import { applyMigrations, createLocalDb, seedRbacCatalog } from '@penglaris/db';
import { createApp } from './app';
import { getEncryptionKey } from './lib/config';
import { getAllowedPrivateCidrs } from './lib/webhook-url';
import { isJobsEnabled } from './lib/job-config';
import { ChannelCredentialsService } from './services/channel-credentials-service';
import { TumblrPublisher } from './services/tumblr-publisher';
import { KickPublisher } from './services/kick-publisher';
import { RedditPublisher } from './services/reddit-publisher';
import { DevToPublisher } from './services/devto-publisher';
import { SlackPublisher } from './services/slack-publisher';
import { MastodonFamilyPublisher } from './services/mastodon-family-publisher';
import { MisskeyFamilyPublisher } from './services/misskey-family-publisher';
import { MediumPublisher } from './services/medium-publisher';
import { FacebookPublisher } from './services/facebook-publisher';
import { HashnodePublisher } from './services/hashnode-publisher';
import { BlueskyPublisher } from './services/bluesky-publisher';
import { ProviderPublisher } from './services/provider-publisher';
import { JobRunner } from './services/job-runner';
import { NotificationService } from './services/notification-service';
import { WebhookDispatchService } from './services/webhook-dispatch-service';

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
// Satu dispatcher bersama untuk route (test-ping, comments) dan job-runner.
const webhookDispatcher = new WebhookDispatchService(db, process.env.JWT_SECRET);
const app = createApp({ db, notificationService, webhookDispatcher });

// Publisher produksi (Tumblr teks+foto; Kick/Reddit/Dev.to/Slack/Medium/Facebook/Hashnode/Bluesky/G2 Mastodon & Misskey teks-saja): TANPA fetchImpl/resolveImpl (S7/P1-3/M8).
const credentialsService = new ChannelCredentialsService(db, process.env.ENCRYPTION_KEY);
const mastodonFamily = new MastodonFamilyPublisher({ db, encryptionKey: process.env.ENCRYPTION_KEY });
const misskeyFamily = new MisskeyFamilyPublisher({ db, encryptionKey: process.env.ENCRYPTION_KEY });
const publisher = new ProviderPublisher({
  tumblr: new TumblrPublisher({ db, encryptionKey: process.env.ENCRYPTION_KEY, credentialsService }),
  kick: new KickPublisher({ db, encryptionKey: process.env.ENCRYPTION_KEY, credentialsService }),
  reddit: new RedditPublisher({ db, encryptionKey: process.env.ENCRYPTION_KEY, credentialsService }),
  devto: new DevToPublisher({ db, encryptionKey: process.env.ENCRYPTION_KEY }),
  slack: new SlackPublisher({ db, encryptionKey: process.env.ENCRYPTION_KEY }),
  mastodon: mastodonFamily,
  akkoma: mastodonFamily,
  friendica: mastodonFamily,
  gotosocial: mastodonFamily,
  misskey: misskeyFamily,
  sharkey: misskeyFamily,
  medium: new MediumPublisher({ db, encryptionKey: process.env.ENCRYPTION_KEY }),
  facebook: new FacebookPublisher({ db, encryptionKey: process.env.ENCRYPTION_KEY }),
  hashnode: new HashnodePublisher({ db, encryptionKey: process.env.ENCRYPTION_KEY }),
  bluesky: new BlueskyPublisher({ db, encryptionKey: process.env.ENCRYPTION_KEY }),
});
const runner = new JobRunner({
  db,
  notificationService,
  credentialsService,
  webhookDispatcher,
  publisher,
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
