---
name: drizzle-sqlite
description: Jalur data Penglaris AI — Drizzle ORM 0.38 + SQLite lokal (bun:sqlite) di packages/db (schema per cluster di src/schema/*, klien di src/client.ts, seed/RBAC catalog di src/seed/*, migrasi SQL committed di packages/db/drizzle/*.sql), generate via bunx drizzle-kit generate (script db:generate), apply lokal saat startup dev via applyMigrations; Cloudflare D1 adalah target runtime masa depan (driver belum dipasang). Wajib untuk agent backend pada pekerjaan schema/query dan agent DevOps hanya untuk apply.
---

# Drizzle + SQLite (Penglaris AI)

Status: **aktual** — `@penglaris/db`. Verifikasi: `packages/db/package.json` (deps `drizzle-orm ^0.38.0`, dev `drizzle-kit ^0.30.0`, scripts `build`=`bunx tsc --noEmit`, `test`=`bun test`, `db:generate`=`bunx drizzle-kit generate`), `packages/db/src/client.ts` (driver `bun:sqlite`, `DB_PATH` env, default `:memory:`), `packages/db/drizzle/` (SQL committed + `meta/`), `packages/db/src/testing/` (helper migrasi test). Rulebook: `docs/database.md`.

## Aturan schema
- Satu-satunya author migrasi: **Dev BE**. DevOps hanya APPLY; agent lain dilarang edit schema/migrasi.
- Alur wajib: ubah schema di `packages/db/src/schema/*` → `bunx drizzle-kit generate` (atau `bun run --cwd packages/db db:generate`) → review SQL hasil generate (jangan hand-edit hasil generate tanpa alasan tercatat; perbaikan pada SQL yang sudah ter-commit sesudahnya hanya untuk koreksi jelas dan dinyatakan) → commit schema + SQL + snapshot `meta/` dalam change yang sama.
- JANGAN `drizzle-kit push` ke DB bersama/production; jalur apply satu-satunya adalah migrasi committed yang dijalankan applyMigrations saat startup (dev) — untuk target bersama itu wewenang DevOps atas perintah eksplisit human.
- Kolom baru **nullable atau ber-default**; destruktif (drop/rename tipe/ubah arti) = expand-contract bertahap (tambah baru → backfill → kontrak lama dipensiunkan di change terpisah). Dilarang destruktif tanpa gate `saya yakin` dari human untuk data target bersama.
- Setiap tabel bisnis punya scope org/user yang jelas di schema; query lintas-org hanya lewat jalur admin eksplisit. Indeks untuk kolom filter organisasi/status yang dipakai query panas.
- Seed katalog (RBAC 18×5, AI catalog 31) hidup di `src/seed/` — perubahan katalog = ubah seed + test terkait, bukan SQL manual.
- `bun:sqlite` adalah API khusus Bun yang terisolasi di `client.ts`; kode lain hanya bergantung pada `drizzle-orm` + tipe schema dari `@penglaris/db` (supaya port D1 kelak hanya mengganti driver).

## Query & test
- Hanya service di `apps/api/src/services/*` (dan helper testing/seed di packages/db) yang menyentuh DB; route handler tidak query langsung.
- SQL mentah (`db.all/get/run` atau `sql\`\``) hanya untuk kebutuhan terbukti (migrasi data, agregat kompleks) dan wajib ter-scope tenant + teruji.
- Test migrasi: `packages/db/src/migration.test.ts` + `client.test.ts` wajib hijau sesudah schema berubah; test area di `apps/api` yang menyentuh tabel ikut hijau.
- Smoke lokal: jalankan API dengan `DB_PATH` file sqlite sementara, verifikasi migrasi ter-apply dari nol, lalu bersihkan file sementara.

## Cloudflare (belum aktif)
- `apps/api/wrangler.toml` hanya placeholder binding (`DB` D1 dsb.) — **driver D1 belum dipasang** dan runtime workerd API belum jalan (`bun:sqlite` tidak ada di workerd). Jangan klaim skema/query "sudah D1-compatible" tanpa bukti bundling; tulis sebagai catatan portabilitas saja.
