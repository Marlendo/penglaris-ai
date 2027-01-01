# PM 0001 — Inventory Porting (data aktual, sumber untuk Phase 3–5)

Tanggal inventory: saat PM 0001 berjalan. Sumber: `libraries/nestjs-libraries/src/database/prisma/schema.prisma`, `apps/backend/src/**`, `apps/frontend/src/app/**`.

## Schema Prisma lama

- **106 model+enum** terhitung (`grep -c "^model \|^enum "`), 8 enum bernama:
  `StorageProviderType, State, SubscriptionTier, Provider, CreationMethod, ShortLinkPreference, AnnouncementColor, CampaignEntityType`.
- Model (urutan schema): Organization, Tags, TagsPosts, User, UsedCodes, UserOrganization, File, Credits, Subscription, PaymentEvent, Integration, AnalyticsSnapshot, PostAnalyticsSnapshot, AnalyticsAnomaly, AnalyticsAlertRule, AnalyticsShare, FeaturedProvider, Signatures, Comments, Post, SocialComment, PostCommentRead, Notifications, NotificationRead, NotificationPreference, NotificationDigestQueue, PushToken, Plugs, PopularPosts, Webhooks, AutoPost, Sets, Errors, Mentions, FileFolder, StorageProviderConfig, OrgProviderConfiguration, AuditLog, mastra_messages, mastra_resources, mastra_scorers, mastra_threads, mastra_traces, mastra_workflow_snapshot, OAuthApp, OAuthAuthorization, InstanceIdentity, FederationGrant, AISystemSettings, AISpendLog, AIOrgProviderConfig, OrgDefaultModel, OrgShortLinkConfig, ShortLink, ShortLinkSnapshot, ApiKey, AppRole, Permission, AppRolePermission, TemplateStoreSubmission, TemplateStoreRegistration, TemplateStorePairing, UserProfile, Session, AuthProviderConfig, MediaProviderConfig, OrgVpnConfig, CommsProviderConfig, CommsUserLink, ContentPackConfig, AIBrandProfile, AIPromptTemplate, AISettingsAudit, AIMediaJob, AIPromptLibraryItem, AIContentIndex, Announcement, MultipartUpload, WatchedAccount, WatchedAccountMetric, Campaign, CampaignNote, CampaignNoteReaction, CampaignItem, Design, DesignBatch, DesignVersion, DesignShare, DesignShareComment, DesignTemplate, DesignerRecentOpen, DesignTemplateFolder, AiDesignerSession, AiDesignerMessage, EmailLog, MigrationLedger, InngestFunctionRun, OrgPortabilityJob.

### Pemetaan domain → urutan porting (Phase 3 schema, Phase 4 logic)

| Klaster | Model kunci | Sub-phase porting |
|---|---|---|
| Identity/org/RBAC | User, UserProfile, Organization, UserOrganization, AppRole, Permission, AppRolePermission, Session, UsedCodes | 4a (pertama — fondasi auth) |
| Billing | Credits, Subscription, PaymentEvent | 4a bersama identity (gate 402) |
| Scheduling/publishing | Post, Sets, AutoPost, Tags(+TagsPosts), Mentions, Plugs, WatchedAccount(+Metric) | 4b |
| Channels & credentials | Integration, OrgProviderConfiguration, OAuthApp, OAuthAuthorization, OrgDefaultModel, FeaturedProvider, InstanceIdentity, FederationGrant | 4c |
| Media & AI designer | File, FileFolder, MultipartUpload, MediaProviderConfig, StorageProviderConfig, Design*, AiDesignerSession/Message, AIMediaJob, AIOrgProviderConfig, AISpendLog, AISystemSettings, AISettingsAudit, AIBrandProfile, AIPromptTemplate, AIPromptLibraryItem, AIContentIndex | 4d |
| Komentar & engagement | Comments, SocialComment, PostCommentRead, Signatures | 4b/4d menyusul post |
| Notifikasi | Notifications, NotificationRead, NotificationPreference, NotificationDigestQueue, PushToken, EmailLog | 4e |
| Analytics | AnalyticsSnapshot, PostAnalyticsSnapshot, AnalyticsAnomaly, AnalyticsAlertRule, AnalyticsShare, PopularPosts | setelah 4b |
| Shortlink | OrgShortLinkConfig, ShortLink, ShortLinkSnapshot | 4c menyusul channels |
| Comms & VPN/content-pack | CommsProviderConfig, CommsUserLink, OrgVpnConfig, ContentPackConfig | 4c per provider existing |
| Campaigns | Campaign, CampaignNote, CampaignNoteReaction, CampaignItem | 4f |
| Misc/platform | ApiKey, AuditLog, Webhooks, Errors, Announcement, TemplateStore*, MigrationLedger, InngestFunctionRun, OrgPortabilityJob, mastra_* (threads/messages/traces/scorers/resources/workflow_snapshot) | terakhir; `mastra_*` adalah tabel internal agent framework — diputuskan PM per kebutuhan port agent chat, tidak dibawa membabi-buta |

Catatan konversi PM (Phase 3): enum Prisma → text + TS union + check SQLite; relasi wajib/`onDelete` diterjemahkan sadar; model yang khusus engine Postgres (bila ada) ditandai saat terjemahan per domain, bukan ditebak sekarang.

## Controller lama (75 file `*.controller.ts`)

Domain routes di `apps/backend/src/api/routes/`: admin-defaults, admin-notifications, admin.orgs, ai-designer, ai-moderate, ai-settings, ai-user, announcements, api-keys, approved-apps, auth, autopost, billing, brands, campaigns, channel-config.per-tenant, comms-oauth, comms-settings, comms-webhooks, content-pack, copilot, dashboard, deepgram, design, design-share, email-webhooks, enterprise, federation, files, health, heygen, integrations, media, media-defaults, media-jobs-webhook, media-provider, media-studio, meta-callbacks, monitor, no.auth.integrations, notifications, oauth, oauth-app, org-ai-settings, org-import, org-portability, org-shortlink-settings, org-vpn-settings, organizations, payments.webhooks, posts, providers, public, public-catalog, rag, replicate-studio, roles, root, sets, settings, setup, signature, social-comments, stock-media, storage, stripe, template-store, users, webhooks (+ Inngest handler di `apps/backend/src/api/controllers/inngest`, public-api routes terpisah di `apps/backend/src/public-api/`).

Pemetaan ke Hono (Phase 4): satu file route Hono per domain di atas, urutan mengikuti klaster schema di tabel atas. Route publik (`public`, `public.*` di public-api, `design-share`, `signature`) diprioritaskan prerender/akses tanpa auth sesuai perilaku existing-nya.

## FE lama (127 `page.tsx`)

Di `apps/frontend/src/app/**`: route group `(app)` (site, auth, setup, no-workspace), `(extension)`, `(provider)`, `share`, dll — total 127 page. Phase 5 memetakan tiap page.tsx → route React Router secara mekanis (nama folder → path), komponen di bawahnya dipindah apa adanya sebisa mungkin. Daftar lengkap per area di-generate ulang saat Phase 5 dimulai (`find apps/frontend/src/app -name page.tsx`) karena pohon route adalah SSOT-nya, bukan daftar manual ini.

## Status eksekusi

- Phase 1–2 BE: sub-agent dev-be berjalan (`plan/_sessions.md`).
- Phase 1 FE: sub-agent dev-fe berjalan (`plan/_sessions.md`).
- Inventory ini adalah bahan Phase 3 (schema) dan Phase 4/5 — ditulis PM sementara sub-agent jalan, tanpa menyentuh workdir mereka.
