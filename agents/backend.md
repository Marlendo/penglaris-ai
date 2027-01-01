# Resep backend — `apps/api`

Panduan implementasi untuk Hono + Bun di `apps/api`, bersama `@penglaris/db`
dan `@penglaris/domain`. Aturan umum ada di [`../AGENTS.md`](../AGENTS.md),
arsitektur di [`../ARCHITECTURE.md`](../ARCHITECTURE.md), invarian keamanan di
[`security.md`](./security.md), perubahan skema di [`database.md`](./database.md).

## Layering & struktur

```
apps/api/src/
  index.ts        entry Bun.serve (port, migrasi+seed, wiring publisher & JobRunner)
  app.ts          createApp(deps): satu-satunya wiring route + middleware global
  routes/*.ts     tipis: Hono router, authGuard, gate, Zod .strict(), success()
  services/*.ts   logika bisnis + query Drizzle + egress safeFetch
  middleware/     auth-guard, csrf-guard, billing, rbac, request-id, error-handler
  lib/            jwt, cookies, crypto, encryption, config, safe-fetch,
                  undici-transport, validation, envelope, org-context,
                  provider-lifecycle, spec tables publisher/AI
```

Aturan: route **tidak** berisi query bisnis; service **tidak** menulis
`console.log` bebas; seluruh error dilempar sebagai `AppError` atau ditangani
`handleError` (`middleware/error-handler.ts:18-46`). `createApp` menerima
`AppDependencies` untuk injeksi test-only (db, jwtSecret, encryptionKey,
`cacheStore`, `aiSuggestDeps`, `aiComplianceDeps`, `aiComplianceService`),
bukan untuk menonaktifkan gate di produksi (`app.ts:78-106`).

## Menambah route + DTO

Contoh pola aktual: `routes/organizations.ts:16-60`.

1. Buat `createXRoute(deps: { db: LocalDbClient; jwtSecret?: string })` yang
   mengembalikan `new Hono<AppEnv>()`. Daftarkan di `app.ts` dengan
   `app.route('/', ...)` — urutan penting untuk rute dinamis: route lebih
   spesifik lebih dulu (contoh `/posts/inbox*` sebelum `/posts/:id`,
   `app.ts:124-125`; `/media/designs/batch` sebelum `/media/designs/:id`).
2. Pasang `authGuard({ db, jwtSecret })` pada setiap route non-publik.
3. Deklarasikan body dengan `z.object({...}).strict()` lalu
   `const body = await parseJson(c, schema)` (`lib/validation.ts:6-19`).
   Field tak terdeklarasi otomatis 400; **jangan** memakai `.passthrough()`.
4. Kembalikan `success(c, data, { status?, message? })`
   (`lib/envelope.ts:11-24`); error spesifik lempar
   `new AppError(status, code, message)` dari `@penglaris/domain`.
5. Query params/header juga validasi manual (lihat `routes/studio-catalog.ts`
   untuk 400 pada parameter asing/berbahaya).

## Gate auth, CSRF, RBAC & billing

- CSRF double-submit sudah global di `app.ts:114` — tidak perlu memasang ulang;
  mutasi cookie-auth otomatis butuh `x-csrf-token` = cookie `csrf_token`
  (`middleware/csrf-guard.ts:7-36`).
- RBAC: `requirePermission(db, resource, action)` → 403; resource/action
  dibatasi tipe `PermissionResource`/`PermissionAction` dari
  `@penglaris/db` (`middleware/rbac.ts:19-78`).
- Billing: `billingGuard(db, { creditType? })` → 402; bisa dikombinasikan
  dengan RBAC pada route yang sama (`routes/organizations.ts:46-53`).
  `BILLING_ENABLED=false` mematikan gate untuk self-host; `isSuperAdmin`
  **tidak** bypass billing.
- Konteks org: gunakan `resolveOrgContext(c, db)` atau bind dari membership
  (`lib/org-context.ts:9-43`, `routes/organizations.ts:16-23`), lalu simpan
  di `c.set('orgId', ...)`; **jangan** mempercayai `X-Org-Id` mentah.
- Setiap query yang menyentuh data tenant wajib memfilter
  `organizationId = c.get('orgId')`.

## Menambah service & query DB

- Terima `LocalDbClient` dari `@penglaris/db`; pakai query builder Drizzle
  (`eq`, `and`, `isNull`, `gte`, `sql`) dan `.get()` / `.all()` / `.run()`
  sinkron sesuai pola existing (contoh `services/organization-service.ts`,
  `services/notification-service.ts:57-70`).
- Untuk mutasi yang harus atomik, pakai `UPDATE ... WHERE state = ...`
  dengan `.returning()` untuk memastikan hanya satu pemanggil yang menang
  (`services/job-runner.ts:56-70,144-162`).
- Enkripsi kredensial: `encryptSecret`/`decryptSecret` dari
  `lib/encryption.ts:12-44`, kunci dari `getEncryptionKey` (`lib/config.ts:18-31`).
  Simpan hanya bentuk `v2:`; tidak ada plaintext atau env AI-key fallback.
- Notifikasi user-facing: panggil `notificationService.notify(...)`, jangan
  menulis `notifications`/`notification_reads` atau email langsung
  (`services/notification-service.ts:34-50`).

## Menambah publisher channel

Hanya channel yang tercantum di
[`../AGENTS.md`](../AGENTS.md) yang boleh dipasang; sisanya scope-cut permanen.

1. Tabel spec host-literal & batas panjang/ukuran di `lib/` (contoh
   `lib/direct-providers.ts:1-32`, `lib/oauth2-providers.ts:77-259`,
   `lib/facebook-two-step.ts:55`, `lib/g2-mastodon.ts:49`).
2. Implementasi `PostPublisher` di `services/<channel>-publisher.ts`:
   - resolusi kredensial per-org via `ChannelCredentialsService`;
   - egress **wajib** `safeFetch` dengan URL literal, `redirect: 'manual'`
     (3xx = ERROR, tanpa leg kedua), `timeoutMs` dan `maxBytes` eksplisit;
   - kembalikan `{ releaseURL, externalId }` **hanya** dari respons yang
     benar-benar divalidasi (contoh `services/tumblr-publisher.ts:65,135`).
3. Daftarkan di `ProviderPublisher` pada `apps/api/src/index.ts:43-62`.
   `JobRunner.processClaimed` menolak UPDATE `PUBLISHED` bila `releaseURL`
   bukan HTTPS valid atau `externalId` kosong (`services/job-runner.ts:127-162`).

## Egress aman (safeFetch)

```ts
import { safeFetch } from '../lib/safe-fetch';

const response = await safeFetch(urlLiteral, {
  method: 'POST',
  headers,
  body,
  timeoutMs: 10_000,
  maxBytes: 256 * 1024,
});
```

`safeFetch` (`lib/safe-fetch.ts:261-390`) memblokir IP privat/loopback kecuali
CIDR di `SSRF_ALLOWED_PRIVATE_CIDRS`, mem-pin DNS ke alamat yang diperiksa
melalui `undici` transport relatif (`lib/undici-transport.ts:20-22`, bukan bare
`import 'undici'` yang jatuh ke shim Bun), membatasi redirect dan ukuran body,
serta menolak header sensitif saat lintas origin (`CREDENTIAL_HEADER_NAMES`,
`lib/safe-fetch.ts:45-55`). `allowLoopbackHttp` **hanya** opt-in untuk test
atau self-host yang sadar; produksi publisher/webhook tidak menyetelnya
(`services/webhook-dispatch-service.ts:90-100`).

## Job & webhook

- `JobRunner` (`services/job-runner.ts:265-275`) berjalan in-process dengan
  `setInterval`, `JOBS_ENABLED`, interval default 15 s, batch 5
  (`lib/job-config.ts:1-18`). Claim `QUEUE → PUBLISHING` atomik; kegagalan
  jujur berakhir `ERROR` + notifikasi `post_failed` + webhook `post.failed`.
- `WebhookDispatchService` (`services/webhook-dispatch-service.ts:55-110`)
  mengirim `X-Penglaris-Signature` HMAC dengan `User-Agent
  Penglaris-Webhooks/1.0` lewat `safeFetch` S7; 3xx bukan delivery.

## Gate sebelum selesai

```bash
bun run --cwd apps/api test       # baseline 344 pass, 0 fail
bun run --cwd apps/api build      # tsc --noEmit && bun build
bun run test                      # root: api + web + db
```

Tambahan: cek gate 402/403 pada route baru, verifikasi egress memakai
`safeFetch`, dan pastikan tidak ada secret/PII di log atau pesan error.
