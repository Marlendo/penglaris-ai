---
name: nestjs-backend
description: Backend Postmill NestJS thin controller di apps/backend + logic di libraries/nestjs-libraries — layering Controller→Service→Repository (hanya repository sentuh Prisma), DTO class-validator whitelist, gate billing 402 vs RBAC 403 + CSRF cookie-auth, safeFetch, EncryptionService, ProviderKernel/ProviderResolutionService satu jalur + lifecycle versi, Inngest jobs, NotificationService chokepoint, openapi:generate untuk route/DTO berubah. Forward docs/backend.md + docs/security.md + docs/ARCHITECTURE.md. Wajib untuk agent backend.
---

# NestJS Backend (Postmill)

Status: **aktual** — `apps/backend` (thin) + `libraries/nestjs-libraries` (logic) + `libraries/providers` (kernel + provider per package). Verifikasi sebelum coding: `apps/backend/package.json` scripts (port `PORT||3000`, build `nest build`, test vitest), registrasi controller di `apps/backend/src/api/api.module.ts`, pola DTO/service/repository existing, schema Prisma aktual bila DB disentuh. Rulebook SSOT: `docs/backend.md` (layering+resep) + `docs/security.md` (invariant) + `docs/ARCHITECTURE.md` (Inngest) + `docs/ARCHITECTURE.md` — skill ini me-forward keduanya.

## Pola aplikasi (resep)

- **Layering:** Controller → Service → Repository (→ Manager bila terlibat). Hanya `*.repository.ts` di `libraries/nestjs-libraries/src/database/prisma/<domain>/` yang menyentuh Prisma. Controller tipis: ekstrak org/user dari request, panggil satu service, return hasilnya — **tanpa logic bisnis**, tanpa query Prisma langsung. Cross-domain read lewat **service** pemilik domain, bukan repository-nya; leaf-read sanctioned bertanda `// layering: sanctioned leaf-read` jangan ditambah dan jangan "diperbaiki".
- Registrasi: controller cookie-auth **wajib** masuk array `authenticatedController` di `api.module.ts` (auto `AuthMiddleware` + `CsrfMiddleware`) — kelupaan = tanpa auth DAN tanpa CSRF (celah diam-diam). Publik/webhook/OAuth-callback ke `controllers` langsung; service backend-only ke `providers`.
- **DTO:** shared DTO di `libraries/nestjs-libraries/src/dtos/<domain>/` (atau atop controller bila single-controller). Dekorasikan **setiap** field diterima dengan class-validator (`@IsString()`, `@IsOptional()` + validator) — global ValidationPipe `whitelist + forbidNonWhitelisted` (`apps/backend/src/main.ts`) menolak field tak terdeklarasi dengan 400. Field opsional baru wajib dinyatakan di DTO.
- **Gate disengaja per route** (keduanya global guards; route boleh memakai keduanya): billing `@CheckPolicies(...)` (`PoliciesGuard`) → **402**; RBAC `@RequirePermission(resource, action)` (`OrgRbacGuard`) → **403**. `isSuperAdmin` bypass RBAC bukan billing. Tambahkan `@Throttle()` di route sensitif (default global ~600/h per IP via `API_LIMIT`).

## Kontrak HTTP & keamanan backend

- Error via `HttpException` eksplisit; `Logger`, bukan `console.log`. Tidak ada secret/PII di log/error storage/Sentry (scrubber `libraries/nestjs-libraries/src/sentry/initialize.sentry.ts` backstop — capture dimatikan di sumber untuk yang sensitif).
- Setiap query memfilter dari konteks auth (org/user dari token) — input client (`organizationId`, ID orang lain) tidak dipercaya mentah (cegah IDOR lintas-org). `message` yang dikonsumsi FE berbahasa kerja pengguna akhir tanpa vendor tak perlu/istilah internal/path/field internal/token; detail teknis hanya di log.
- **Outbound HTTP** user-influenced hanya lewat `safeFetch` (`libraries/nestjs-libraries/src/dtos/webhooks/safe.fetch.ts`) — DILARANG bare `fetch(userUrl)` (SSRF DNS-rebinding/redirect). `SSRF_ALLOWED_PRIVATE_CIDRS` hanya opt-in self-hosted.
- **Secrets:** hanya `EncryptionService` (AES-GCM `v2:`) — baca per-org lewat rute org, global lewat `AuthService.fixedEncryption`, jangan tertukar untuk satu row. Tidak pernah plaintext, tidak pernah ke FE/log. JWT verifikasi pin `algorithms: ['HS256']`, token baru bawa `exp` sliding, session-auth wajib `exp`. ID/secret pakai CSPRNG.
- Redis: DILARANG blocking command (BRPOP/BLPOP/BRPOPLPUSH) di `ioRedis` bersama — pakai `ioRedis.duplicate()`.
- `NOT_SECURED` adalah toggle dev-only (helmet/HSTS/cookie) — jangan pernah set di production (oleh kode mana pun).

## Provider, jobs & notifikasi

- **ProviderKernel adalah satu-satunya jalur resolusi** (`ProviderResolutionService`, `libraries/providers/kernel`): alamat `domain/providerId@version`, lifecycle `preview → active → deprecated (tolak write baru) → retired (410)`. DILARANG hidupkan registry legacy/kill-switch yang sudah dihapus. Tambah provider: ikuti `docs/ARCHITECTURE.md` → doc domain (`ai.md`/`social.md`/dst) persis resepnya; hasilkan metadata via codegen tools terkait, jangan hand-edit artefak generated.
- **Channel credentials:** `OrgProviderConfiguration` terenkripsi selalu menang; fallback OAuth-app env live per-request tidak dipersist dan **channels only**, funnel `IntegrationManager.getClientInformation`. **AI tidak ada env fallback**: tanpa active AI provider per-org ⇒ AI off di utility/generator/agent/mcp; key di `AIOrgProviderConfig` terenkripsi.
- **Jobs:** background/scheduled = fungsi **Inngest** (katalog+resep `docs/ARCHITECTURE.md`); id idempotency wajib **event-unique**. Tidak ada poll loop `while(true)`/continueAsNew (sudah dihapus).
- **Notifikasi:** user-facing hanya `NotificationService.notify` (chokepoint) — feature code DILARANG panggil `EmailService` langsung. Kategori baru = 10 tempat lockstep (DTO, toggles default, panel FE) per `docs/ARCHITECTURE.md`.
- **OpenAPI:** `openapi.yml` **generated dari controller — jangan hand-edit**. Route/DTO berubah → `pnpm run build:backend && pnpm run openapi:generate` (butuh `DATABASE_URL`/`REDIS_URL`/`JWT_SECRET` karena AppModule dibangun), commit hasilnya. Perkaya via `@ApiOperation`/`@Api*Response`/JSDoc, bukan edit YAML.

## Sebelum return

- Gate aktual: `vitest run --root apps/backend` dan/atau `--root libraries/nestjs-libraries` (+ `--root libraries/providers` bila provider disentuh) sesuai area — catat exit code + bukti smoke curl endpoint kunci spec. Jangan jalankan full `pnpm run test` kecuali prompt memintanya.
- **Dev server lokal — satu instance, cek dulu, kill terverifikasi (SSOT di skill `project-orchestration`):** port `PORT||3000` dari config aktual. `lsof -i :<port>`/`ss -tlnp` + curl health DULU — nyala sehat → **REUSE, DILARANG start ulang**; port app lain → STOP. Subagent DILARANG `background:true` persisten; maks 1x start/task, restart maks 1x setelah port bebas; yang start wajib kill termasuk anak proses lalu verifikasi port bebas; DILARANG `pkill -f nest` pola lebar. Baris pre-check/cleanup wajib di laporan. Flag perf `DEV_DISABLE_*` tersedia bila perlu meringankan (daftar `docs/README.md`).
- Return `Self-Verification Report` (+ sebut `openapi.yml` berubah bila route/DTO berubah, dan nama migrasi bila schema berubah); temuan frontend = ESKALASI ke PM, jangan edit frontend.
