# Invarian keamanan — Penglaris AI

Daftar invarian **mengikat, fail-closed** untuk stack Bun/Hono/Drizzle. Setiap
perubahan yang menyentuh auth, rahasia, egress, gate, atau AI wajib
mempertahankan titik penegakan di bawah. Baca [`../../docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md)
untuk konteks dan [`backend.md`](./backend.md) untuk resep implementasi.

## Ringkasan invarian → titik penegakan

| Invarian | Enforcement |
|---|---|
| JWT HS256 + `exp` wajib, sliding renewal | `lib/jwt.ts:6-36`, `middleware/auth-guard.ts:19-60` |
| Refresh rotation & reuse revocation | `services/auth-service.ts:87-149` |
| CSRF double-submit mutasi cookie-auth | `middleware/csrf-guard.ts:7-36`, `app.ts:114` |
| DTO Zod `.strict()` tolak field asing → 400 | `lib/validation.ts:6-19` |
| Gate billing 402 ortogonal dari RBAC 403 | `middleware/billing.ts:17-55`, `middleware/rbac.ts:19-78` |
| Katalog 90 permission (18 × 5) | `packages/db/src/seed/rbac.ts:9-34` |
| Isolasi org dari konteks sesi | `lib/org-context.ts:9-43`, `middleware/rbac.ts:32-46` |
| Secret at-rest AES-GCM `v2:` 32 byte | `lib/encryption.ts:3-44`, `lib/config.ts:18-31` |
| Tidak ada env AI-key fallback | `services/ai-suggest-service.ts:240-310`, `services/ai-compliance-service.ts:330-375` |
| `safeFetch` S7 untuk seluruh egress | `lib/safe-fetch.ts:261-390`, `lib/undici-transport.ts:20-22`, `lib/webhook-url.ts:14,190,216` |
| Bukti `PUBLISHED` nyata | `services/job-runner.ts:127-162` |
| Satu chokepoint notifikasi | `services/notification-service.ts:34-50`, `app.ts:129-132` |
| Error/telemetri tanpa secret/PII | `middleware/error-handler.ts:18-46`, `lib/public-rate-limit.ts:11-30` |

## Autentikasi, sesi & CSRF

- `signAccessToken` memakai alg **HS256** + `exp` 30 hari; `verifyAccessToken`
  mem-pin `algorithms: ['HS256']` dan **menolak token tanpa `exp`**
  (`lib/jwt.ts:7-36`). `authGuard` mengambil identitas ulang dari DB tiap
  request, menolak user tidak ditemukan, dan menerbitkan access cookie baru
  bila sisa masa berlaku < 7 hari (`middleware/auth-guard.ts:21-65`).
- Password `PBKDF2-SHA256` 210.000 iterasi, salt acak 16 byte; verifikasi
  memakai `timingSafeEqualStrings` (`lib/crypto.ts:1-55`,
  `services/auth-service.ts:57`).
- Refresh token CSPRNG 64 byte disimpan hanya sebagai `sha256Hex` di
  `sessions.tokenHash`. Rotasi mencatat hash lama di `previousTokenHash`;
  pemakaian ulang hash terrotasi mencabut seluruh sesi terkait; logout mencatat
  `revokedAt` (`services/auth-service.ts:28-42,87-149`).
- `csrfGuard` berlaku global (`app.ts:114`) untuk `POST/PUT/PATCH/DELETE` yang
  mengauthentikasi lewat cookie `auth`; membandingkan cookie `csrf_token` dengan
  header `x-csrf-token` secara constant-time, kecuali `/auth/register` &
  `/auth/login` dan permintaan Bearer/header `auth`
  (`middleware/csrf-guard.ts:7-36`). **Jangan** menambah route cookie-auth di
  luar `app.ts` tanpa mewarisi middleware ini.
- Cookie `auth`/`refresh_token` HttpOnly; `Secure` + `SameSite=None` hanya saat
  `NODE_ENV=production` (`lib/cookies.ts:4-63`).

## Gate billing vs RBAC & isolasi org

- Dua gate **ortogonal**: `billingGuard` → **402 PAYMENT_REQUIRED** bila tanpa
  langganan/trial aktif atau saldo kredit kurang, dan dapat dimatikan hanya
  lewat `BILLING_ENABLED=false` untuk self-host
  (`middleware/billing.ts:17-55`, `lib/config.ts:12-14`);
  `requirePermission` → **403 FORBIDDEN** berdasarkan `appRolePermissions`
  (`middleware/rbac.ts:19-78`). `isSuperAdmin` **hanya** bypass RBAC,
  **tidak** bypass billing.
- Katalog permission tepat 18 resource × 5 action = 90, 5 peran sistem
  (`packages/db/src/seed/rbac.ts:9-110`); peran non-sistem harus milik org
  yang sama (`middleware/rbac.ts:45-56`).
- Org selalu diturunkan dari `userOrganizations` milik user terautentikasi;
  header `X-Org-Id`/`showorg` hanya memilih di antara keanggotaan yang sudah
  terverifikasi (`lib/org-context.ts:9-43`). Setiap query tenant wajib
  memfilter `organizationId` dari konteks, bukan input client mentah.

## Rahasia & enkripsi

- `encryptSecret` menghasilkan `v2:` + base64(`iv 12 byte || ciphertext ||
  authTag 16 byte`) memakai AES-GCM 128-bit tag; `decryptSecret` menolak format
  selain `v2:` (`lib/encryption.ts:3-44`).
- Kunci 32 byte berasal dari `ENCRYPTION_KEY` (64 char hex atau 44 char
  base64); **fail-closed** bila kosong/malformed dan **tidak ada fallback ke
  `JWT_SECRET`** (`lib/config.ts:18-31`, `apps/api/src/index.ts:25-26`).
- Kredensial AI BYOK per-org (`aiOrgProviderConfigs`) dan kredensial channel
  per-org (`orgProviderConfigurations`) tidak pernah disimpan plaintext;
  respons ke FE memakai whitelist tanpa token
  (`lib/two-step-provider-spec.ts:27,85`, `lib/facebook-two-step.ts:137,199`).
- **Tidak ada env AI-key fallback pada permukaan apa pun.** Tanpa baris aktif
  untuk org → AI off; kunci API tidak diambil dari `process.env`.

## Outbound HTTP S7

Semua egress user-influenced wajib melewati `safeFetch`
(`lib/safe-fetch.ts:261-390`). Aturan yang tidak boleh dilewati:

1. **DNS pinning:** `assertSafeUrlShape` + `isBlockedIp` pada URL, lalu
   `assertResolvedSafe` pada setiap alamat hasil resolusi sebelum connect;
   flip DNS antara pemeriksaan dan koneksi ditolak
   (`lib/safe-fetch.ts:21-26,174-196`, `lib/webhook-url.ts:14,190,216-255`).
   Transport memakai undici npm melalui path relatif
   `../../node_modules/undici/index.js` karena bare `import 'undici'` jatuh ke
   shim Bun yang mengabaikan `connect.lookup`
   (`lib/undici-transport.ts:1-22`).
2. **Host literal untuk publisher & webhook:** URL dibangun dari konstanta
   host literal per provider (`lib/direct-providers.ts`, `lib/g2-egress.ts`,
   `lib/oauth2-egress.ts`, `lib/tumblr-egress.ts`) atau hostname G2 tervalidasi
   `normalizeG2InstanceHost` (HTTPS, ASCII punycode, tanpa port/userinfo/query,
   `lib/g2-instance-host.ts:11-35`). Dilarang menerima URL bebas dari client.
3. **Redirect aman:** `redirect: 'manual'`; method non-idempoten tidak
   mengikuti 3xx termasuk 307/308 same-origin; header sensitif
   (`CREDENTIAL_HEADER_NAMES`, `SENSITIVE_HEADER_PATTERN`) dihapus saat lintas
   origin (`lib/safe-fetch.ts:32,44-56,135-136,321-328`).
4. **Anggaran eksplisit:** `timeoutMs` (cap `MAX_CALLER_TIMEOUT_MS`) dan
   `maxBytes` wajib pada egress produksi; body dibaca dengan batas
   (`lib/safe-fetch.ts:38-40,199-240,269-287,387`).
5. **`allowLoopbackHttp`** hanya opt-in untuk self-host/test yang sadar;
   produksi publisher/webhook **tidak** menyetelnya
   (`services/webhook-dispatch-service.ts:90-100`), dan
   `SSRF_ALLOWED_PRIVATE_CIDRS` kosong secara default (fail-closed).
6. Webhook keluar memakai `X-Penglaris-Signature` HMAC + `User-Agent
   Penglaris-Webhooks/1.0` (`services/webhook-dispatch-service.ts:23,86-87`),
   3xx bukan delivery; tidak ada `fetch(userUrl)` langsung di feature code.

## AI-off & pagar executor

- Katalog 31 provider read-only (`lib/ai-provider-catalog.ts:11-60`); lifecycle
  `retired` → 410, `deprecated` → 400 untuk konfigurasi baru
  (`lib/provider-lifecycle.ts:16-24`).
- `POST /ai/suggest`: hanya 5 provider pilot
  `{apertus, kimi, zai, nvidia, demonroute}`
  (`services/ai-suggest-service.ts:16-95`); satu permukaan `suggest()` memegang
  semua pagar: throttle sinkron 60/menit per org **sebelum** resolusi/caps/
  egress, caps dua lapis (`ai_spend_logs` + `organizations.aiBudget*`) dengan
  buffer `30 × ceiling` per-call, egress literal `safeFetch`, spend tercatat
  (`ai-suggest-service.ts:122-128,250-351,387,463`).
- `POST /ai/compliance`: tabel spec sendiri `{kimi, zai, nvidia, demonroute}`
  (apertus absen), throttle 30/menit per org, caps null-ganda AI-off,
  `response_format: json_object`, **satu insert spend untuk setiap 2xx**
  termasuk respons invalid, error jujur 429/502 generik tanpa detail upstream
  (`services/ai-compliance-service.ts:15-28,95,141-148,178,322-540`).
  `COMPLIANCE_LIVE_PROVIDERS` **KOSONG** di produksi → seluruh permukaan inert
  sampai smoke live `response_format` dicatat PM; injeksi `liveProviders` hanya
  test-only (`ai-compliance-service.ts:22-28,95`).
- Limiter per-org in-process dan pre-check sum DB hanya valid pada **satu
  proses**; scale-out multi-instance membutuhkan reservasi atomik terdistribusi
  + re-review security sebelum diizinkan.

## Bukti publisher & notifikasi

- Tidak boleh ada state `PUBLISHED` tanpa bukti eksternal: `releaseURL` HTTPS
  valid **dan** `externalId` dari respons tervalidasi, dicek sebelum UPDATE
  atomik (`services/job-runner.ts:127-162`). Dilarang URL template/fabricated;
  saat publisher tak tersedia, `UnconfiguredPostPublisher` gagal jujur
  (`services/post-publisher.ts:22-37`).
- Seluruh notifikasi user-facing lewat `NotificationService.notify`
  (`services/notification-service.ts:34-50`), 10 kategori
  (`lib/notifications.ts:4-10`), realisasi saat ini **in-app saja**; feature
  code dilarang mengirim email/push langsung atau menulis tabel notifikasi.

## Log, error & telemetri

- `handleError` mengembalikan pesan generik per kode, dan untuk error tak
  tertangani hanya mencatat `[requestId] error.name` **tanpa body, header,
  secret, atau PII** (`middleware/error-handler.ts:18-46`). Dilarang
  `console.log` berisi kredensial/token/email di service atau route.
- Rate limiter publik memakai hash token + IP, bukan token mentah sebagai key
  (`lib/public-rate-limit.ts:11-30`); telemetri AI hanya mencatat kategori
  hasil + latensi + status, bukan prompt/respons
  (`services/ai-suggest-service.ts:130-140,235-237`).

## Checklist sebelum selesai

- [ ] Route baru memasang `authGuard`, gate yang disengaja (402/403), dan
      `parseJson` `.strict()`; org difilter dari konteks sesi.
- [ ] Tidak ada `fetch()` langsung, tidak ada URL user-influenced di luar
      `safeFetch`, tidak ada `allowLoopbackHttp` di produksi.
- [ ] Tidak ada secret plaintext, tidak ada env AI-key fallback, tidak ada
      log/telemetri yang membocorkan secret/PII.
- [ ] Perubahan AI mempertahankan throttle/caps/spend dan aktivasi compliance
      tetap kosong di produksi.
- [ ] Publisher baru memenuhi bukti `PUBLISHED` nyata dan termasuk daftar
      channel yang diizinkan (tidak scope-cut).
- [ ] `bun run --cwd apps/api test` dan `bun run test` hijau.
