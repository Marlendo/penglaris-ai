# AGENTS.md — Penglaris AI

Titik masuk untuk AI coding agent di repositori **Penglaris AI**. Dokumen ini mengikat;
bila dokumen atau `plan/` berbeda dengan kode, **kode yang menang**. Baca
[`ARCHITECTURE.md`](./ARCHITECTURE.md) untuk alur sistem dan peta
[`agents/README.md`](./agents/README.md) untuk dokumen per area.

## Peta repositori

Monorepo **Bun workspaces** (`package.json:17-22`, lock `bun.lock`; pnpm tidak dipakai lagi):

| Path | Peran |
|---|---|
| `apps/api/` | Hono API, port `PORT ?? 3000` (`apps/api/src/index.ts:28,69`), entry `Bun.serve`; routes tipis, services, middleware, lib, `wrangler.toml` lokal |
| `apps/web/` | Vite + React + React Router + Tailwind 4, port dev `5174` strict, proxy `/api` → `http://localhost:3000` dengan rewrite buang prefiks `/api` (`apps/web/vite.config.ts:5,15-29`), `wrangler.toml` lokal |
| `packages/db/` | Drizzle schema (`src/schema/*`), klien SQLite lokal (`src/client.ts`), seed RBAC & dev (`src/seed/*`), migrasi SQL (`drizzle/*.sql`), helper `applyMigrations` |
| `packages/domain/` | Kontrak `CacheStore`, `InMemoryCacheStore`, `AppError` & tipe envelope (tanpa dependensi runtime) |
| `plan/` | Artefak orkestrasi PM (spesifikasi, keputusan scope-cut, review SA/security), **bukan kontrak runtime** |
| `agents/`, `docs/manual-testing/` | SSOT pengembangan agent dan tutorial human full-flow |

`version.txt` (`v1.6.0`) **tidak diubah oleh refactor** dan bukan penanda rilis produk baru.

## Setup & perintah

Semua perintah memakai **Bun** (bun test / bun build), bukan pnpm, Vitest, Jest, atau Playwright.

```bash
bun install                       # root workspaces, menghasilkan bun.lock
bun run build                     # root: apps/api build && apps/web build
bun run test                      # root: apps/api test && apps/web test && packages/db test

bun run --cwd apps/api dev        # "bun --hot src/index.ts"
bun run --cwd apps/api start      # "bun src/index.ts"
bun run --cwd apps/api test       # "bun test"
bun run --cwd apps/api build      # "bunx tsc --noEmit && bun build src/index.ts --outdir dist --target bun ..."
bun run --cwd apps/web dev        # "vite" (port 5174)
bun run --cwd apps/web build      # "tsc --noEmit && vite build"
bun run --cwd apps/web test       # "bun test"
bun run --cwd packages/db test    # "bun test"
bun run --cwd packages/db build   # "bunx tsc --noEmit"
bun run --cwd packages/db db:generate  # "bunx drizzle-kit generate"
```

Sumber nama script: `package.json:23-26`, `apps/api/package.json:7-12`,
`apps/web/package.json:7-12`, `packages/db/package.json:12-17`,
`packages/domain/package.json:11-14`. Root `package.json` tidak memiliki `dev`,
`lint`, atau script migrasi.

Env aktual (18 variabel, placeholder aman di `.env.example`): `JWT_SECRET`,
`ENCRYPTION_KEY`, `NODE_ENV`, `PORT`, `DB_PATH`, `PUBLIC_BASE_URL`,
`FRONTEND_URL`, `IS_GENERAL`, `BILLING_ENABLED`, `JOBS_ENABLED`,
`JOB_INTERVAL_MS`, `JOB_BATCH_SIZE`, `MEDIA_STORAGE_DIR`, `MAX_FILE_SIZE_MB`,
`WEBHOOK_SIGNING_SECRET`, `OUTBOUND_HTTP_TIMEOUT_MS`, `WEBHOOK_TIMEOUT_MS`,
`SSRF_ALLOWED_PRIVATE_CIDRS`. **Tidak ada env AI-key fallback.**

## Golden rules stack baru

1. **Layering:** route tipis (`apps/api/src/routes/*`) → service
   (`apps/api/src/services/*`) → Drizzle lewat `@penglaris/db`. Logika bisnis
   tidak ditaruh di route; query Drizzle tidak ditaruh di luar service/repo
   helper yang sudah ada. `apps/api/src/app.ts` adalah satu-satunya wiring
   route (`app.ts:107-199`).
2. **Envelope & DTO strict:** semua sukses dibungkus `success()` dan error
   `failure()` dengan `requestId` (`lib/envelope.ts:11-38`). Body JSON wajib
   `parseJson(c, schema)` dengan Zod `.strict()` yang menolak field asing → 400
   (`lib/validation.ts:6-19`).
3. **Auth, CSRF & gate:** JWT HS256 + `exp` wajib (`lib/jwt.ts:7-36`),
   sliding renewal (`middleware/auth-guard.ts:19-60`), rotasi refresh
   (`services/auth-service.ts:87-149`), CSRF double-submit untuk mutasi
   cookie-auth (`middleware/csrf-guard.ts:7-36`). Gate **billing 402**
   (`middleware/billing.ts:17-55`) ortogonal terhadap **RBAC 403**
   (`middleware/rbac.ts:19-78`); `isSuperAdmin` hanya bypass RBAC.
   Org selalu diturunkan dari keanggotaan terverifikasi
   (`lib/org-context.ts:9-43`), bukan input client mentah.
4. **Rahasia:** kredensial at-rest AES-GCM berprefix `v2:`
   (`lib/encryption.ts:3-44`) dengan kunci 32 byte dari `ENCRYPTION_KEY`
   (`lib/config.ts:18-31`); tidak ada fallback ke `JWT_SECRET`, tidak ada
   env AI-key.
5. **Outbound HTTP:** seluruh egress user-influenced wajib `safeFetch`
   (`lib/safe-fetch.ts:261-390`) dengan pinning DNS via transport undici relatif
   (`lib/undici-transport.ts:20-22`), host literal, no-follow untuk method
   non-idempoten, timeout/`maxBytes` eksplisit, `allowLoopbackHttp` hanya
   opt-in. Dilarang `fetch(url)` langsung.
6. **AI-off & pagar:** tanpa kredensial BYOK per-org aktif → AI off.
   Executor suggest hanya 5 provider pilot
   `{apertus, kimi, zai, nvidia, demonroute}`
   (`services/ai-suggest-service.ts:16-95`) dengan throttle/caps/spend;
   compliance `COMPLIANCE_LIVE_PROVIDERS` **kosong** di produksi
   (`services/ai-compliance-service.ts:15-28,95`).
7. **Bukti publisher:** state `PUBLISHED` hanya boleh ditulis bila ada
   `releaseURL` HTTPS valid **dan** `externalId` nyata dari respons provider
   tervalidasi (`services/job-runner.ts:127-162`); dilarang URL template atau
   bukti fabricated.
8. **Notifikasi & job:** satu chokepoint `NotificationService.notify`
   (`services/notification-service.ts:34-50`, 10 kategori di
   `lib/notifications.ts:4-10`); job latar `JobRunner` in-process dengan
   `setInterval` dan `JOBS_ENABLED` (`services/job-runner.ts:265-275`,
   `lib/job-config.ts:1-18`). Tidak ada Inngest/Redis/NestJS/Prisma.
9. **Log & error:** `handleError` hanya mencatat `requestId` + `error.name`
   tanpa body/secret/PII (`middleware/error-handler.ts:18-46`).

## Batas kemampuan — scope-cut permanen

Berikut **tidak didukung, jangan dijanjikan atau diimplementasikan ulang**
(keputusan pemilik permanen, tercatat di `plan/pm_0001_penglaris-ai-full-refactor.md`):

- Eksekusi studio 38 provider + 4 studio bespoke; designer editor/render &
  `designBatches` pipeline.
- AI generator/agent/MCP/streaming dan permukaan utility baru (hashtags,
  translate, variants, repurpose, best-time, comment-reply).
- Social-comments sync/reply mutation; analytics ingestion; comms OAuth
  handshake; VPN proxy egress; storage active-provider switch/migration.
- Org-portability archive creation/download + DELETE account; template-store
  marketplace; brand RAG/knowledge ingestion; autopost execution.
- Publisher: Twitch, Telegram, LINE, Wrapcast, LinkedIn, GMB, YouTube,
  Discord, X, TikTok, Dribbble, Pinterest, VK, Whop.
- AI provider: `qwen`, `minimax`, `deepinfra`, `siliconflow`.

Permukaan katalog/read-only yang tetap tampil (studio catalog, stock browser,
extended-config catalogs) **tidak boleh diklaim hidup sebagai eksekusi**.

## Status Cloudflare

Konfigurasi lokal tersedia: `apps/web/wrangler.toml`
(`pages_build_output_dir = "./dist"`; `wrangler pages dev` lokal terbukti HTTP
200) dan `apps/api/wrangler.toml` (binding placeholder D1/KV/R2/Queue).
**Runtime API `workerd` ditunda eksplisit** — penghalang aktual: `bun:sqlite`
melalui `@penglaris/db`, entry `Bun.serve` IIFE, undici DNS-pinning,
`Bun.write` pada media storage, dan interval JobRunner. Tidak ada deploy,
provisioning, atau kredensial Cloudflare. Port ke Workers (driver D1, adapter
KV `CacheStore`, R2, `safeFetch` Workers, Queues/cron) adalah pekerjaan fase
terpisah; lihat [`ARCHITECTURE.md`](./ARCHITECTURE.md).

## Baca lebih lanjut

- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — alur request, klaster DB, publisher,
  AI, job/webhook/notifikasi, cache, status Cloudflare.
- [`agents/README.md`](./agents/README.md) + `agents/backend.md`,
  `agents/database.md`, `agents/security.md`, `agents/frontend.md`,
  `agents/ui-standards.md`, `agents/testing.md`.
- `plan/` hanya untuk jejak keputusan orkestrasi, bukan spesifikasi runtime.
