# Arsitektur sistem — Penglaris AI

Dokumen ini menjelaskan sistem **yang benar-benar berjalan** di stack Bun/Hono/Drizzle.
Setiap klaim merujuk ke file:line aktual; bila bertentangan dengan `plan/` atau
artefak lama, kode yang menang. Aturan pengembangan ada di
[`AGENTS.md`](./AGENTS.md) dan [`agents/README.md`](./agents/README.md).

## Layout & workspace

Root `package.json:17-22` mendeklarasikan workspaces Bun
`["apps/api", "apps/web", "packages/db", "packages/domain"]` dengan lock
`bun.lock`; dependencies root kosong, devDependencies hanya `eslint`,
`prettier`, `typescript`, scripts root hanya `build`/`test` yang mendelegasikan
(`package.json:23-34`).

- `apps/api` — Hono API; `createApp(deps)` merakit seluruh route, middleware,
  dan satu instance bersama `NotificationService`, `WebhookDispatchService`,
  `ChannelCredentialsService`, `IntegrationService`, `InMemoryCacheStore`
  (`apps/api/src/app.ts:107-199`). Entry produksi `apps/api/src/index.ts:28-79`
  membuka `Bun.serve` pada `PORT ?? 3000`, menjalankan `applyMigrations` +
  `seedRbacCatalog`, merakit `ProviderPublisher` + `JobRunner`, lalu start
  runner bila `JOBS_ENABLED !== 'false'`.
- `apps/web` — Vite 6 / React 19 / React Router 7 / Tailwind 4; dev port 5174
  strict dengan proxy `/api` → `VITE_API_PROXY_TARGET` (default
  `http://localhost:3000`) dan rewrite buang `/api` (`apps/web/vite.config.ts:5-29`).
- `packages/db` — schema Drizzle SQLite, klien lokal `bun:sqlite`, seed,
  migrasi SQL; satu-satunya tempat API Bun-specific pada lapisan data
  (`packages/db/src/client.ts:1-29`).
- `packages/domain` — `CacheStore` + `InMemoryCacheStore` + `AppError` + tipe
  envelope, bebas runtime (`packages/domain/src/index.ts:1-8`).

Tidak ada NestJS, Prisma, Inngest, Redis, Next.js, atau pnpm di stack baru.

## Alur request

1. `requestIdMiddleware` menandai tiap request (`apps/api/src/app.ts:113`,
   `middleware/request-id.ts`), dipakai `success()`/`failure()`
   (`lib/envelope.ts:6-38`).
2. `csrfGuard` global melindungi `POST/PUT/PATCH/DELETE` cookie-auth lewat
   double-submit `csrf_token` cookie vs header `x-csrf-token`
   (`apps/api/src/app.ts:114`, `middleware/csrf-guard.ts:7-36`);
   `/auth/register` & `/auth/login` dikecualikan; Bearer/header `auth` dibebaskan.
3. Route memasang `authGuard({db, jwtSecret})`: JWT HS256 + `exp` wajib
   (`lib/jwt.ts:7-36`), identitas diambil ulang dari tabel `users`
   (`middleware/auth-guard.ts:21-65`), sliding access cookie bila mendekati
   kedaluwarsa 7 hari (`auth-guard.ts:19,55-58`).
4. Konteks org diturunkan dari keanggotaan aktif terverifikasi, bukan input
   mentah: `resolveOrgContext` memvalidasi kandidat `X-Org-Id` / `showorg` /
   cookie `showorg` terhadap `userOrganizations` milik user
   (`lib/org-context.ts:9-43`), atau route mengikat org lewat membership
   (`routes/organizations.ts:16-23`).
5. Gate opsional ortogonal: `requirePermission(db, resource, action)` → **403**
   (`middleware/rbac.ts:19-78`, katalog 18 resource × 5 action = 90 di
   `packages/db/src/seed/rbac.ts:9-34`; `isSuperAdmin` bypass RBAC);
   `billingGuard(db, {creditType?})` → **402** bila tanpa langganan/trial aktif
   atau kredit kurang (`middleware/billing.ts:17-55`; `isBillingEnabled()`
   dari `BILLING_ENABLED`, `lib/config.ts:12-14`).
6. Body divalidasi `parseJson` Zod `.strict()` → 400 untuk field asing
   (`lib/validation.ts:6-19`).
7. Route memanggil service, service memakai Drizzle `LocalDbClient`, lalu
   mengembalikan `success()`; error ditangani `handleError` → envelope
   `failure()` dengan pesan generik aman (`middleware/error-handler.ts:18-46`).

## Identitas, sesi & RBAC

- `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`,
  `GET /auth/me` (`routes/auth.ts:33-66`). Password PBKDF2-SHA256 210.000
  iterasi + perbandingan constant-time (`lib/crypto.ts:1-55`).
- Cookie: `auth` & `refresh_token` HttpOnly, `csrf_token` non-HttpOnly,
  `showorg`; `Secure` + `SameSite=None` hanya bila `NODE_ENV=production`
  (`lib/cookies.ts:4-63`).
- Refresh token disimpan sebagai `sha256Hex` di `sessions.tokenHash`;
  rotasi menyimpan hash lama di `previousTokenHash`, reuse hash terrotasi
  mencabut sesi, logout mencatat `revokedAt`
  (`services/auth-service.ts:28-42,87-149`).
- Peran org `appRoles`/`appRolePermissions`/`permissions` (5 peran sistem,
  90 permission) ditanam idempoten oleh `seedRbacCatalog`
  (`packages/db/src/seed/rbac.ts:34-162`).

## Skema database per klaster

100 deklarasi `sqliteTable` di `packages/db/src/schema/*.ts` (99 tabel
snake_case + `StripeEvent` dari `paymentEvents` di `billing.ts:71`), seluruhnya
terbit dalam 2 file migrasi `packages/db/drizzle/0000_boring_rafael_vega.sql`
dan `0001_peaceful_salo.sql`:

| File | Jumlah | Tabel utama |
|---|---|---|
| `schema/identity.ts` | 12 | `organizations`, `users`, `userProfiles`, `appRoles`, `permissions`, `appRolePermissions`, `userOrganizations`, `sessions`, `usedCodes`, `apiKeys`, `authTokens`, `authProviderConfigs` |
| `schema/channels.ts` | 15 | `orgProviderConfigurations`, `integrations`, `oauthApps`, `oauthAuthorizations`, `instanceIdentity`, `federationGrants`, `featuredProviders`, `orgDefaultModels`, `orgShortLinkConfigs`, `shortLinks`, `shortLinkSnapshots`, `orgVpnConfigs`, `commsProviderConfigs`, `commsUserLinks`, `contentPackConfigs` |
| `schema/scheduling.ts` | 14 | `posts`, `tags`, `tagsPosts`, `sets`, `autoPosts`, `plugs`, `mentions`, `errors`, `watchedAccounts`, `watchedAccountMetrics`, `campaigns`, `campaignNotes`, `campaignNoteReactions`, `campaignItems` |
| `schema/media.ts` | 24 | `fileFolders`, `storageProviderConfigs`, `files`, `multipartUploads`, `mediaProviderConfigs`, `aiSystemSettings`, `aiOrgProviderConfigs`, `aiSpendLogs`, `aiBrandProfiles`, `aiPromptTemplates`, `aiSettingsAudits`, `aiMediaJobs`, `aiPromptLibraryItems`, `aiContentIndexes`, `designBatches`, `designTemplateFolders`, `designs`, `designVersions`, `designShares`, `designShareComments`, `designTemplates`, `designerRecentOpens`, `aiDesignerSessions`, `aiDesignerMessages` |
| `schema/misc.ts` | 16 | `webhooks`, `integrationsToWebhooks`, `auditLogs`, `announcements`, `templateStoreSubmissions`, `templateStoreRegistrations`, `templateStorePairings`, `migrationLedger`, `inngestFunctionRuns`, `orgPortabilityJobs`, `mastraMessages`, `mastraResources`, `mastraScorers`, `mastraThreads`, `mastraTraces`, `mastraWorkflowSnapshot` |
| `schema/notifications.ts` | 6 | `notifications`, `notificationReads`, `notificationPreferences`, `notificationDigestQueue`, `pushTokens`, `emailLogs` |
| `schema/engagement.ts` | 4 | `comments`, `socialComments`, `postCommentReads`, `signatures` |
| `schema/analytics.ts` | 6 | `analyticsSnapshots`, `postAnalyticsSnapshots`, `analyticsAnomalies`, `analyticsAlertRules`, `analyticsShares`, `popularPosts` |
| `schema/billing.ts` | 3 | `credits`, `subscriptions`, `StripeEvent` (`paymentEvents`) |

Klien `createLocalDb({path?})` memakai `process.env.DB_PATH ?? ':memory:'`
dan `drizzle-orm/bun-sqlite` (`packages/db/src/client.ts:20-29`). Seluruh
definisi sengaja bebas API `bun:sqlite` agar dapat dipakai ulang oleh
`drizzle-orm/d1`; `applyMigrations(sqlite)` menjalankan SQL ter-commit dengan
`PRAGMA foreign_keys = ON` (`packages/db/src/testing/migrate.ts:6-19`).
Lihat [`agents/database.md`](./agents/database.md).

## Publisher, OAuth & egress

- Kontrak `PostPublisher.publish(post, integration, credentials) →
  {releaseURL?, externalId?}`; tanpa publisher terkonfigurasi,
  `UnconfiguredPostPublisher` **gagal jujur** (`services/post-publisher.ts:12-37`).
  `ProviderPublisher` memilih berdasarkan `integration.providerIdentifier`
  (`services/provider-publisher.ts:5-12`); wiring produksi di
  `apps/api/src/index.ts:43-62`.
- Publisher yang benar-benar terpasang: **Tumblr, Kick, Reddit, Slack,
  Mastodon family** (mastodon/akkoma/friendica/gotosocial), **Misskey family**
  (misskey/sharkey), **Facebook two-step**, **Medium, Dev.to, Hashnode,
  Bluesky**. Daftar ini batas yang boleh diklaim; semua channel lain
  scope-cut permanen.
- Bukti `PUBLISHED` di `JobRunner.processClaimed`: `claimDuePost` mengunci
  `QUEUE → PUBLISHING` secara atomik (`services/job-runner.ts:56-70`); sebelum
  UPDATE `PUBLISHED`, wajib ada `releaseURL` HTTPS valid **dan** `externalId`
  dari respons tervalidasi, jika tidak → jalur `ERROR`
  (`job-runner.ts:127-162`). Satu UPDATE atomik menulis `state`,
  `releaseURL`, `releaseId`, `error=null`.
- OAuth host-pinned: tabel spec satu file per keluarga
  (`lib/oauth2-providers.ts:77,109,165,259`; `lib/facebook-two-step.ts:55`;
  `lib/g2-mastodon.ts:49`; `lib/g2-misskey.ts:22`) dipasang lewat satu factory
  `createOAuth2ConnectRoute` per provider (`app.ts:169-180`). Facebook
  two-step **cache-only**: tidak ada baris integrasi sebelum `/select`
  (`services/two-step-connect-service.ts`, `app.ts:188-198`). G2 Mastodon/
  Misskey memvalidasi hostname instance dinamis melalui
  `normalizeG2InstanceHost` (`lib/g2-instance-host.ts:11-35`).
- Semua egress melewati `safeFetch` (`lib/safe-fetch.ts:261-390`) dengan
  transport undici DNS-pinned (`lib/undici-transport.ts:20-22`), host literal,
  no-follow 3xx untuk POST publisher, timeout/`maxBytes` eksplisit, dan
  `allowLoopbackHttp` hanya opt-in.

## AI suggest & compliance

- `AI_PROVIDER_CATALOG` 31 entri read-only, `version=v1`, `lifecycle=active`
  (`lib/ai-provider-catalog.ts:11-60`); `assertProviderWritable` menolak
  `retired` (410) dan `deprecated` (400) untuk konfigurasi baru
  (`lib/provider-lifecycle.ts:16-24`).
- **AI-off:** kredensial AI BYOK per-org tersimpan terenkripsi `v2:` di
  `aiOrgProviderConfigs`; tidak ada env AI-key fallback apa pun. Tanpa baris
  aktif untuk org → AI mati.
- `POST /ai/suggest`: executor tunggal 5 provider pilot
  `{apertus, kimi, zai, nvidia, demonroute}` (`services/ai-suggest-service.ts:16-95`);
  throttle 60/menit per org, caps dua lapis dengan buffer 30× dari ceiling
  per-call, egress literal, timeout 30 s, `maxBytes` 256 KiB, pencatatan spend
  (`ai-suggest-service.ts:90-95,122-128,250-351`). Single-process; scale-out
  butuh hard gate baru.
- `POST /ai/compliance`: tabel spec sendiri himpunan `{kimi, zai, nvidia,
  demonroute}` (apertus absen), throttle 30/menit per org, caps dengan
  null-ganda AI-off, `response_format: json_object`, spend untuk setiap 2xx
  (`services/ai-compliance-service.ts:15-28,95,141-148,178,322-540`).
  Mekanisme aktivasi B14 `COMPLIANCE_LIVE_PROVIDERS` **KOSONG** di produksi
  → permukaan ini inert/AI-off sampai smoke live `response_format` dicatat PM.
- `GET /media/studios/catalog`: 34 studio / 71 tab / 398 field descriptor dari
  modul statis `lib/studio-descriptor-registry.ts:STUDIO_DESCRIPTOR_CATALOG`
  (read-only; **bukan** eksekusi studio).

## Job, webhook & notifikasi

- `JobRunner` in-process `setInterval` (`services/job-runner.ts:265-275`),
  interval default 15.000 ms dan batch 5 (`lib/job-config.ts:1-18`),
  `JOBS_ENABLED`, ledger `inngestFunctionRuns` untuk idempotensi lokal
  (`job-runner.ts:22,79-92`). Tidak ada Inngest/Redis/BullMQ.
- `WebhookDispatchService` aktif lewat `safeFetch` S7:
  `User-Agent: Penglaris-Webhooks/1.0`, tanda tangan HMAC
  `X-Penglaris-Signature` (`services/webhook-dispatch-service.ts:23,86-105`),
  pesan test ping `:169`, 3xx tidak diikuti dan bukan delivery, timeout +
  `maxBytes` 1 MiB eksplisit, tanpa `allowLoopbackHttp`/`ipFamily` di produksi.
- **Notifikasi — chokepoint tunggal** (menggantikan panduan lama yang telah
  dihapus): feature code dilarang menulis tabel `notifications`/
  `notification_reads` atau mengirim email/push sendiri; seluruh notifikasi
  user-facing wajib melalui `NotificationService.notify`
  (`services/notification-service.ts:34-50`, satu instance di
  `app.ts:129-132`). 10 kategori lockstep di `lib/notifications.ts:4-10`:
  `post_published`, `post_failed`, `channels`, `comments`, `budget`, `media`,
  `announcements`, `streak`, `agent`, `analytics`. Preferensi per user
  (`notificationPreferences`) memakai 3 kanal `email`, `push`, `inApp` dengan
  `DEFAULT_MASTERS` dan `DEFAULT_CATEGORY_TOGGLES`
  (`lib/notifications.ts:12-33`); `isChannelEnabled` = master ∩ kategori ∩
  batas pemanggil (`lib/notifications.ts:38-55`). **Realisasi port saat ini
  hanya record in-app** — email/push/comms eksternal sengaja tidak dikirim
  agar tidak mengklaim pengiriman yang tidak terjadi
  (`services/notification-service.ts:43-49`).

## Cache, media & telemetri

- `CacheStore` (`get/set/delete` + `ttlSeconds`) dipakai bersama untuk OAuth
  state, G2 connect, dan two-step Facebook; implementasi lokal
  `InMemoryCacheStore` (`packages/domain/src/cache.ts:1-12`,
  `memory-cache-store.ts:1-30`), satu instance di `app.ts:111,112`.
- Media lokal: `getMediaStorageDir()` default `apps/api/data/media`,
  `MAX_FILE_SIZE_MB` default 25, whitelist MIME tanpa SVG, `Bun.write` /
  `Bun.file` / `unlink` (`lib/media-storage.ts:8-29,77-92`).
- Rate limit publik in-memory berbasis hash token + IP
  (`lib/public-rate-limit.ts:1-30`); `handleError` mencatat hanya
  `requestId` + `error.name` tanpa body/secret/PII
  (`middleware/error-handler.ts:45-46`).

## Status Cloudflare & pekerjaan port terpisah

`apps/web/wrangler.toml` (`pages_build_output_dir = "./dist"`) terbukti jalan
di `wrangler pages dev` lokal HTTP 200. `apps/api/wrangler.toml` berisi
binding placeholder D1 (`DB`), KV (`CACHE`), R2 (`MEDIA`), Queue (`JOB_QUEUE`)
— **belum ada provisioning dan tidak ada deploy**.

Runtime `workerd` untuk API **ditunda eksplisit**. Penghalang dari kode aktual:

1. `bun:sqlite` through `@penglaris/db` (`packages/db/src/client.ts:1-2`).
2. Entry IIFE `Bun.serve` di `apps/api/src/index.ts:69-75`.
3. Pinning DNS bergantung pada undici npm + `node:dns/promises`
   (`lib/undici-transport.ts`, `lib/safe-fetch.ts:163-190`) karena bare import
   `undici` jatuh ke shim Bun.
4. `Bun.write`/`Bun.file` pada `lib/media-storage.ts:77-92`.
5. `setInterval` JobRunner in-process (`services/job-runner.ts:265-275`).

Port yang dibutuhkan pada fase terpisah: driver D1 untuk `LocalDbClient`,
adapter KV implementasi `CacheStore`, `safeFetch` berbasis `fetch` Workers
dengan pinning yang setara, penyimpanan media R2, serta Queues/cron untuk
job dan webhook. **Tidak ada deploy atau kredensial Cloudflare yang dipakai.**
