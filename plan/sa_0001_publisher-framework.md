# SA 0001 — Kerangka Publisher + OAuth Channel (Fondasi Eksekusi Postingan Sungguhan)

Mode: targeted (kontrak publisher/OAuth per penugasan PM). Read-only: tanpa coding, tanpa edit produk, tanpa commit.
Sumber utama: kode aktual legacy (`libraries/providers/**`, `libraries/nestjs-libraries/**`, `apps/backend/**`) dan port baru (`apps/api/**`, `packages/db/**`, `packages/domain/**`), diverifikasi langsung — bukan dari laporan fase.

## Ringkasan keputusan (untuk PM)

1. **Pilot yang direkomendasikan: Tumblr** (`libraries/providers/tumblr/src/v1/social.adapter.ts`, 211 baris utuh). Alasan terukur di §3.1 — koreksi sadar atas intuisi "adapter terkecil": Mastodon-family memang adapter per-package terkecil (51–54 baris), tetapi pola *connect*-nya adalah yang terberat (dynamic client registration ke host arbitrer pilihan user). Tumblr adalah OAuth2 `authorization_code` + `refresh_token` standar, host tetap, tanpa langkah pemilihan halaman, dan `post()`-nya menolak diam-diam bila provider tidak mengembalikan postId.
2. **Perubahan schema untuk pilot: TIDAK ADA.** Kolom yang dibutuhkan sudah ada di port (§3.4, dengan bukti per kolom). OAuth `state` adalah data ephemeral → `CacheStore`, bukan tabel. Satu kebutuhan schema masa depan dicatat eksplisit (tabel percobaan publish untuk jendela crash) — bukan bagian pilot.
3. **Risiko P1 teratas (§4):** (a) race rotasi refresh-token, (b) pemasangan `safeFetch` publisher tanpa kontrak S7 (terutama milestone media), (c) jendela crash in-process: POST ke provider berhasil tetapi proses mati sebelum DB ditulis → duplikat saat retry manual (legacy dimitigasi memoization step Inngest; port tidak punya primitif itu).
4. **Pecahan sesudah pilot (§6):** batch OAuth2 host-tetap → keluarga instance-Dynamic (Mastodon-API ×4–5 identifier satu adapter, lalu Misskey-API) → batch direct API-key/token → OAuth2 dengan pemilihan aset (`isBetweenSteps`) → bespoke berat per-channel.
5. **Satu pengetatan runner wajib masuk pilot:** runner port saat ini menandai `PUBLISHED` walau publisher mengembalikan `{}` tanpa `releaseURL`, dan tidak menulis `releaseId` (§2.2). Kontrak pilot: `releaseURL` wajib non-kosong + `externalId` ditulis ke `releaseId`; selain itu `ERROR` jujur.

---

## 1. Jalur legacy aktual (file:line)

### 1.1 Resolusi kredensial — `IntegrationManager.getClientInformation`

`libraries/nestjs-libraries/src/integrations/integration.manager.ts:362-398`:

- Urutan tegas (komentar kode :357-361): kredensial org **hanya** lewat `configId` eksplisit yang terikat pada integration (`getClientInfoById`, :380-384) — fallback "primary config by-identifier" sudah dihapus. Tanpa `configId` yang menghasilkan `client_id`/`token`, urutan berikutnya adalah **env OAuth-app platform** (`getEnvClientInfo`, :388-391) — live per-request, tidak pernah dipersist; tanpa org pun hanya env yang dibaca (:394-397).
- `requireClientInformation` (:425-431) melempar `ProviderNotConfiguredError` bila keduanya kosong.
- Token akses akun **bukan** bagian clientInformation: ia hidup di kolom `Integration.token` dan dibaca terpisah oleh jalur publish (`post.activity.ts:551-553`, `integration.token`), clientInformation hanya membawa `client_id/client_secret/token bot/instanceUrl/configId` (`libraries/providers/kernel/src/domains/social-provider.ts:14-25`).
- Provider yang memakai instance dinamis (Mastodon dkk.): instance + kredensial app per-instance terenkripsi di `Integration.customInstanceDetails` dan **menang** atas clientInformation statis (`integration.manager.ts:409-423`, `mergeExternalInstanceDetails`).

### 1.2 Kontrak adapter channel (`SocialProvider`) dan seberapa seragamnya

Antarmuka lengkap di `libraries/providers/kernel/src/domains/social-provider.ts:247-300`, diturunkan dari tiga sub-antarmuka:

| Potongan | Metode | Lokasi |
|---|---|---|
| Auth | `authenticate({code, codeVerifier, refresh?})`, `refreshToken()`, `reConnect?()`, `generateAuthUrl()` → `{url, codeVerifier, state}` | :27-72, :80-84 |
| Publish | `post(id, accessToken, postDetails, integration, clientInformation?) → PostResponse[]` | :112-130 |
| Komentar | `comment?()`, `fetchComments?()`, `replyToComment?()`, `likeComment?()` (opsional) | :121-199 |
| Payload | `PostDetails {id, message, settings, media?, poll?, firstComment?}`; `PostResponse {id, postId, releaseURL, status}` | :132-159 |
| Metadata channel | `identifier`, `editor`, `scopes`, `isBetweenSteps`, `maxConcurrentJob`, `maxLength()`, `checkValidity()`, `setupDescriptor` (`authType: oauth1\|oauth2\|token\|direct`) | :247-300, :232-245 |

**Inventaris aktual:** 45 package `libraries/providers/<id>/src/v1/social.adapter.ts` (cocok `libraries/providers/PROVIDERS_INVENTORY.md:14` `social=45`; daftar :136-180). Pola yang benar-benar seragam hanyalah **kontrak antarmuka + kelas dasar**, bukan perilakunya. Bukti distribusi dari kode aktual:

- `authType` (dari `setupDescriptor` tiap adapter): **oauth2 = 20, direct = 21, token = 3, oauth1 = 1** (total 45).
- Kelas dasar: `SocialAbstract` untuk 36 adapter; keluarga bersama hanya untuk sisanya — `MastodonProvider` base (`libraries/providers/kernel/src/domains/social-families/mastodon-base.ts`, 569 baris) dipakai mastodon/akkoma/friendica/gotosocial (adapter-package masing 51–54 baris, hanya override identifier/limit/descriptor); `MisskeyProvider` base (`social-families/misskey-base.ts`, 596 baris) dipakai misskey/sharkey; `InstagramProvider` (`social-families/instagram-base.ts`, 1242 baris) untuk instagram; `LinkedinProvider(Base)` (`social-families/linkedin-base.ts`, 1180 baris) untuk linkedin/linkedin-page.
- `SocialAbstract.fetch()` adalah satu-satunya jalur egress bersama: dispatcher SSRF aman per koneksi (undici), jalur VPN per-channel, timeout default 30 dtk, normalisasi multipart manual, klasifikasi error 429/5xx → retry ≤3× dengan jeda 5 dtk, 401 → `RefreshTokenError`, selain itu `BadBodyError` (`libraries/providers/kernel/src/domains/social-base.ts:262-393`). Primitif keamanannya di-inject dari Nest via `setSocialFetchPorts` (:24-57) — inilah yang membuat kernel legacy **tidak berdiri sendiri** di luar runtime Nest.
- Ukuran adapter membuktikan bespoke-ness: rentang 51 baris (keluarga) sampai 1.180 baris (`tiktok`), 1.114 (`x`, satu-satunya OAuth1), 1.061 (`bluesky`, XRPC + upload video), 1.023 (`facebook`), 975 (`linkedin-page`), 974–855 (`discord` 671, `youtube` 855, `threads` 861).

### 1.3 Alur publish Inngest (`post/publish`)

Fungsi: `apps/backend/src/inngest/functions/post-publish.ts:56-317`; aktivitas berat di `libraries/nestjs-libraries/src/inngest/activities/post.activity.ts`. Urutan aktual:

1. `get-post` (billing gate di dalam aktivitas: tanpa subscription aktif → `false`, `post.activity.ts:216-234`), guard state: event duplikat atas post `PUBLISHED` = no-op, state tak terduga lain → `ERROR` (:72-88); `step.sleep` sampai `publishDate` untuk event terjadwal (:90-96).
2. **Claim atomik** `QUEUE → PUBLISHING` (`claim-publish`, :98-108) lewat repository `claimForPublish` — `updateMany` bersyarat `state='QUEUE', deletedAt=null`, ter-scope org (`libraries/nestjs-libraries/src/database/prisma/posts/posts.repository.ts:610-620`). Inilah penegak exactly-once *klaim*; id event Inngest dibuat unik per pengiriman (`post_<id>_recovery_<uuid>`, `post.activity.ts:198-203`) mengikuti invariant "idempotency event-unique".
3. Guard berurutan: post hilang → `ERROR`; `integration.refreshNeeded` → notifikasi `refresh` + `ERROR 'Refresh channel needed'` (`post-publish.ts:122-142`); `integration.disabled` → notifikasi + `ERROR` (:144-164); post terhapus setelah claim → bail diam tanpa `ERROR`/notifikasi palsu (`post.activity.ts:286-303`).
4. Thread: item pertama via `postSocial`, sisanya via `postComment` berurutan dengan jeda `delay` (:176-216). `postSocial` (`post.activity.ts:464-584`): billing ulang (:469-477), **baca ulang token terdekripsi dari DB** ` _withDecryptedIntegration` agar secret tidak masuk step state (:479-480), resolusi adapter ter-pin versi (`getSocialIntegration(identifier, orgId, providerVersion)`, :482-486), UTM campaign (:505-510), `stripHtmlValidation` per `editor` adapter (:514-521), `updateMedia` (resolusi path lokal→URL + konversi JPEG bila adapter minta, :523-528), guard poll tak-terdukung → gagal keras non-retryable (:536-538), circuit-breaker per provider×org (:540-569), lalu `getIntegration.post(internalId, token, payload, integration, clientInformation)` dalam konteks dispatcher VPN per-channel (:550-558).
5. Sukses: `updatePost` menulis `state=PUBLISHED, releaseURL, releaseId=postId` ter-scope org (`posts.repository.ts:570-584`; dipanggil `post-publish.ts:218-225`), notifikasi `post_published` (:227-236), lalu first-comment opsional dan webhook `post.published` di step terpisah (:319-394).
6. Gagal: `RefreshTokenError` → step `refresh-token` yang **hanya** mengembalikan sinyal non-secret `{refreshed, expiresIn?}` — token terotasi dipersist ke DB oleh `refreshTokenWithCause`, percobaan ulang membaca ulang dari DB (`post-publish.ts:240-277`; persistennya `refreshTokenWithCause` di `post.activity.ts:818-849`). Gagal lain → `ERROR` (root gagal = seluruh grup; item thread gagal = hanya child itu) + `notify-post-failed` (:279-311).

Token stream tidak pernah masuk step-state Inngest: post di-`slim` sebelum masuk event, token dibaca ulang per langkah publish/refresh/comment (`post.activity.ts:36,315,479-480,822-823`). Port in-process tidak punya batas serialisasi ini — tetapi prinsipnya diwarisi: token hanya hidup di memori proses dan kolom terenkripsi.

### 1.4 OAuth handshake, state, dan token storage legacy

Dua endpoint, dipisah sengaja:

- **Inisiasi** `GET /integrations/social/:integration` (`apps/backend/src/api/routes/integrations.controller.ts:177-261`): billing `@CheckPolicies(..., CHANNEL)` (:178) — **tanpa** dekorator RBAC (celah legacy yang tidak diwarisi port, lihat §3.2). Validasi allowlist provider (:189-195), kredensial wajib kecuali provider `externalUrl`/`direct` (:212-225), `redirectUrl` divalidasi `isAllowedReturnUrl` (:233-235), campaign opsional divalidasi kepemilikan (:227-231). Lalu `IntegrationManager.generateAuthUrl` (`integration.manager.ts:532-610`): untuk provider `externalUrl`, registrasi aplikasi dinamis per-instance terjadi **di sini** (POST `/api/v1/apps` ke host pilihan user yang sudah dinormalisasi https/bare-host, `mastodon-base.ts:94-130`), dan semua konteks disimpan di Redis dengan TTL 3600 dtk per kunci: `config:<state>`, `refresh:<state>`, `onboarding:<state>`, `campaign:<state>`, `redirect:<state>`, `organization:<state>`, `login:<state>` (= codeVerifier), `external:<state>` (JSON kredensial instance) (:580-607). `state` = 128-bit CSPRNG hex (`libraries/providers/kernel/src/domains/social-make-id.ts:12-14` — lengkap dengan peringatan bahwa `makeId(n)` pendek pernah menghasilkan state 24-bit yang bisa ditebak).
- **Callback** `POST /social-connect/:integration` (`apps/backend/src/api/routes/no.auth.integrations.controller.ts:49-339`): controller tanpa sesi cookie; otorisasi = `state` itu sendiri sebagai capability sekali pakai. Billing `@CheckPolicies` (:50). Alur: resolusi org **dari** `organization:<state>` sebelum resolving provider (:69-72) — kunci agar provider BYO/direct tidak 404; baca `login:<state>` (codeVerifier; `'none'` untuk provider `customFields`) (:80-88); **konsumsi semua kunci state sebelum** token exchange (:92-129 — termasuk penghapusan `organization:<state>` kecuali provider dua-langkah yang masih butuh untuk `saveProviderPage`, :116-118); `authenticate()` (:166-173); jalur `reConnect` untuk refresh (:188-208); validasi scope via `NotEnoughScopes` (:212-223, :255-267); lalu `createOrUpdateIntegration` (:289-320) — enkripsi/persist token di service integrasi, `confidence` bentrok billing `412` bila org trailing dan akun pernah terhubung (:278-287).
- **Langkah kedua** (provider `isBetweenSteps`, mis. pemilihan Page/kana) `POST /integrations/provider/:id/connect` (`integrations.controller.ts:78-102`): RBAC `channels:create` + billing, pipe sengaja longgar (`forbidNonWhitelisted:false`) karena FE menyebar param callback provider ke body (:81-86) — pola yang **tidak** diwarisi port (Zod strict, §3.2).

Storage token (Prisma, `libraries/nestjs-libraries/src/database/prisma/schema.prisma`):

| Model | Kolom relevan | Baris |
|---|---|---|
| `Integration` | `internalId`, `organizationId`, `providerIdentifier`, `type`, `token` (terenkripsi), `tokenExpiration?`, `refreshToken?`, `profile?`, `inBetweenSteps`, `refreshNeeded`, `customInstanceDetails?`, `rootInternalId?`, `additionalSettings`, `providerConfigId?`, `providerVersion` | :289-336 (unique `[organizationId, internalId]` :324) |
| `OrgProviderConfiguration` | `identifier`, `name`, `enabled`, `clientId?`/`clientSecret?`/`additionalConfig?` (AES-GCM), `redirectUri?`, `scopes?`, `vpnSelection?`, `version`; unique `[organizationId, identifier, name, version]` | :868-891 |
| `Post` | `state`, `releaseId?`, `releaseURL?`, `settings?`, `image?`, `error?` | :490-556 |

Refresh semantics (`libraries/nestjs-libraries/src/integrations/refresh.integration.service.ts`): `refresh()` menolak diam-diam bila integration `refreshNeeded`/`disabled`/`deletedAt` (:28-41) atau adapter ter-pin sudah retired (:44-60); sukses → persist token+refresh+expiry baru lewat `createOrUpdateIntegration` (:76-91); gagal → `setBetweenSteps` menandai `refreshNeeded` + notifikasi error ke user (:93-102, :139-155). Tidak ada lock/CAS lintas proses di legacy — mitigasinya adalah serialisasi oleh pool konkurensi Inngest per provider (`maxConcurrentJob`) dan gate `refreshNeeded` itu sendiri.

---

## 2. Kondisi port baru: yang sudah ada vs celah

### 2.1 Yang sudah ada (terverifikasi dari kode)

| Bagian | Bukti port | Catatan paritas |
|---|---|---|
| CRUD integrations + config kredensial per-org | `apps/api/src/routes/integrations.ts:84-127`; service `integration-service.ts:109-204`, `channel-credentials-service.ts:109-185` | GET metadata-only (`hasToken/hasRefreshToken`, `integration-service.ts:41-68`); token/refresh/clientId/clientSecret/`additionalConfig` terenkripsi `v2:` (`apps/api/src/lib/encryption.ts:4-24`, AES-GCM kompatibel format legacy); PATCH menerima `tokenExpiration: null` eksplisit (`integration-service.ts:175-180`) |
| Resolusi kredensial (setara `getClientInformation`) | `channel-credentials-service.ts:194-253` | Urutan sama: config terikat eksplisit + `enabled` (:212-241) menang, lalu env channels-only live tidak dipersist (:243-251, peta `apps/api/src/lib/channel-env-map.ts:16-41`). **Perbedaan terukur:** hanya `type='social'` yang ter-resolve (:209) — sesuai invariant channels-only. **Celah:** hasil resolve tidak memuat token akun (field `token` di tipe :39 hanya terisi dari env `tokenEnv`) — publisher wajib mendekripsi `integrations.token` sendiri (§2.2) |
| Gate 4c | `apps/api/src/routes/integrations.ts:92` POST integrations = `perm('channels','create')` + `billingGuard`; config = `channels:manage` tanpa billing (:107-127) | Mengikuti controller lama (:82-83 mengutip `integrations.controller.ts:79,115,336`) |
| Job runner in-process | `apps/api/src/services/job-runner.ts:28-264` | Claim atomik `QUEUE→PUBLISHING` bersyarat org+state+tidak terhapus (:57-72) — port persis `claimForPublish` legacy. Ledger run per post (:74-105). Notifikasi `post_published`/`post_failed` via chokepoint (:150-158, :189-196), webhook `post.published`/`post.failed` best-effort (:160-170, :198-207) |
| Publisher seam jujur-gagal | `apps/api/src/services/post-publisher.ts:17-42` | `UnconfiguredPostPublisher` selalu lempar `PublisherUnavailableError` — default produksi; `PUBLISHED` hanya dari publisher terinjeksi |
| Egress SSRF-safe | `apps/api/src/lib/safe-fetch.ts:15-42` + transport pinning undici; pemakai produksi: webhook dispatch (4q), stock import (4ai) | Kontrak S7 terdaftar di `plan/security_0001_safefetch-rereview.md:102-124` (lihat §4) |
| `CacheStore` | `packages/domain/src/cache.ts:5-11` + `InMemoryCacheStore` (`memory-cache-store.ts:9`) | **Belum dipakai `apps/api` sama sekali** (grep di `apps/api/src` = 0) — jembatan alami untuk OAuth state (§3.3) |
| Schema Drizzle | `packages/db/src/schema/channels.ts:6-96` (orgProviderConfigurations + integrations), `scheduling.ts:40-43` (posts.releaseId/releaseURL/settings/image) | Kolom per kolom sama dengan Prisma §1.4; unique `(organizationId, internalId)` di `channels.ts:76-79` |

### 2.2 Celah yang harus ditutup pilot (bukan schema)

1. **Tidak ada OAuth connect sama sekali di port.** Tidak ada route authorize/callback, tidak ada penyimpanan `state`/codeVerifier, tidak ada token exchange. (Phase 4c secara eksplisit menunda: `plan/pm_0001_penglaris-ai-full-refactor.md:140`.) FE `apps/web` juga belum punya halaman callback — alias legacy `/integrations/social/:provider` justru dinyatakan SKIP (`pm_0001...md:231`).
2. **Tidak ada refresh token.** `tokenExpiration`/`refreshNeeded` ada di schema dan CRUD, tetapi tidak ada kode yang membaca `refreshNeeded` sebelum publish maupun yang memutar token. Legacy menolak publish dengan `ERROR 'Refresh channel needed'` + notifikasi (`post-publish.ts:122-142`) — port belum punya padanannya; tanpa itu post atas token mati akan gagal generik berulang.
3. **Runner tidak menuntut bukti.** `processClaimed` menandai `PUBLISHED` untuk hasil publisher apa pun, `releaseURL` hanya disalin bila ada (`job-runner.ts:130-146`), dan `result.externalId` **tidak pernah ditulis** ke `posts.releaseId` — padahal legacy selalu menulis keduanya (`posts.repository.ts:578-582`). Kontrak `PublishResult` (`post-publisher.ts:7-10`) mengizinkan keduanya absen. Pilot wajib mengetatkan ini (§3.3).
4. **Media post belum ter-resolve.** Legacy membangun payload media via `updateMedia` (path lokal → URL ter-serve + JPEG) sebelum memanggil adapter (`post.activity.ts:523-528`). Port `PostService` tidak punya resolusi media; kolom `posts.image` ada tetapi belum ada jembatan ke blob library 4d. Publisher yang mewarisi `media.path` mentah dari legacy akan `safeFetch` URL arbitrer — permukaan SSRF baru (§4, P1-2).
5. **Tidak ada guard `disabled`/`refreshNeeded`/`deletedAt` pada jalur publish port** selain `deletedAt` di claim (`job-runner.ts:66`). Integration ter-soft-delete memang tersaring (:117), tetapi `disabled` tidak dicek — legacy menjadikannya `ERROR` eksplisit + notifikasi.
6. **Tidak ada stationarity untuk retries.** Legacy `SocialAbstract.fetch` me-retry 429/5xx ≤3× (`social-base.ts:345-372`) dan Inngest men-step setiap percobaan. Runner port: satu percobaan per klaim, kegagalan → `ERROR` (bisa di-`QUEUE`-kan ulang manual dari FE, `pm_0001...md:139`). Untuk pilot ini dapat diterima dan justru lebih jujur; kebijakan retry adalah keputusan fase lanjutan (§6), bukan diam-diam ditiru.

---

## 3. Rancangan pilot yang direkomendasikan

### 3.1 Pemilihan kandidat — kriteria dan penilaian

Kriteria PM: (a) keseragaman pola dengan adapter lain, (b) kebutuhan OAuth scopes, (c) dukungan media/link post, (d) verifikasi lokal tanpa kredensial produksi. Skor dari kode aktual:

| Kandidat | Pola connect | Ukuran adapter | Refresh nyata? | Between-steps? | Host user-URL? | Media di `post()` | Bukti `releaseURL` |
|---|---|---|---|---|---|---|---|
| **Tumblr** | OAuth2 `authorization_code` standar (`authorize` :60-70, exchange :76-88) | **211 baris, satu file** | **Ya** — grant `refresh_token` + rotasi (`:111-132`) | Tidak (`isBetweenSteps=false` :12) | **Tidak** — semua host tetap `*.tumblr.com` | Opsional; teks saja valid (:141-159) | `postId` wajib ada, selain itu throw (:174-177); URL dibangun dari id nyata (:182) |
| Mastodon-family (mastodon/akkoma/friendica/gotosocial) | Dynamic registration per-instance (`externalUrl` `mastodon-base.ts:94-130`) + OAuth2 ke host user | Package 51–54 baris, base 569 baris | Tidak — token abadi, `refreshToken()` stub kosong (`mastodon-base.ts:64-74`), `expiresIn` 100 tahun (:210-211) | Tidak | **Ya — permukaan SSRF terbesar** (hostname dari user) | Ya, upload media terpisah (:230-294) | Ya (`:290`) |
| Misskey-family (misskey/sharkey) | MiAuth ke instance user (`misskey-base.ts`, 596 baris) | Package 51–53 baris | Tidak (token MiAuth) | Tidak | Ya | Ya (drive) | Ya |
| Dev.to | `direct` API-key via `customFields` base64 (`devto/...:195-277`) | 357 baris | Tidak | Tidak | Tidak | Artikel markdown | Ya (`:330`) |
| Discord | OAuth2 untuk daftar guild/channel + **bot token** dari `clientInformation.token` untuk publish (`discord/...:207-258`) | 671 baris | Sebagian | Ya secara praktis — `post()` wajib `settings.channel` hasil pemilihan guild | Tidak | Ya (multipart) | Ya (`:258`) |
| Telegram | `token` bot; `authenticate` = `getChat` (`telegram/...:83-120`) | 596 baris | Tidak | Tidak | Tidak | Ya | **Bisa `[]` kosong** bila messageId undefined (`:346-400`) — runner legacy mengartikan kosong sebagai bail diam, bukan bukti |
| LinkedIn / linkedin-page | OAuth2 + upload media dua-tahap + pemilihan Page | Base 1.180 + page 975 baris | Ya | Ya (Page) | Tidak | Ya (register-upload) | Ya |

**Keputusan: Tumblr.** Ia satu-satunya kandidat yang sekaligus (i) membuktikan rantai OAuth2 lengkap yang dibutuhkan 20 adapter oauth2 (authorize→state→callback→exchange→simpan→refresh→rotasi), (ii) tanpa satu pun URL dari user pada jalur connect/publish teks, (iii) `post()` teks-saja sudah merupakan publikasi utuh yang sah (media adalah milestone terpisah, §3.3), dan (iv) tidak terdaftar di peta env legacy maupun port (`channel-env-credentials.ts`/`channel-env-map.ts` — grep `tumblr` = 0 di keduanya), sehingga pilot **memaksa** jalur BYO per-org 4c yang aman dan tidak bisa bersandar pada env fallback platform. Verifikasi lokal tanpa kredensial produksi: kontrak diuji dengan transport fake injeksi-test (pola yang sama dengan suite stock/webhook), dan smoke nyata cukup aplikasi Tumblr milik sendiri + blog tiruan — tidak menyentuh kredensial produksi mana pun.

Koreksi atas asumsi awal PM: "paling sederhana dari kode legacy" bila diukur dari baris per package menunjuk Mastodon (51 baris). Ukuran itu menipu — pekerjaan sesungguhnya pindah ke base 569 baris **dan** ke permukaan SSRF instance-host. Rekomendasi urutan: Tumblr (bukti OAuth2 host-tetap) → Mastodon-family (bukti externalUrl, multiplier 4–5 identifier per satu adapter).

### 3.2 Kontrak endpoint pilot (pola port: Hono, Zod strict, gate mengikuti 4c)

Pola penegakan yang diwarisi: `authGuard` → `requirePermission` (403) → `billingGuard` (402) → Zod `.strict()` → service scoped org. CSRF double-submit berlaku global untuk mutasi cookie-auth (`apps/api/src/app.ts:72`, `middleware/csrf-guard.ts:17-37`) — endpoint callback adalah POST cookie-auth sehingga CSRF otomatis, tanpa pengecualian baru.

| # | Endpoint | Auth & gate | Body/query (Zod strict) | Perilaku wajib |
|---|---|---|---|---|
| 1 | `GET /integrations/social/tumblr/authorize?configId=<id>` | Sesi + `channels:create` (403) + billing (402). **Meniru dua-duanya** — legacy inisiasi hanya billing (`integrations.controller.ts:178`), penyimpangan sadar ke pola 4c (`integrations.ts:92`) | Query: `configId` opsional (≤128). Tanpa body | Resolve kredensial server-side: config org terikat `configId` (scoped org, `enabled`) menang; tanpa itu env channels-only (untuk Tumblr: tidak ada mapping → wajib config org, selain itu 409 jujur "konfigurasi channel belum tersedia"). Bangun authorize URL dengan host tetap + `redirect_uri` dari config/env publik (bukan dari input user). Generate `state` CSPRNG 128-bit, simpan di `CacheStore` kunci `oauth:state:tumblr:<state>` = `{orgId, providerConfigId, codeVerifier, createdAt}` TTL 3600 dtk (paritas legacy `integration.manager.ts:580-607`). Respons `{url}` saja |
| 2 | `POST /integrations/social/tumblr/callback` | Sesi + `channels:create` + billing **dicek ulang di callback** (paritas legacy `no.auth...:50` — billing tidak boleh hanya di inisiasi) + CSRF global | `{code: string 1..4096, state: string 1..128}` `.strict()` — **tanpa** penyebaran param arbitrere ala legacy (`integrations.controller.ts:81-86` tidak diwarisi) | (a) Ambil state dari CacheStore; tidak ada/kedaluwarsa → 400 generik. (b) Verifikasi `state.orgId === org sesi` — mismatch → 403 (anti-IDOR melintasi org lewat state curian). (c) **Hapus state sebelum exchange** (sekali pakai, paritas :92-129). (d) Exchange code di host tetap via `safeFetch` S7. (e) Ambil `GET /v2/user/info`, ambil blog pertama (paritas `tumblr:96-99`). (f) Upsert integration scoped org: `internalId=blog.name`, `token`+`refreshToken` terenkripsi `v2:`, `tokenExpiration=now+expiresIn`, `providerConfigId` dari state, `providerVersion='v1'`, `inBetweenSteps=false`, `refreshNeeded=false`. (g) Respons metadata-only via `toMetadata` (tidak ada secret, `integration-service.ts:41-68`) status 201 (baru) / 200 (upsert) |
| 3 | *(tidak ada endpoint publish baru)* | — | — | Publish hanya lewat job runner yang sudah ada. Endpoint HTTP "publish sekarang" manual **ditolak** untuk pilot (memintas claim/ledger/notifikasi). Bila kelak dibutuhkan, ia harus memanggil `PostService` + runner yang sama, bukan adapter langsung |

Catatan rancangan yang mengikat:

- **FE-mediated callback** (halaman `/integrations/social/tumblr` menerima `?code&state` dari redirect provider, lalu POST ke endpoint 2) dipertahankan dari legacy (FE menyebar param callback ke body, `integrations.controller.ts:81-85`) — bedanya: hanya `code`+`state` yang diteruskan, divalidasi Zod strict. Callback GET langsung ke API dari provider **ditolak** untuk pilot: akan membuka POST/GET tanpa sesi dan memaksa pengecualian CSRF baru; nilai tambahnya nol karena FE sudah memediasi.
- `isBetweenSteps=false` pada Tumblr membuat `saveProviderPage` legacy (`integrations.controller.ts:78-102`) tidak diperlukan — pilot tidak mendirikan framework dua-langkah. Framework itu adalah fase G1b (§6).
- Redirect URI: disimpan di `orgProviderConfigurations.redirectUri` (kolom ada, `channels.ts:19`) atau diturunkan dari `PUBLIC_BASE_URL` yang sudah dipakai untuk shortlink 4o — **bukan** dari query/body user (legacy memvalidasi `redirectUrl` dengan allowlist `isAllowedReturnUrl`, `integrations.controller.ts:233-235`; port: abaikan total pada pilot).

### 3.3 State machine publish + integrasi runner (tanpa mengubah kejujuran status)

State machine pilot **tidak berubah**: `QUEUE → PUBLISHING → PUBLISHED | ERROR` (enum `POST_STATES`, `packages/db/src/schema/scheduling.ts:26`), direalisasikan runner yang ada (`job-runner.ts:57-72` claim, `:130-188` transisi akhir). Yang dikunci kontrak-level untuk implementor:

1. **Publisher Tumblr** mengimplementasikan `PostPublisher` yang ada (`post-publisher.ts:17-23`) tanpa mengubah antarmukanya:
   - resolve kredensial via `ChannelCredentialsService.resolveChannelCredentials` (org > env);
   - dekripsi `integrations.token` server-side (`decryptSecret`, `lib/encryption.ts`) — token tidak pernah masuk log/respons;
   - payload dari `post.content` + parse JSON `post.settings` (toleran kosong); **milestone pilot = teks saja** (`media` kosong). Milestone media (1b) baru setelah resolusi path→blob-serve port terbukti (§2.2 butir 4) **dan** transport `safeFetch` terbukti membawa multipart.FormData secara benar di runtime Bun/undici-pin (di legacy masalah ini diselesaikan normalisasi manual, `social-base.ts:84-119` — jangan asumsikan; buktikan dengan test integrasi lokal sebelum mengklaim);
   - POST ke `https://api.tumblr.com/v2/blog/<internalId>/posts` dengan `Authorization: Bearer <token>` via `safeFetch` S7 (tanpa `fetchImpl` injeksi di jalur produksi, `timeoutMs` eksplisit, `maxBytes` eksplisit ≤10 MiB, body string/terSerialisasi);
   - **syarat bukti:** respons wajib memuat id (`response.id_string || response.id`, paritas `tumblr:174`); tanpa id → lempar error (runner menerjemahkan ke `ERROR` generik) — konstruksi `releaseURL=https://<blog>.tumblr.com/post/<id>` hanya dari id nyata (paritas `:182`). Kembalikan `{releaseURL, externalId: String(id)}`.
2. **Pengetatan runner (perubahan kode kecil, wajib pilot):** sebelum menandai `PUBLISHED`, validasi `result.releaseURL` non-kosong dan tulis `releaseId = result.externalId ?? null` bersama `releaseURL` (menutup celah §2.2 butir 3); hasil tanpa bukti → jalur `ERROR` yang sama dengan kegagalan lain. Guard transisi tetap bersyarat `state='PUBLISHING'` + org (`job-runner.ts:138-146`) — tidak diubah.
3. **Refresh-sekali-di-dalam-publisher:** bila provider menjawab 401 (klasifikasi paritas `RefreshTokenError`, `social-base.ts:374-385`): bila `integrations.refreshToken` ada → satu kali grant `refresh_token` (paritas `tumblr:111-125`), persist pasangan terotasi (enkripsi `v2:`, `tokenExpiration` baru, `refreshNeeded=false`) scoped org, ulangi publish **satu kali**. Gagal refresh → set `refreshNeeded=true` (paritas `refresh.integration.service.ts:93-102`) dan lempar error → `ERROR` + notifikasi `post_failed` yang sudah ada. **Tidak** ada loop retry 429/5xx ala `SocialAbstract.fetch` di pilot; kegagalan transien terlihat sebagai `ERROR` yang bisa di-QUEUE ulang ([§2.2 butir 6]).
4. **Guard tambahan murah yang diwarisi dari legacy:** sebelum publish, bila `integration.disabled` atau `integration.refreshNeeded` → jangan panggil provider; lempar `PublisherUnavailableError`-kelas agar runner menandai `ERROR` + notifikasi (paritas `post-publish.ts:122-164`, menutup §2.2 butir 5). Pesan user tetap generik (`job-runner.ts:25-26`) — tidak ada teks provider mentah ke UI/log.
5. **Idempotency:** klaim atomik menjamin satu pemroses per post dalam satu proses. Idempotency *provider* (mencegah POST ganda setelah crash di jendela §4 P1-3) tidak tersedia di Tumblr (tidak ada header idempotency yang dipakai legacy) — pilot menerima batas ini secara eksplisit dan mencatatnya; jangan mengarang header yang tidak dibuktikan. Ledger `inngestFunctionRuns` per post (`job-runner.ts:74-105`) tetap menjadi jejak audit percobaan.

### 3.4 Schema — bukti "tidak ada perubahan untuk pilot"

| Kebutuhan pilot | Kolom port yang sudah ada | Bukti |
|---|---|---|
| Token + refresh terenkripsi per integration | `integrations.token` (not null), `refreshToken`, `tokenExpiration`, `refreshNeeded`, `disabled`, `inBetweenSteps`, `customInstanceDetails`, `rootInternalId`, `additionalSettings`, `providerConfigId`, `providerVersion` | `packages/db/src/schema/channels.ts:42-96` (≡ Prisma :289-336) |
| Unique anti-duplikat akun per org | `(organizationId, internalId)` | `channels.ts:76-79` |
| App OAuth per-org (BYO) | `orgProviderConfigurations.clientId/clientSecret/additionalConfig` (terenkripsi di service), `redirectUri`, `scopes`, `enabled`, `version`; unique `(org, identifier, name, version)` | `channels.ts:6-40` (≡ Prisma :868-891) |
| Config terikat ke integration | FK `provider_config_id → org_provider_configurations.id` onDelete set null | `channels.ts:70-72` |
| Bukti publish | `posts.releaseId`, `posts.releaseURL`, `posts.state` (enum check), `posts.settings`, `posts.image`, `posts.error` | `packages/db/src/schema/scheduling.ts:26,40-43` |
| OAuth `state` + codeVerifier | **Bukan kolom** — `CacheStore` ephemeral TTL 3600 (paritas Redis legacy) | `packages/domain/src/cache.ts:5-11`; implementasi lokal `InMemoryCacheStore`, Cloudflare KV di Phase 9 (`pm_0001...md:86`) |
| Ledger percobaan | `inngest_function_runs` sudah dipakai runner | `job-runner.ts:74-105` |

Dua hal yang **sengaja tidak ditambah** sekarang:

- Tabel `oauth_states` di DB: state bersifat sekali-pakai–TTL-pendek; mempersist-nya ke SQLite/D1 menambah permukaan (state bocor = capability) tanpa manfaat selama single-instance lokal. Bila deployment multi-instance datang sebelum Phase 9 KV, keputusan ini dibuka lagi oleh PM — bukan oleh implementor pilot.
- Kolom `last_refresh_at`/attempt-counter: race refresh dimitigasi in-process (§4 P1-1) tanpa kolom baru. Tabel `publish_attempts` untuk jendela crash adalah kandidat fase lanjutan (§6), dengan keputusan PM tersendiri.

### 3.5 Urutan implementasi pilot yang disarankan (kontrak selesai → kode)

1. Pengetatan runner §3.3 butir 2 + guard `disabled`/`refreshNeeded` butir 4, dengan test kontrak (publisher hasil `{}` → `ERROR`, bukan `PUBLISHED`).
2. Endpoint authorize + callback Tumblr (§3.2) + wiring `CacheStore` ke app (implementasi in-memory yang sudah ada).
3. Publisher Tumblr teks-saja + refresh-sekali (§3.3 butir 1,3) dengan transport fake di test; larangan `fetchImpl` produksi ditegakkan grep.
4. Halaman FE callback + dialog connect (copy §7) mengikuti kontrak endpoint persis.
5. Smoke nyata lokal: org dev + aplikasi Tumblr sendiri + blog tiruan; bukti = post tampil di blog, `releaseURL` terisi, webhook `post.published` terkirim (4q). Tanpa kredensial produksi, tanpa sentuhan DB production (`pm_0001...md:110,271`).
6. **Security review gerbang** sebelum milestone media 1b (§4) — review ini tidak menghalangi langkah 1–5 teks-saja bila checklist S7 §4 dipatuhi mekanis.

---

## 4. Risiko & gerbang

| # | Risiko | Mekanisme nyata | Mitigasi konkret (pola port yang ada) | Gerbang |
|---|---|---|---|---|
| P1-1 | **Race rotasi refresh-token.** Dua publish atas integration sama memutar refresh token bersamaan; yang kalah menyimpan pasangan basi → provider mencabut rantai → channel mati | Legacy tidak punya lock — hanya pool konkurensi Inngest + gate `refreshNeeded` (`refresh.integration.service.ts:28-41`). Port runner memproses batch **berurutan dalam satu proses** (`job-runner.ts:236-241`) sehingga race lintas-post tidak terjadi di dalam satu tick; race tersisa = refresh dari publisher vs `PATCH /integrations/:id` manual (token bisa ditimpa user di tengah) | Single-flight per integration di dalam publisher (mutex in-process per `integration.id`); persist pasangan baru **sebelum** retry publish; CAS murah: UPDATE bersyarat `id + orgId + updatedAt = <nilai terbaca>` — `updatedAt` pubah tiap tulis (`channels.ts:61` `$onUpdateFn`). SQLite lokal single-writer; D1 nanti wajib review ulang | Desain wajib di kontrak pilot; pola CAS **di-review sebelum fase multi-instance/Cloudflare** |
| P1-2 | **Egress publisher tanpa S7.** `fetchImpl` injeksi mematikan DNS-pinning diam-diam (`plan/security_0001_safefetch-rereview.md:36`); media path user-influenced = SSRF klasik (`post.activity.ts:523-528` adalah akar legacy-nya) | Semua outbound pilot bertuan tetap kecuali `post.image` (milestone media). Legacy `SocialAbstract.fetch` mengandalkan dispatcher Nest (`social-base.ts:311-318`) yang **tidak ada** di port | S7 penuh: hanya `safeFetch` tanpa `fetchImpl` di produksi (grep = 0 di jalur publisher), `timeoutMs` eksplisit, `maxBytes` eksplisit, body string, 3xx tidak diikuti = gagal, `allowLoopbackHttp` tidak pernah `true` untuk URL tenant (`security_0001_safefetch-rereview.md:102-124`). Media: path **wajib** dibangun server dari blob library org sendiri (4d), tidak pernah meneruskan URL mentah dari `posts.image` | **Security review wajib sebelum milestone media 1b.** Pilot teks-saja boleh jalan dengan checklist S7 mekanis + grep gate |
| P1-3 | **Jendela crash → duplikat publish.** POST berhasil di provider, proses mati sebelum UPDATE `PUBLISHED`; retry manual mem-POST ulang | Legacy menutup jendela ini dengan memoization per-step Inngest (`post-publish.ts:182-225` — step sukses tidak dieksekusi ulang). Runner port tidak punya primitif setara; ledger hanya mencatat hasil akhir (`job-runner.ts:74-105`) | Pilot: terima + dokumentasikan (blog pribadi, dampak = post ganda yang bisa dihapus manual). Jangan mengarang idempotency-key yang tidak dibuktikan provider mendukung. Fase lanjutan: tabel `publish_attempts(post_id, intent_at, provider_ref?)` ditulis **sebelum** POST — keputusan schema oleh PM (§6) | Dicatat sebagai batas pilot; **keputusan PM** sebelum klaim "aman untuk channel volume-tinggi" |
| P1-4 | **State replay / fixation / lintas-org.** State adalah satu-satunya capability callback ala legacy | Legacy: 128-bit CSPRNG (`social-make-id.ts:12-14`), TTL 1 jam, konsumsi sebelum exchange, org terikat di state (`no.auth...:69-129`) | Port persis: `randomToken` CSPRNG ≥128-bit (`apps/api/src/lib/crypto.ts`), TTL 3600 via CacheStore, hapus-sebelum-exchange, verifikasi `state.orgId === org sesi` → 403 (endpoint 2 §3.2). State tidak pernah di-log (pola `job-runner.ts:174` hanya `error.name`) | — (tertanam di kontrak) |
| P1-5 | **Bypass billing/RBAC di callback.** Callback menciptakan integration — bila hanya authorize yang dijaga, callback adalah jalur cipta tanpa gate | Legacy menjaga **keduanya** (`integrations.controller.ts:178` + `no.auth...:50`) | Port: `channels:create` + `billingGuard` pada **kedua** endpoint (§3.2). Superadmin bypass RBAC bukan billing — tidak dikecualikan di sini (invariant `AGENTS.md` § Security) | — (tertanam di kontrak) |
| P2-1 | Rate limit provider (429) | Legacy retry 3× jeda 5 dtk (`social-base.ts:345-372`); Tumblr membatasi/menolak duplikasi konten berurutan | Pilot: tanpa retry senyap — `ERROR` jujur + notifikasi; `maxConcurrentJob` legacy (=3 Tumblr, `:19`) **tidak** diwarisi sebagai pool, runner sudah serial per-tick. Kebijakan backoff = fase batch G1a | — |
| P2-2 | Token leak ke log/error/UI | Legacy sempat me-log pesan error provider mentah (`no.auth...:234-240`); adapter menulis URL dengan token di header (mis. devto `api-key`) | Port sudah benar: log hanya `error.name` (`job-runner.ts:174`), pesan user generik (:25-26), respons metadata-only. Publisher dilarang melempar pesan yang memuat token/URL bertanda; `SafeFetchError` generik tanpa host/IP (`safe-fetch.ts` header) dipertahankan | Grep gate saat review pilot: tidak ada `console.log` berisi variabel token/credentials di publisher |
| P2-3 | `CacheStore` in-memory hilang saat restart → connect yang menggantung gagal | Paritas perilaku Redis legacy yang juga ephemeral; dampak = user mengulang connect (state kedaluwarsa sudah ditangani 400 generik) | Terima untuk lokal single-instance; Phase 9 KV membuat state persisten-terdistribusi tanpa ubah kontrak (`pm_0001...md:86`) | Dicatat |
| P2-4 | Perbedaan perilaku per channel tampak sebagai "bug framework" | Mis. Telegram `post()` bisa mengembalikan `[]` (`telegram/...:346-400`); Discord publish memakai bot token bukan token OAuth (@ §1.2) | Framework pilot hanya mengunci kontrak bukti (§3.3 butir 1): publisher tanpa `releaseURL`/`externalId` nyata = `ERROR`, tanpa pengecualian per-channel. Quirk khusus channel hidup di adapter-nya, bukan di runner | — |

**Environment:** seluruh pilot berjalan local/dev (in-process Bun + SQLite lokal). Smoke nyata memakai aplikasi+blog milik org dev sendiri. Tidak ada aksi production di fase mana pun dalam rancangan ini; bila kelak menyentuh data production, gerbang `saya yakin` berlaku seperti biasa (`pm_0001...md:271`).

**Jalur bypass & penegakan (backend, bukan UI):** IDOR — semua lookup scoped `(id, organizationId)` (callback memverifikasi org dari state terhadap sesi; publisher resolve via `post.organizationId` dari klaim, bukan dari input); billing/RBAC hidup di route middleware (403/402) bukan di tombol FE; CSRF double-submit global (`csrf-guard.ts`) untuk callback POST cookie-auth; secret hanya `v2:` terenkripsi dan tidak pernah masuk respons (`toMetadata`) maupun log; tidak ada env fallback untuk domain non-channel (resolve semenjak 4c hanya `type='social'`). Jalur yang menembus invariant: **tidak ditemukan** dalam rancangan ini; satu-satunya permukaan baru yang menambah risiko nyata adalah milestone media (P1-2) — karena itu digerbang security review terpisah.

---

## 5. Alternatif yang ditolak (dengan alasan)

| Alternatif | Alasan penolakan |
|---|---|
| **Port kernel penuh sekaligus** (ProviderKernel + bridge + 45 adapter) | `SocialAbstract.fetch` legacy bergantung pada ports yang di-inject Nest (`setSocialFetchPorts`, `social-base.ts:24-57`) — memindahkan kernel berarti memindahkan tanggung jawab SSRF/VPN/error-class sekaligus, sebelum satu pun publish nyata membuktikan kontraknya. Melanggar pola bounded per sub-fase yang terbukti di 4a–4ai (`pm_0001...md:63,262`). Kernel adalah kesimpulan, bukan titik mulai |
| **Semua 45 channel sekaligus** | 5 pola auth berbeda (oauth2/direct/token/oauth1/externalUrl) + bespoke berat (x OAuth1, tiktok upload chunked, instagram-base 1.242 baris). Satu kegagalan pola akan mengunci 44 channel lain |
| **Mastodon-family sebagai pilot pertama** | Adapter per-package terkecil, tetapi connect-nya adalah satu-satunya pola dengan POST ke hostname arbitrer pilihan user (`mastodon-base.ts:94-130` + normalisasi URL di `social-external-url.ts`) — permukaan SSRF & validasi instance terbesar, dan token-nya tidak menguji refresh sama sekali. Nilai multiplier-nya nyata (1 adapter → mastodon/akkoma/friendica/gotosocial) sehingga ia pilot kedua, bukan pertama |
| **Dev.to sebagai pilot** | Publish termudah (JSON + `api-key`, `devto/...:293-330`), tetapi auth-nya `direct`/`customFields` base64 (:195-277) — tidak membuktikan authorize/state/callback/refresh yang dibutuhkan 20 adapter oauth2. Tepat untuk batch G3, salah sebagai fondasi |
| **Publish tanpa OAuth via env fallback yang dipersist** | Env fallback adalah kredensial **aplikasi platform**, live per-request dan tidak pernah disimpan (`channel-credentials-service.ts:243-251`; `integration.manager.ts:386-397`). Memersist token yang diperoleh dari app platform ke baris org akan mencampur kepemilikan kredensial dan melanggar invariant channels-only + isolasi org |
| **Endpoint publish HTTP manual** | Memintas claim atomik, ledger, notifikasi, dan webhook (semuanya sudah benar di runner). "Publish sekarang" yang sah = buat post `QUEUE` dan biarkan runner bekerja |
| **Tabel DB untuk OAuth state** | Menambah schema tanpa kebutuhan pilot (§3.4); state adalah capability sekali-pakai TTL 1 jam — `CacheStore` adalah padanan persis Redis legacy dan bermigrasi ke KV tanpa ubah kontrak |

---

## 6. Pecahan fase lanjutan sesudah pilot (per kelompok pola)

Pengelompokan berdasarkan `authType` + kelas dasar + kebutuhan langkah kedua — bukan daftar nama mentah. Jumlah per kelompok dari inventaris §1.2.

| Fase | Kelompok (pola) | Isi implementasi | Bukti selesai per kelompok |
|---|---|---|---|
| **Pilot (fase ini)** | OAuth2 host-tetap, tanpa between-steps — **Tumblr** | §3.2–3.3. Milestone media 1b setelah security review P1-2 | Post teks nyata terbit + refresh terotasi terbukti di smoke lokal |
| **G1a** | OAuth2 host-tetap, teks/media langsung: dribbble, pinterest, reddit, twitch, kick, vk, whop (7) | Adapter per channel di atas publisher Tumblr; beda tipis per channel (endpoint, bentuk media, scope). `mewe` menyusul bila bentuk auth-nya terbukti sekelompok saat dikerjakan | Per channel: 1 smoke teks; media menyusul per channel bila endpoint media-nya memakai pola yang sama dengan 1b |
| **G2** | Keluarga instance-dinamik (`externalUrl`): Mastodon-API — mastodon, akkoma, friendica, gotosocial (4 identifier, 1 base) lalu Misskey-API — misskey, sharkey (2, 1 base) | Validasi hostname user (https/bare-host, paritas `normalizeExternalInstanceUrl`) + registrasi app dinamis + `customInstanceDetails` terenkripsi sebagai sumber kebenaran instance (paritas `integration.manager.ts:409-423`). **Security review wajib** (host dari user) | Satu instance lokal/community server dev per keluarga; 4 identifier Mastodon terbit dari satu kode publisher keluarga |
| **G3** | `direct` API-key/token-personal via `customFields`: devto, medium, hashnode, wordpress, discourse, lemmy, matrix, nostr, moltbook, skool, listmonk, odysee, peertube, pixelfed (14) + bluesky (app-password, bespoke XRPC — pisahkan sebagai sub-fase sendiri karena upload video & sesi) | Connect = form kredensial sekali (tanpa authorize/callback; token/personal-key disimpan sebagai `integrations.token`). Tidak ada refresh kecuali channel membuktikan sebaliknya. Pixelfed butuh media wajib — sesudah 1b | Per channel: connect dari form + 1 smoke teks |
| **G1b** | OAuth2 + pemilihan aset/langkah kedua (`isBetweenSteps`/`saveProviderPage`): facebook (+instagram/threads satu keluarga Meta), linkedin-page, gmb, youtube, discord, slack, tiktok* (8) | Framework dua-langkah port: callback menyimpan state antara (`inBetweenSteps=true`) + endpoint pemilihan aset Zod-strict scoped org (pengganti `integrations.controller.ts:78-102`); OAuth2 token tetap, pemilihan halaman/channel/kanal adalah data sesi | Per channel: connect dua-langkah ujung-ke-ujung di smoke |
| **G4** | `token` bot/chat: telegram, line, wrapcast (3) | Token bot disimpan di config `additionalConfig`/`token` sesuai pola channel (legacy env map sudah mengenal ketiganya: `channel-env-map.ts:40-41`); quirk wajib ditangani di adapter (mis. telegram memberdayakan `[]` → diterjemahkan ke error, bukan sukses) | Per channel: 1 smoke pesan ke chat/channel dev |
| **G5** | Bespoke berat per-channel: x (OAuth1, 1.114 baris; OAuth1 PKCE mengganti authorization_code), tiktok (upload chunked terpisah dari G1b), instagram-standalone, bluesky-media | Masing-masing fase mini tersendiri dengan analisis targeted sendiri — jangan dipaksa masuk pola kelompok mana pun | Per channel |
| — | Lintas-kelompok, keputusan PM sebelum klaim umum | (i) Tabel `publish_attempts` untuk jendela crash P1-3 (perubahan schema — keputusan PM). (ii) Kebijakan retry/backoff 429-5xx menggantikan "ERROR lalu QUEUE manual". (iii) Jalur komentar/thread/first-comment (`postComment`/`postFirstComment` legacy) — di luar pilot; runner port saat ini hanya memproses root post (`job-runner.ts:227`) | — |

Urutan yang disarankan: **Pilot → G1a → G2 → G3 → G1b → G4 → G5**. Alasan urutan: G1a memanen pola pilot dengan risiko terendah; G2 memberi multiplier identifier terbesar per adapter berikutnya tetapi menuntut security review host-user; G1b sengaja terakhir di antara kelompok reguler karena ia satu-satunya yang menambah *framework* baru (dua-langkah), bukan sekadar adapter.

Keputusan yang masih terbuka untuk PM (tidak diputuskan dokumen ini): (a) kebijakan retry §6 baris terakhir (ii), (b) apakah tabel `publish_attempts` dikerjakan sebelum G1a atau sesudah G3, (c) urutan G2 vs G3 bila kapasitas sesi terbatas — rekomendasi SA: G2 sebelum G3 karena multiplier identifier, **asal** security review host-dinamis selesai; bila review belum terjadwal, G3 mendahului tanpa mengubah rancangan.

---

## 7. Teks layar (bahasa pengguna)

Untuk permukaan FE pilot (dialog connect + halaman callback). Kosakata domain kerja boleh; ID/token/path internal/kode error tidak tampil.

| Elemen layar | Teks final |
|---|---|
| Judul dialog hubungkan channel | "Hubungkan Tumblr" |
| Penjelasan singkat | "Anda akan diarahkan ke Tumblr untuk menyetujui akses. Setelah menyetujui, channel ini muncul di daftar channel Anda." |
| Label alamat pengalihan (data untuk ditempel di pengaturan aplikasi) | "Alamat pengalihan untuk aplikasi Anda" (nilainya adalah URL callback — data, bukan teks penjelas) |
| Tombol utama inisiasi | "Lanjutkan ke Tumblr" |
| Keadaan menunggu persetujuan | "Menunggu persetujuan di Tumblr…" |
| Sukses callback | "Channel berhasil dihubungkan." |
| Gagal callback (umum, tanpa detail teknis) | "Tidak dapat menghubungkan channel. Periksa kembali aplikasi Anda lalu coba lagi." |
| Tombol setelah gagal callback | "Coba lagi" |
| Status postingan gagal (sudah ada di runner, dipertahankan) | "Publikasi gagal. Periksa kembali channel dan coba lagi." (`job-runner.ts:26`) |
| Status token perlu diperbarui (bila `refreshNeeded`) | "Channel perlu dihubungkan ulang agar dapat menerbitkan postingan." |

Yang **tidak** boleh tampil: nilai `state`/`code`, token apa pun, nama endpoint, kode error HTTP, atau penjelasan mekanisme OAuth di luar kalimat persetujuan di atas.

## 8. Dictionary/Flow yang relevan

- `qa/dictionary/**` dan `qa/flows/**`: **missing** — direktori `qa/` tidak ada di tree saat ini (mode PM tanpa QA; verifikasi tutorial manual per fase, `pm_0001...md:112-114`). PM menyalin skenario fixture berikut ke prompt verifikasi/tutorial pilot:
  1. **Isolasi org:** state yang diterbitkan untuk org A dipakai memanggil callback dengan sesi org B → ditolak (403), integration tidak tercipta di org mana pun.
  2. **Gate:** tanpa subscription aktif, authorize dan callback masing-masing menjawab 402; tanpa izin `channels:create`, masing-masing 403.
  3. **State sekali pakai:** callback kedua dengan `state` yang sama → 400; state kedaluwarsa (TTL lewat) → 400 generik.
  4. **Kejujuran status:** publisher tanpa `releaseURL` (transport fake) → post `ERROR` dengan pesan generik, tidak ada `PUBLISHED`, tidak ada webhook `post.published`; log tidak memuat token.
  5. **Refresh:** token kedaluwarsa yang ter-refresh → pasangan API baru tersimpan terenkripsi (`v2:`), post terbit, `releaseURL`+`releaseId` terisi; refresh gagal → `refreshNeeded=true`, post `ERROR`, notifikasi `post_failed` terkirim.
  6. **Copy terlihat:** screenshot dialog connect + halaman callback tidak memuat state/code/token/path internal (§7).

Di luar domain publisher/OAuth, domain yang disentuh pilot hanya: media-library (milestone 1b, resolusi blob) dan notifikasi/webhook (sudah jalan 4e/4q — tidak ada breakdown tambahan).
