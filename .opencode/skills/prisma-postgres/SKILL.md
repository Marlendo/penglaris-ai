---
name: prisma-postgres
description: Prisma 6.5.0 + Postgres jalur data Postmill — schema di libraries/nestjs-libraries/src/database/prisma/schema.prisma, migrasi committed (Dev BE author, DevOps apply-only via migrate deploy), kolom baru nullable/defaulted, expand-contract + ALLOW_DESTRUCTIVE_SCHEMA untuk destruktif, prisma-generate, hanya repository sentuh Prisma, dua gate CI schema di tools/db. Wajib untuk agent backend dan DevOps pada pekerjaan data.
---

# Prisma Postgres (jalur data aktual Postmill)

Status: **aktual** — Postgres via Prisma `6.5.0`. Schema pusat: `libraries/nestjs-libraries/src/database/prisma/schema.prisma` (domain directories di bawah `prisma/<domain>/` untuk repository). Perintah lewat root scripts pnpm (cek `package.json` aktual: `prisma-generate`, `prisma-migrate-dev/-deploy/-resolve`, `prisma-migrate-deploy-safe`, `prisma-schema-check`). Rulebook SSOT: `agents/database.md` + `agents/backend.md` (konvensi repository) — skill ini me-forward keduanya. **Repo ini production dengan banyak user**: setiap perubahan schema wajib migration story + backward-compatible bila memungkinkan.

## Schema & query

- Hanya `*.repository.ts` (`libraries/nestjs-libraries/src/database/prisma/<domain>/`) yang menyentuh Prisma client; service/manager memanggil repository; controller tidak pernah. Registrasi repository+service mengikuti pola `database.module.ts` existing — ikuti area yang disentuh.
- Perubahan model: kolom baru **nullable atau punya default**; index/unique/FK dari awal mengikuti kebutuhan jalur query spec (jangan duplikat index sama; constraint lintas-baris tetap divalidasi service). Enum baru = migration (per `agents/database.md`), jangan ubah enum existing secara destruktif.
- Query service/repository selalu memfilter dari konteks auth (org/user) — input client tidak dipercaya mentah. Hindari N+1 pada jalur daftar/laporan.
- Setelah edit schema: `pnpm run prisma-generate` wajib (client terindeks postinstall juga) sebelum typecheck/test memakai tipe baru.

## Migrasi — AUTHOR vs APPLY (keras)

- **Author = Dev BE saja**: edit `schema.prisma` → buat migration committed (alur `agents/database.md`/`schema-change`) → review SQL hasil generate baris-per-baris (rename/drop destruktif = STOP, jangan terima diam-diam; destruktif sah hanya dengan expand-contract + `ALLOW_DESTRUCTIVE_SCHEMA=true`). Catat nama folder migrasi di return.
- **Apply = DevOps saja** (atau jalur `migrate deploy` yang disahkan spec): `pnpm run prisma-migrate-deploy` untuk DB shared/production — satu-satunya jalur apply ke shared/production; script aman production `pnpm run prisma-migrate-deploy-safe` (`tools/db/migrate-deploy-safe.mjs`) mengikuti konteksnya. DILARANG `prisma db push` (termasuk `--accept-data-loss`/`--force-reset`) ke DB shared/production — itu hanya prototyping/reset lokal. DILARANG Dev BE apply ke production, DILARANG DevOps menjalankan generate/edit schema.
- Migrasi yang sudah ter-apply tidak diedit — perubahan berikutnya migration baru. Sebelum migrasi apa pun: `git status` folder `prisma/migrations` konsisten (tidak ada generate setengah jalan), dan dua gate CI schema (`tools/db/schema-check.sh` dkk) lolos bila relevan (jalankan `pnpm run prisma-schema-check` bila area disentuh memintanya).
- Destruktif terhadap production (drop/truncate/migrasi merusak data existing) wajib gate terpisah: human ketik persis `saya yakin` + klasifikasi target eksplisit di spec. Default perubahan bersifat expand-contract dua tahap agar user existing tidak rusak di tengah deploy.

## Sebelum return

- Gate: `pnpm run prisma-generate` sukses + typecheck/test package disentuh + bukti SQL migrasi dibaca baris-per-baris; untuk perubahan schema: bukti migration ter-generate (nama folder) + smoke query lokal bila diminta spec. Catat exit code.
- Jangan commit `.env`/kredensial DB; rujuk nama key saja. Bila spec menetapkan perubahan jalur data dari Prisma/Postgres, laporkan itu di return ke PM/human — jangan diam-diam mengganti/menambah jalur database lain.
