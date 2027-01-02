---
name: cloudflare-deploy
description: Deploy & verifikasi Cloudflare Penglaris AI ala pola palugada — frontend Vite = Cloudflare Pages (wrangler pages deploy dari apps/web), backend Hono = Worker bermasalah runtime (preflight bundling wajib lolos dulu; saat ini terblokir bun:sqlite + entry Bun.serve), auth token non-interaktif CLOUDFLARE_API_TOKEN dari .env root tanpa mencetak value, secret via wrangler secret, migrasi APPLY only. Wajib untuk agent DevOps.
---

# Cloudflare Deploy (Penglaris AI)

Pola ditiru dari skill `cloudflare-deploy` palugada-ai (tabel mode per-app terverifikasi, checklist auth→gate→migrasi→deploy→smoke→rollback, kredensial hanya via exit code), **disesuaikan ke fakta repo ini** — jangan salin mode palugada mentah-mentah (di sana dashboard=Worker static-assets, di sini FE=Pages; backend mereka sudah jalan di workerd, backend kita belum).

Status jujur per app (verifikasi ulang dari `wrangler.toml` + `package.json:scripts` aktual sebelum deploy — jangan deploy dengan tebakan nama project):
- **FE** (`apps/web/wrangler.toml`: name `penglaris-web`, `pages_build_output_dir="./dist"`): mode **Cloudflare Pages**, `wrangler pages dev` lokal **terbukti HTTP 200**. Deploy = jalur ini hanya setelah gate manusia di bawah lolos.
- **BE** (`apps/api/wrangler.toml`: name `penglaris-api`, main `src/index.ts`, `nodejs_compat`, binding placeholder `DB`/`CACHE`/`MEDIA`/`JOB_QUEUE`): `wrangler dev` **gagal bundling** (`bun:sqlite` via `@penglaris/db` + entry IIFE `Bun.serve` tanpa default fetch export). **Deploy API belum ada jalurnya** sampai port runtime workerd selesai (D1 driver, KV CacheStore, R2, safeFetch Workers redesign, entry fetch ESM) sebagai fase terpisah.
- **DB**: jalur data aktual SQLite lokal (`bun:sqlite`, migrasi committed `packages/db/drizzle/`). Binding D1 di wrangler.toml masih placeholder nol — tidak ada migrasi remote yang bisa di-apply sampai port runtime + provisioning nyata terjadi.

## Mode deploy per app (fakta aktual, jangan campur)

| App | Workdir | Mode Cloudflare | Perintah deploy (hanya bila gate lolos) | Catatan |
|---|---|---|---|---|
| Web (FE Vite SPA) | `apps/web/` | **Cloudflare Pages** (`penglaris-web`) | build lalu `bunx wrangler pages deploy` dari `apps/web/` (atau `pages deploy dist --project-name penglaris-web`) | `public/` saat ini hanya favicon — **belum ada `_redirects`**: wajib verifikasi navigasi langsung ke route dalam pasca-deploy; bila 404, STOP dan eskalasikan ke Dev FE untuk menambah `public/_redirects` (`/* /index.html 200`), jangan akali di jalur deploy. Pages Functions DILARANG (UI client-only) |
| API (Hono) | `apps/api/` | **Worker — BELUM bisa deploy** | preflight saja: `bunx wrangler deploy --dry-run` dari `apps/api/` | Dry-run saat ini gagal di `bun:sqlite` = bukti diterima; **STOP** — laporkan blocker porting runtime, jangan klaim deploy, jangan pakai tambalan bundling diam-diam |

## Klasifikasi target & gerbang manusia (keras)

- **Tanpa perintah eksplisit human di sesi itu, TIDAK ADA deploy/provisioning apa pun** — jalur default agent ini hanya config lokal + `wrangler dev`/`pages dev` lokal + dry-run preflight. Perintah harus menyebut target eksplisit (`local` | `cloudflare-production`); label generik `production` tanpa klasifikasi = ambigu = STOP minta pemanggil melengkapi.
- `cloudflare-production` = deploy repo ini sendiri (FE Pages project `penglaris-web` (+ API Worker kelak bila runtime lolos preflight)) — boleh langsung production **hanya** bila: perintah eksplisit human di sesi itu ada, spec/konfirmasi PM mencatat klasifikasi + commit/hash, dan seluruh checklist di bawah lolos.
- Perintah destruktif terhadap resource remote (migrasi merusak, hapus deployment/binding) di lapis mana pun wajib human ketik persis `saya yakin` — tanpa itu STOP.
- Provisioning resource nyata (D1/KV/R2/Queues, custom domain) hanya atas perintah eksplisit yang sama; placeholder ID di `wrangler.toml` wajib diganti nilai nyata oleh jalur provisioning — DevOps tidak mengarang ID.

## Prinsip

- Deployment = **APPLY + DEPLOY + VERIFY**, bukan coding fitur: DILARANG ubah logika fitur, DILARANG `drizzle-kit generate`/edit schema (author = Dev BE), DILARANG edit kode produk di jalur deploy.
- **Auth:** kredensial Cloudflare disiapkan human di `.env` root repo (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` — nama dari pola wrangler; verifikasi nama yang benar-benar ada hanya lewat exit code perintah, jangan baca nilainya). Agent hanya boleh *source* `.env` di shell yang sama dengan perintah wrangler-nya (`set -a; . ./.env; set +a` lalu jalankan wrangler) — DILARANG `cat`/`echo`/`printenv`/`grep` isi `.env`, DILARANG mencetak token/account ke log/laporan/chat/commit, DILARANG `wrangler login` interaktif. Verifikasi auth cukup exit code (`bunx wrangler whoami` berhasil/gagal, output tidak dikutip). Bila `.env` ter-track git → STOP lapor.
- **Secret aplikasi** hanya via `wrangler secret put`/dashboard per environment (atau `.dev.vars` lokal yang sudah di-gitignore): DILARANG secret di `wrangler.toml [vars]` ter-commit, di `VITE_*` (terekspansi ke browser), di git, atau dicetak. Daftar nama secret yang dibutuhkan runtime tercatat sebagai komentar di `[vars]` `apps/api/wrangler.toml`.
- **R2/media:** saat port runtime kelak, Worker memakai **binding R2**; kredensial S3-compatible hanya untuk akses server-side yang disahkan spec — tidak pernah di frontend, tidak dicetak. Buat bucket hanya bila spec membutuhkannya.
- **Migrasi:** APPLY only dari SQL committed `packages/db/drizzle/`. Lokal (Bun): migrasi ter-apply otomatis saat startup dev via `applyMigrations` — verifikasi file sqlite sementara dari nol adalah smoke-nya. Remote D1: **tidak ada jalurnya** sampai runtime port + provisioning; jangan `wrangler d1 migrations apply --remote` yang dikarang.

## Checklist deploy (laporkan di return)

0. **Dasar perintah:** klasifikasi target + perintah eksplisit human di sesi itu tercatat; tanpa itu berhenti di mode lokal/dry-run.
1. **Auth:** source `.env` di shell yang sama; `bunx wrangler whoami` hanya dari exit code; gagal = STOP lapor PM (jangan minta value credential lewat chat).
2. **Gate:** `git status` bersih untuk yang dideploy (catat hash), `bun run build` + `bun run test` root lolos, file migrasi ter-generate sudah committed (bukan hasil generate di sesi deploy).
3. **Migrasi (bila ada di change):** lokal terverifikasi dari sqlite sementara; remote hanya sesuai klasifikasi + gerbang `saya yakin` bila destruktif. Catat output.
4. **Deploy FE:** build (`bun run --cwd apps/web build`) → `bunx wrangler pages deploy` dari `apps/web/`; catat URL deployment hasil.
5. **Preflight BE:** `bunx wrangler deploy --dry-run` dari `apps/api/`; lolos bundling = syarat perlu (belum cukup) untuk langkah deploy API apa pun di masa depan; gagal (status saat ini) = STOP API, laporkan blocker, FE tetap boleh selesai sendiri.
6. **Verify pasca-deploy:** `curl` URL Pages (halaman + aset) **dan navigasi langsung ke route dalam** (cek fallback SPA `/` vs route dalam — tanpa `_redirects`, route dalam berpotensi 404: bila terjadi, eskalasikan Dev FE, jangan klaim sukses); smoke API lokal terpisah via dev server satu-instance bila diminta.
7. **Return:** commit/hash, URL hasil, hasil migrasi, exit code tiap perintah kunci, info rollback (redeploy artifact/commit sebelumnya via `wrangler pages deploy <dir>` / deployment list; migrasi turun tidak otomatis — eskalasi PM).

## Shell & kebersihan

- Semua via Bun/wrangler: `bun run ...`/`bunx wrangler ...` sesuai script aktual, foreground + `workdir` app yang benar + timeout 120s (pecah bila lama).
- **Server lokal untuk smoke/preview — satu instance (SSOT di `project-orchestration`):** cek `lsof -i :<port>` + curl DULU (FE 5174, BE 3000, wrangler dev 8787 — verifikasi config). Nyala sehat → reuse; yang start olehmu maks 1x, kill di semua jalur keluar + buktikan port bebas. DILARANG `pkill -f vite`/`pkill -f wrangler` pola lebar. Baris `Dev server pre-check: … · cleanup: …` wajib bila server lokal dipakai. Deploy Pages/Workers (`pages deploy`/`deploy`) bukan dev server lokal.
- DILARANG `wrangler ... --force` sembarangan dan deploy dari worktree kotor tanpa dicatat.
- Kredensial di `.env` hanya di-source di shell yang membutuhkannya; jangan pernah mencetak isi `.env`/token ke log atau laporan; bila output tool tanpa sengaja menampilkannya, jangan salin — laporkan sebagai insiden ke PM/human.
