---
name: hono-backend
description: Backend Penglaris AI — Bun + Hono + TypeScript di apps/api (entry Bun.serve src/index.ts port PORT||3000, app di src/app.ts, route handler tipis di src/routes/*, logic di src/services/*, util aman di src/lib/*, middleware auth/billing/RBAC/CSRF di src/middleware/*), Zod DTO strict, Drizzle via @penglaris/db, jose JWT HS256, safeFetch undici DNS-pinning, job runner in-process. Forward docs/backend.md + docs/security.md. Wajib untuk agent backend.
---

# Hono Backend (Penglaris AI)

Status: **aktual** — `apps/api`. Verifikasi sebelum coding: `apps/api/package.json` (`dev`: `bun --hot src/index.ts`, `build`: `bunx tsc --noEmit && bun build ... --target bun`, `test`: `bun test`), `src/index.ts` (port `Number(process.env.PORT ?? 3000)`, `Bun.serve`), `src/app.ts` (registrasi semua route), pola route+service existing di `src/routes/`+`src/services/`. Rulebook: `docs/backend.md` + `docs/security.md`.

## Layering (wajib)
- **Route tipis** (`src/routes/<area>.ts`): parse/validasi DTO, panggil service, bentuk respons envelope. Tanpa query DB dan tanpa logika bisnis di route.
- **Service** (`src/services/<area>-service.ts`): logika domain; satu-satunya yang memanggil `@penglaris/db` (Drizzle) di luar test/seed, dan yang menyentuh publisher/provider egress.
- **Lib** (`src/lib/`): util lintas-area (crypto/encryption, jwt, safe-fetch + undici-transport, config env fail-closed, envelope, pagination, id).
- Test berdampingan: `src/<area>.test.ts` (bun test) per fase/area — pola `phase4*.test.ts` adalah preseden; test baru mengikuti pola injeksi existing (fetchImpl/transport palsu, DB sqlite in-memory via `@penglaris/db` testing helper), bukan mock framework baru.

## Kontrak & gate
- DTO **Zod strict** (`.strict()`): field tak dikenal ditolak. Jangan longgarkan jadi loose demi "kompatibilitas".
- Respons envelope tunggal (`src/lib/envelope.ts`); error dipetakan ke kode stabil, pesan internal tidak bocor ke klien.
- Dua gate ortogonal tetap: **billing** (middleware `billing.ts` → **402**) dan **RBAC** (middleware `rbac.ts` → **403**); `isSuperAdmin` melewati RBAC saja, tidak billing. Gate disengaja per-route mengikuti preseden area sejenis — jangan tambah/hapus diam-diam.
- CSRF: route mutasi cookie-auth wajib lewat `csrf-guard.ts` (cookie `csrf_token` + header). Auth sesi: JWT `jose` HS256 + `exp` wajib, refresh rotation + reuse-revoke; secret <32 char fail-closed (`lib/config.ts`, `JWT_SECRET`/`ENCRYPTION_KEY` tanpa fallback silang).
- Outbound HTTP yang dipengaruhi input user/tenant **wajib** lewat `safeFetch` (`src/lib/safe-fetch.ts`, transport pinning `undici-transport.ts`): host tervalidasi, tanpa redirect ikutan untuk pengiriman, timeout+cap byte eksplisit (S7 di `plan/security_0001_safefetch-rereview.md`). DILARANG `fetch` mentah ke URL tenant.
- Secret per-org hanya tertulis sebagai ciphertext `v2:` (AES-GCM, `src/lib/encryption.ts`); tidak ada env AI-key fallback — tanpa active AI provider per-org, AI off untuk org itu.
- Publisher: PUBLISHED hanya dengan bukti nyata dari respons provider (id asli + releaseURL dibangun/tersalin dari data respons tervalidasi per kontrak channel di `plan/security_*`). Publisher default `UnconfiguredPostPublisher` selalu gagal jujur ke ERROR. DILARANG fabrikasi id/URL template.
- Notifikasi user-facing hanya lewat `NotificationService.notify` (chokepoint, kategori terdaftar) — jangan panggil channel email/push langsung dari fitur.
- Jobs: in-process `JobRunner` (`src/services/job-runner.ts`, interval `JOB_INTERVAL_MS`, `JOBS_ENABLED`) — bukan antrean eksternal; pekerjaan berkala baru = entry runner + idempotency event-unique.

## DB & migrasi
- Schema Drizzle di `packages/db/src/schema/*` (per cluster), migrasi SQL committed di `packages/db/drizzle/`; Dev BE adalah satu-satunya **author** perubahan schema (skill `drizzle-sqlite`). Kolom baru nullable/defaulted; destruktif = expand-contract.
- Query tenant selalu ter-scope org dari konteks terautentikasi, bukan dari body/query.

## Gate
- `bun run --cwd apps/api test` (bun test; suite area + safe-fetch/publisher/AI) dan `bun run --cwd apps/api build`.
- Jangan jalankan full suite kecuali gate tugas meminta; catat exit code.

## Dev server lokal — satu instance, cek dulu, kill terverifikasi (SSOT di skill `project-orchestration`)
Port `PORT||3000` dari `src/index.ts:28`. `lsof -i :3000` + curl `/health` (route `src/routes/health.ts`) DULU — nyala sehat → **REUSE**; port app lain → STOP. Start maks 1x: `bun run --cwd apps/api dev` foreground dalam shell yang sama, lalu curl, lalu kill milik sendiri + verifikasi port bebas. Env test lokal hanya via shell yang membutuhkan (jangan cat `.env`).
