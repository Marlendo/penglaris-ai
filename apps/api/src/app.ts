import { Hono } from 'hono';
import { InMemoryCacheStore, type CacheStore } from '@penglaris/domain';
import { createLocalDb, type LocalDbClient } from '@penglaris/db';
import { failure, type AppContext } from './lib/envelope';
import type { AppEnv } from './lib/context';
import { requestIdMiddleware } from './middleware/request-id';
import { csrfGuard } from './middleware/csrf-guard';
import { handleError } from './middleware/error-handler';
import { healthRoute } from './routes/health';
import { echoRoute } from './routes/echo';
import { createAuthRoute } from './routes/auth';
import { createOrganizationRoute } from './routes/organizations';
import { createPostRoute } from './routes/posts';
import { createSetRoute } from './routes/sets';
import { createIntegrationRoute } from './routes/integrations';
import { createProviderRoute } from './routes/providers';
import { createFileRoute } from './routes/files';
import { createNotificationRoute } from './routes/notifications';
import { createAuthRecoveryRoute } from './routes/auth-recovery';
import { createCampaignRoute } from './routes/campaigns';
import { createPublicShareRoute } from './routes/public-shares';
import { createSettingsRoute } from './routes/settings';
import { createEngagementRoute } from './routes/engagement';
import { createShortLinkRoute } from './routes/shortlinks';
import { createAiSettingsRoute } from './routes/ai-settings';
import { createAiSuggestRoute } from './routes/ai-suggest';
import { createAiComplianceRoute } from './routes/ai-compliance';
import type { AiCatalogEntry } from './lib/ai-provider-catalog';
import type { SafeFetchDeps } from './lib/safe-fetch';
import { createAiModelDefaultsRoute } from './routes/ai-model-defaults';
import { createMediaDefaultsRoute } from './routes/media-defaults';
import { createMediaProviderConfigRoute } from './routes/media-provider-configs';
import { createSignaturesRoute } from './routes/signatures';
import { createApprovedAppsRoute } from './routes/approved-apps';
import { createOrgPortabilityReadRoute } from './routes/org-portability-read';
import { createStockMediaRoute } from './routes/stock-media';
import { createSocialCommentsReadRoute } from './routes/social-comments-read';
import { createApiKeyRoute } from './routes/api-keys';
import { createAnnouncementsRoute } from './routes/announcements';
import { createDesignRoute } from './routes/designs';
import { createDesignBatchReadRoute } from './routes/design-batch-read';
import { createStudioCatalogRoute } from './routes/studio-catalog';
import { createStockImportRoute } from './routes/stock-import';
import { createOAuth2ConnectRoute } from './routes/oauth2-connect';
import { createG2MastodonConnectRoute } from './routes/g2-mastodon-connect';
import { createG2MisskeyConnectRoute } from './routes/g2-misskey-connect';
import { createTwoStepConnectRoute } from './routes/two-step-connect';
import { createDesignTemplateRoute } from './routes/design-templates';
import { createAutopostRoute } from './routes/autopost';
import { createWebhookRoute } from './routes/webhooks';
import { createBrandRoute } from './routes/brands';
import { createPromptRoute } from './routes/prompts';
import { createStorageRoute } from './routes/storage';
import {
  createCommsConfigRoute,
  createVpnConfigRoute,
  createContentPackConfigRoute,
} from './routes/extended-configs';
import { NotificationService } from './services/notification-service';
import { AuthService } from './services/auth-service';
import { OrganizationService } from './services/organization-service';
import { WebhookDispatchService } from './services/webhook-dispatch-service';
import { StockMediaService } from './services/stock-media-service';
import { StockImportService } from './services/stock-import-service';
import { ChannelCredentialsService } from './services/channel-credentials-service';
import { IntegrationService } from './services/integration-service';
import { TumblrOAuthService } from './services/tumblr-oauth-service';
import { KickOAuthService } from './services/kick-oauth-service';
import { RedditOAuthService } from './services/reddit-oauth-service';
import { SlackOAuthService } from './services/slack-oauth-service';
import { G2MastodonConnectService } from './services/g2-mastodon-connect-service';
import { G2MisskeyConnectService } from './services/g2-misskey-connect-service';
import { TwoStepOAuth2Service } from './services/two-step-connect-service';
import type { HostPinnedOAuth2Service } from './services/oauth2-connect-service';
import { createFacebookAssetEgress, FACEBOOK_TWO_STEP_SPEC } from './lib/facebook-two-step';

export interface AppDependencies {
  db?: LocalDbClient;
  jwtSecret?: string;
  encryptionKey?: string;
  notificationService?: NotificationService;
  webhookDispatcher?: WebhookDispatchService;
  stockMediaService?: StockMediaService;
  stockImportService?: StockImportService;
  cacheStore?: CacheStore;
  tumblrOAuthService?: TumblrOAuthService;
  oauth2Services?: readonly HostPinnedOAuth2Service[];
  g2MastodonConnectService?: G2MastodonConnectService;
  g2MisskeyConnectService?: G2MisskeyConnectService;
  facebookConnectService?: TwoStepOAuth2Service;
  /** Pilot 4ax: injeksi test-only (transport/katalog/clock); produksi tidak menyetelnya. */
  aiSuggestDeps?: {
    egress?: SafeFetchDeps;
    catalogMap?: ReadonlyMap<string, AiCatalogEntry>;
    clock?: () => number;
  };
  /** Pilot 4bc: himpunan aktivasi B14 KOSONG di produksi; injeksi hanya via service di test. */
  aiComplianceDeps?: {
    egress?: SafeFetchDeps;
    catalogMap?: ReadonlyMap<string, AiCatalogEntry>;
    clock?: () => number;
  };
  /** Test-only service injection (membawa himpunan aktivasi B14 hanya di suite test). */
  aiComplianceService?: Parameters<typeof createAiComplianceRoute>[0]['service'];
}

export function createApp(deps: AppDependencies = {}): Hono<AppEnv> {
  const db: LocalDbClient = deps.db ?? createLocalDb().db;
  // Satu instance CacheStore bersama untuk seluruh request aplikasi (P1-1c).
  const cacheStore: CacheStore = deps.cacheStore ?? new InMemoryCacheStore();
  const app = new Hono<AppEnv>();

  app.use('*', requestIdMiddleware);
  app.use('*', csrfGuard);

  app.route('/', healthRoute);
  app.route('/', echoRoute);
  app.route('/', createAuthRoute(new AuthService(db, deps.jwtSecret), { db, jwtSecret: deps.jwtSecret }));
  app.route('/', createOrganizationRoute(new OrganizationService(db), { db, jwtSecret: deps.jwtSecret }));
  // Social-comments read harus lebih dulu dari `/posts/:id` (4b) agar
  // `/posts/inbox*` tidak tertangkap parameter dinamis.
  app.route('/', createSocialCommentsReadRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createPostRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createSetRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createIntegrationRoute({ db, jwtSecret: deps.jwtSecret, encryptionKey: deps.encryptionKey }));
  app.route('/', createProviderRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createFileRoute({ db, jwtSecret: deps.jwtSecret }));
  // Satu instance chokepoint untuk seluruh notifikasi user-facing (HTTP + jobs).
  const notificationService = deps.notificationService ?? new NotificationService(db);
  const webhookDispatcher = deps.webhookDispatcher ?? new WebhookDispatchService(db, deps.jwtSecret);
  app.route('/', createNotificationRoute({ db, jwtSecret: deps.jwtSecret, service: notificationService }));
  app.route('/', createCampaignRoute({ db, jwtSecret: deps.jwtSecret, notificationService }));
  app.route('/', createAuthRecoveryRoute({ db }));
  app.route('/', createPublicShareRoute({ db }));
  app.route('/', createSettingsRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createEngagementRoute({ db, jwtSecret: deps.jwtSecret, webhookDispatcher }));
  app.route('/', createShortLinkRoute({ db, jwtSecret: deps.jwtSecret, encryptionKey: deps.encryptionKey }));
  app.route('/', createAiSettingsRoute({ db, jwtSecret: deps.jwtSecret, encryptionKey: deps.encryptionKey }));
  // Satu instance service+limiter untuk seluruh request app (A9), dibuat di wiring.
  app.route('/', createAiSuggestRoute({
    db, jwtSecret: deps.jwtSecret, encryptionKey: deps.encryptionKey, ...deps.aiSuggestDeps,
  }));
  // Satu instance service+limiter untuk seluruh request app (B7); produksi tidak
  // menginjeksi himpunan aktivasi B14 (COMPLIANCE_LIVE_PROVIDERS = kosong).
  app.route('/', createAiComplianceRoute({
    db, jwtSecret: deps.jwtSecret, encryptionKey: deps.encryptionKey,
    service: deps.aiComplianceService, ...deps.aiComplianceDeps,
  }));
  app.route('/', createAiModelDefaultsRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createMediaDefaultsRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createMediaProviderConfigRoute({
    db, jwtSecret: deps.jwtSecret, encryptionKey: deps.encryptionKey,
  }));
  app.route('/', createSignaturesRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createApprovedAppsRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createOrgPortabilityReadRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createStockMediaRoute({ db, jwtSecret: deps.jwtSecret, service: deps.stockMediaService }));
  app.route('/', createApiKeyRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createAnnouncementsRoute({ db, jwtSecret: deps.jwtSecret }));
  // Batch read lebih dulu dari `/media/designs/:id` (4m) agar tidak tertangkap param dinamis.
  app.route('/', createStudioCatalogRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createStockImportRoute({ db, jwtSecret: deps.jwtSecret, service: deps.stockImportService }));
  // Framework OAuth2 host-tetap 4al: satu route factory per provider, dedupe by identifier
  // sehingga override test (`tumblrOAuthService`) tetap menang tanpa duplikat path.
  const oauthServices = new Map<string, HostPinnedOAuth2Service>();
  const oauthDeps = {
    credentials: new ChannelCredentialsService(db, deps.encryptionKey),
    integrations: new IntegrationService(db, deps.encryptionKey),
    cache: cacheStore,
  };
  for (const service of [
    new TumblrOAuthService(oauthDeps),
    new KickOAuthService(oauthDeps),
    new RedditOAuthService(oauthDeps),
    new SlackOAuthService(oauthDeps),
    ...(deps.tumblrOAuthService ? [deps.tumblrOAuthService] : []),
    ...(deps.oauth2Services ?? []),
  ]) {
    oauthServices.set(service.spec.identifier, service);
  }
  for (const service of oauthServices.values()) {
    app.route('/', createOAuth2ConnectRoute({ db, jwtSecret: deps.jwtSecret, service }));
  }
  // G2a Mastodon-API: connect POST dua endpoint, satu CacheStore bersama dengan pilot.
  app.route('/', createG2MastodonConnectRoute({
    db, jwtSecret: deps.jwtSecret,
    service: deps.g2MastodonConnectService ?? new G2MastodonConnectService({
      cache: cacheStore, integrations: oauthDeps.integrations,
    }),
  }));
  app.route('/', createG2MisskeyConnectRoute({
    db, jwtSecret: deps.jwtSecret,
    service: deps.g2MisskeyConnectService ?? new G2MisskeyConnectService({
      cache: cacheStore, integrations: oauthDeps.integrations,
    }),
  }));
  // Framework dua-langkah cache-only (T1–T13): TIDAK ada baris integrasi sebelum /select.
  app.route('/', createTwoStepConnectRoute({
    db, jwtSecret: deps.jwtSecret,
    service: deps.facebookConnectService ?? new TwoStepOAuth2Service({
      spec: FACEBOOK_TWO_STEP_SPEC,
      credentials: oauthDeps.credentials,
      integrations: oauthDeps.integrations,
      cache: cacheStore,
      egress: createFacebookAssetEgress({}),
      encryptionKey: deps.encryptionKey,
    }),
  }));
  app.route('/', createDesignBatchReadRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createDesignRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createDesignTemplateRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createAutopostRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createWebhookRoute({ db, jwtSecret: deps.jwtSecret, webhookDispatcher }));
  app.route('/', createBrandRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createPromptRoute({ db, jwtSecret: deps.jwtSecret }));
  app.route('/', createStorageRoute({ db, jwtSecret: deps.jwtSecret, encryptionKey: deps.encryptionKey }));
  app.route('/', createCommsConfigRoute({ db, jwtSecret: deps.jwtSecret, encryptionKey: deps.encryptionKey }));
  app.route('/', createVpnConfigRoute({ db, jwtSecret: deps.jwtSecret, encryptionKey: deps.encryptionKey }));
  app.route('/', createContentPackConfigRoute({ db, jwtSecret: deps.jwtSecret, encryptionKey: deps.encryptionKey }));

  app.notFound((c: AppContext) =>
    failure(c, 404, 'NOT_FOUND', 'Halaman atau layanan yang Anda cari tidak ditemukan.'),
  );
  app.onError(handleError);

  return app;
}
