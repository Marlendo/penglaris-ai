---
name: cloudflare-local
description: Konfigurasi Cloudflare lokal Penglaris AI — wrangler.toml di apps/api (penglaris-api, main src/index.ts, binding placeholder DB/CACHE/MEDIA/JOB_QUEUE) dan apps/web (penglaris-web Pages, output ./dist), wrangler dev lokal SEBATAS bukti (FE Pages lokal terbukti HTTP 200; runtime API workerd BELUM jalan karena bun:sqlite + entry Bun.serve), TANPA deploy/provisioning/credential/login. Wrangler CLI boleh via bunx; runtime target adalah workerd (bukan Bun). Untuk agent DevOps.
---

# Cloudflare Local (Penglaris AI)

Status jujur (terbukti di Phase 9a): **config + audit + FE lokal terbukti; runtime API workerd ditunda**. Jangan klaim sebaliknya.

## Fakta
- `apps/api/wrangler.toml`: name `penglaris-api`, main `src/index.ts`, `nodejs_compat`, binding placeholder nol-credential, `[vars]` kosong. `apps/web/wrangler.toml`: `penglaris-web`, `pages_build_output_dir="./dist"`.
- `wrangler pages dev` lokal untuk FE: **HTTP 200 terbukti** (halaman + aset).
- `wrangler dev` API: **gagal bundling** — `bun:sqlite` (via `@penglaris/db`/drizzle-orm) tak ter-resolve di workerd, entry masih IIFE `Bun.serve` tanpa default fetch export. Penghalang lain tercatat di `docs/ARCHITECTURE.md`: migrasi startup via `node:fs`, media `Bun.write/Bun.file`, undici DNS-pinning, JobRunner `setInterval`.
- Wrangler **CLI** boleh dijalankan via `bunx wrangler ...`; itu tidak mengubah fakta runtime target = workerd (isolate V8 Cloudflare), bukan Bun. `nodejs_compat` hanya membantu sebagian API `node:*`, bukan API khusus Bun.

## Aturan keras DevOps (jalur ini)
- **Deploy hanya atas perintah eksplisit human di sesi itu** — tidak pernah otomatis. Tanpa perintah persis itu: hanya config lokal + percobaan `wrangler dev` lokal terbatas.
- DILARANG: Cloudflare login/credential, provisioning resource nyata (D1/KV/R2/Queue), memasukkan secret ke `[vars]`/toml ter-commit (hanya nama binding/komentar), deploy preview/production diam-diam.
- Migrasi DB: jalur ini tidak meng-apply migrasi apa pun (tidak ada DB Cloudflare). Untuk DB lokal bersama, apply hanya oleh DevOps via migrasi committed `packages/db/drizzle/` atas perintah eksplisit; DILARANG generate schema di jalur deploy.
- Target ambigu (dev/staging/prod tak jelas) = STOP klarifikasi.
- Image Docker: **tidak ada** di stack baru (artefak Docker lama sudah dihapus saat cutover) — jangan bangun/publish image; gate tag `version.txt` lama tidak berlaku di jalur wrangler lokal.

## Checklist jalur lokal
1. Baca `wrangler.toml` aktual kedua app + `docs/ARCHITECTURE.md` bagian Cloudflare.
2. FE: `bunx wrangler pages dev apps/web/dist` (setelah `bun run --cwd apps/web build`) → curl halaman+aset → kill + verifikasi port bebas.
3. API: `bunx wrangler dev` di `apps/api` → catat output bundling apa adanya (gagal di `bun:sqlite` = bukti diterima, laporkan sebagai blocker runtime, jangan akali dengan tambalan diam-diam).
4. Laporan: perintah + exit code + status HTTP + daftar blocker porting runtime bila ditanya lanjutan (D1 driver, KV CacheStore, R2 media, safeFetch Workers redesign = security review wajib, Queues/cron).
