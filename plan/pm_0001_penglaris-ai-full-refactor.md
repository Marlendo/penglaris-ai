# PM 0001 — Full Refactor Penglaris AI (FE Vite Client + BE Hono/Bun/Drizzle → Cloudflare)

Status: planning selesai, eksekusi otonom dimulai (keputusan penuh di PM atas izin human).
Mode eksekusi: **full otonom non-stop per phase** — PM mengambil semua keputusan teknis, tidak ada gate konfirmasi human di tengah phase. Satu-satunya rem: gate keamanan data (destruktif production tetap butuh `saya yakin`, tetapi refactor ini tidak menyentuh database production sama sekali sampai phase cutover dinyatakan siap).

## Goal

Mengubah platform dari Next.js + NestJS + pnpm + Prisma/Postgres/Redis menjadi:

- **FE:** React + Vite, **full client-side SPA**, sisanya ikut existing (Tailwind 4, komponen bespoke existing, SWR-style data fetching diganti pola React Query/fetch wrapper existing yang disederhanakan mengikuti library yang sudah ada di repo bila ada, i18n existing dipertahankan).
- **BE:** Hono + TypeScript + **Bun**, **Drizzle ORM + Drizzle Kit**, sisanya ikut existing (auth sesi/JWT, RBAC+billing gate semantics, scheduling/publishing, provider channels, media, notifikasi, audit — semua logic bisnis dibawa, bukan dirombak maknanya).
- **Target akhir Cloudflare:** cache/service Redis → **KV**, database Postgres → **D1** (SQLite), storage → R2 bila ada jalur file existing, jobs → Cloudflare Queues/Cron bila relevan di phase akhir. Karena itu arsitektur BE dari awal **portable ke Workers**: Hono (Web Standards), Drizzle dengan dialect SQLite-compatible, abstraksi cache di belakang interface (memory lokal sekarang, KV nanti), tanpa API Node murni di jalur inti.
- **Single runtime:** Bun untuk install + run + build + test. pnpm/Nest/Next/Prisma/Vitest dihapus setelah penggantinya live per phase.
- **Rebrand:** Postmill → **Penglaris AI** di semua permukaan produk (nama tampil, title, package names di ruang lingkup refactor, env prefix bila aman, copy UI). Path folder workspace lama (`apps/*`, `libraries/*`) dipertahankan selama transisi, diganti di phase struktur.
- **Pembersihan total:** config & code yang tidak terpakai dihapus per phase (bukan big-bang di awal), termasuk artifacts Next/Nest/Prisma/pnpm setelah domain terkait pindah.
- **License:** lihat section Risiko License di bawah — keputusan PM tercatat di sana.

## Keputusan kunci (PM, final untuk refactor ini)

1. **ORM: Drizzle**, dialect target **SQLite** (bukan Postgres lagi) supaya schema bisa jalan di `bun:sqlite` (dev) dan **D1** (Cloudflare) tanpa rewrite kedua. Konsekuensi: `schema.prisma` (2.217 baris) diterjemahkan ke Drizzle schema per domain, enum Prisma → text + check/TS union, relasi/postgres-specific dikonversi sadar.
2. **Cache: interface `CacheStore`** (get/set/del/ttl). Implementasi awal: in-memory + (bila perlu) file/SQLite lokal. Implementasi Cloudflare: KV binding. Tidak ada kode fitur yang menyentuh Redis langsung setelah phase cache.
3. **Jobs:** antrian/scheduler existing (Inngest) tidak dibawa sebagai dependency. Fase awal: scheduler in-process Bun (`setInterval`/`Bun.sleep` loop terkontrol + tabel job di Drizzle) untuk fungsi terjadwal sederhana; phase Cloudflare: pindah ke Queues + Cron Triggers. Idempotency tetap event-unique.
4. **FE routing:** React Router (pola file/route object mengikuti existing bila memungkinkan) — keputusan final mengikuti spike Phase 0 (React Router vs TanStack Router dipilih berdasarkan kemudahan migrasi pohon route existing `src/app/**`).
5. **SEO/share:** halaman publik & share di-prerender statis (Vite SSG sederhana / plugin prerender) agar OG preview tetap hidup; bila prerender untuk route tertentu mustahil, diterima sebagai kerugian tercatat per route, bukan diam-diam.
6. **Auth cookie:** SPA client + Hono API beda origin/port saat dev → cookie `SameSite=None; Secure` hanya untuk domain lintas yang disahkan config, dev memakai proxy Vite (`/api` → Hono) supaya cookie tetap first-party. CSRF token header tetap wajib di mutasi (semantics existing dipertahankan).
7. **Monorepo:** Bun workspaces (`package.json` workspaces) menggantikan `pnpm-workspace.yaml`. Struktur folder baru di phase struktur: `apps/web` (FE), `apps/api` (BE Hono), `packages/*` (shared db/domain/ui) — folder lama dihapus setelah isinya pindah, bukan sekarang.

## Risiko License (keputusan PM)

Kode asal repo ini berlisensi **AGPL-3.0** (`LICENSE`, `CCLA.md`, `ICLA.md`). Menghapus file license **tidak menghapus kewajiban hukum** bila kode turunan AGPL didistribusikan/dijalankan sebagai layanan jaringan — penghapusan semata berisiko pelanggaran lisensi dan klaim atribusi.

**Keputusan PM (dijalankan otonom, dicatat eksplisit; diperbarui atas pernyataan pemilik):**
- **SUPERSEDED oleh pernyataan tertulis pemilik repo (sesi ini): produk hasil full refactor adalah milik penuh project ini karena kode dan arsitekturnya sudah berbeda total dari aslinya.** Syarat pada keputusan awal (“hanya bila pemilik menyatakan tertulis kepemilikan penuh”) dengan demikian TERPENUHI menurut catatan PM. Konsekuensi yang dikunci: **file lisensi asal (`LICENSE`, `CCLA.md`, `ICLA.md`) dan `CLAUDE.md` dihapus pada Phase 8**, bersama penghapusan kode/config existing lama (checklist terverifikasi di bawah). PM tidak memberikan nasihat hukum; keputusan kepemilikan adalah pernyataan pemilik dan dicatat sebagai dasar eksekusi — penghapusan dijalankan oleh dev agent sebagai tugas terdelegasi dengan verifikasi, bukan `rm` sepihak PM di tengah phase berjalan.
- Referensi brand "Postmill" di teks produk diganti ke Penglaris AI (Phase 8); setelah penghapusan total, tidak ada notice/atribusi asal yang dipertahankan.
- **Checklist penghapusan total (inventaris terverifikasi PM dari filesystem, belum dieksekusi — eksekusi di Phase 6/7/8 setelah gate paritas hijau per fase, sesuai aturan no-big-bang):**
  - Lisensi/dokumen asal: `LICENSE`, `CCLA.md`, `ICLA.md`, `CLAUDE.md`.
  - Kode existing: `apps/frontend` (Next.js), `apps/backend` (NestJS), `apps/extension`, `apps/commands`, `apps/sdk`, `libraries/nestjs-libraries`, `libraries/providers`, `libraries/helpers`, `libraries/react-shared-libraries` (setelah komponen termigrasi di `packages/ui`/`apps/web` terbukti mandiri), `tools/`, `e2e/` (suite Playwright lama).
  - Config Docker existing: `Dockerfile`, `docker-compose.yaml`, `.dockerignore`, seluruh `docker/` (Containerfile.render, Dockerfile.dev*, docker-compose.dev*, entrypoint/nginx scripts). Docker untuk stack baru adalah keputusan fase terpisah (ditunda; Phase 9 Cloudflare) — penghapusan ini menyangkut artefak Docker lama, bukan larangan Docker baru kelak.
  - Config root lama: `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `openapi.yml` (lama), `eslint.config.mjs`/`tsconfig*.json` root lama bila digantikan konfigurasi Bun baru, `i18n.json` lama bila tidak dipakai stack baru.
  - Gate sebelum hapus per folder: `grep` membuktikan nol referensi dari `apps/web`, `apps/api`, `packages/**` ke folder tersebut; build+test stack baru hijau; tidak ada proses berjalan yang memakainya.

## Pecahan Phase (berurutan, tiap phase selesai = gate hijau + commit)

### Phase 0 — Spike & fondasi (tanpa menyentuh produk)
- Bukti: Hono jalan di Bun (`Bun.serve`), Drizzle + `bun:sqlite` CRUD, Vite React SPA build+serve, fetch cookie session dummy lintas FE→BE via proxy Vite.
- Gate: `bun run` FE & BE dari prototype lolos; hasil spike ditulis sebagai catatan di file ini.
- Output: keputusan router FE + pola cache interface terkunci.

### Phase 1 — Struktur workspace Bun baru (scaffold paralel, produk lama tetap utuh)
- Buat `apps/web` (Vite React TS), `apps/api` (Hono TS + Drizzle), `packages/db`, `packages/domain` (interface cache, error envelope), `packages/ui` (salinan komponen existing yang sudah netral-framework).
- Root `package.json` workspaces Bun; script root diganti bertahap (`dev`, `build`, `test` → Bun). pnpm & lockfile lama masih ada sampai phase terakhir (tidak dipakai lagi untuk code baru).
- Gate: `bun install` bersih, kedua app dev jalan bersamaan.

### Phase 2 — Fondasi BE: envelope, auth, RBAC/billing, CSRF, cache, audit
- Port dari existing semantics: JWT HS256+exp, sesi+refresh rotation (tabel Drizzle), gate billing 402 / RBAC 403 sebagai middleware Hono, CSRF header token, DTO validation Zod (pengganti class-validator), `CacheStore` interface.
- Gate: test kontrak untuk 401/402/403/CSRF-gagal hijau; tidak ada import Nest/class-validator/Redis di `apps/api`.

### Phase 3 — Schema Drizzle penuh (terjemahan `schema.prisma`)
- Terjemahkan seluruh model Drizzle per domain (2217 baris → schema files per domain di `packages/db`), migrasi Drizzle Kit pertama dibuat, seed minimal untuk dev lokal (user+org+channel contoh).
- Gate: `drizzle-kit generate` bersih, migrasi apply di SQLite lokal, query smoke per repository inti.

### Phase 4 — Port domain inti (berurutan, satu domain = satu sub-phase + commit)
Urutan: (a) identity/org/RBAC, (b) scheduling+kalender (post CRUD + jadwal), (c) channels & credentials (enkripsi AES-GCM `v2:` kompatibel format existing, ProviderKernel semantics dibawa sebagai registry TS murni), (d) media library, (e) notifikasi (chokepoint dipertahankan), (f) campaigns bila disentuh existing, (g) jobs terjadwal in-process.
Tiap sub-phase: route Hono + service + repository Drizzle + test kontrak; dilarang menyalin decorator Nest ke kode baru.

### Phase 5 — Port FE penuh (per area existing)
Urutan: shell+auth → kalender/scheduling → channels/integrations → media → tim/billing → settings → halaman publik/share (prerender). Komponen existing dipindah apa adanya sebisa mungkin; `next/image`→`img`, `next/navigation`→router, SWR hooks → pola data-fetch existing yang disederhanakan. Copy UI tetap bahasa pengguna (tanpa ID/token internal).
Gate per area: build Vite hijau, screenshot desktop+mobile, 4 state (loading/empty/error/sukses) ada.

### Phase 6 — Cutover data dev & pembersihan backend lama
- Migrasi data dev dari Postgres existing → SQLite/Drizzle (script sekali jalan di `tools/` lokal, bukan menyentuh production).
- Hapus: `apps/backend`, `libraries/nestjs-libraries`, `libraries/providers` (setelah semua domain pindah), file Prisma, `openapi.yml` lama diganti generate dari Hono OpenAPI bila dipakai.
- Gate: tidak ada referensi import ke folder lama dari code baru (`grep` bersih).

### Phase 7 — Pembersihan FE lama, tooling & config Docker existing
- Hapus `apps/frontend` Next (`next.config`, `instrumentation`, `proxy.ts`, `.next`), `apps/extension`, `apps/commands`, `apps/sdk`, `libraries/helpers`, `libraries/react-shared-libraries` (setelah migrasi komponen terbukti mandiri), `tools/`, `e2e/`, Vitest config lama → `bun test`, ESLint disesuaikan (flat config root dipertahankan bila kompatibel), config root pnpm lama (`pnpm-lock.yaml`, `pnpm-workspace.yaml`).
- Hapus config Docker existing: `Dockerfile`, `docker-compose.yaml`, `.dockerignore`, seluruh `docker/`.
- Gate: `grep -r "from 'next"` dan `@nestjs` di seluruh repo (di luar `plan/` & arsip catatan) = 0; tidak ada referensi ke path yang dihapus dari stack baru.

### Phase 8 — Rebrand Penglaris AI + penghapusan lisensi asal
- Ganti brand tampil (title, logo text, copy, nama package workspace baru), nama env prefix bila ada (`NEXT_PUBLIC_*` → `VITE_*` sudah di phase FE; sisanya diselaraskan).
- Hapus file lisensi/dokumen asal: `LICENSE`, `CCLA.md`, `ICLA.md`, `CLAUDE.md` — berdasarkan pernyataan kepemilikan penuh pemilik repo (section Risiko License di atas).
- Gate: file-file tersebut tidak ada di tree; `grep -ri "Postmill"` di luar `plan/` historis = 0.

### Phase 9 — Target Cloudflare (setelah lokal/Bun stabil)
- `wrangler` config: BE Hono → Worker, FE → Pages/static assets, DB → D1 (migrasi Drizzle apply ke D1), cache → KV (`CacheStore` binding KV), jobs → Queues/Cron bila fungsi terjadwal membutuhkannya, storage file → R2.
- **Docker ditunda** sesuai instruksi human (phase ini tidak membuat Dockerfile). CI deploy menyusul setelah wrangler config tervalidasi lokal (`wrangler dev`).
- Gate: `wrangler dev` lokal jalan FE+BE, test kontrak binding hijau. Deploy nyata hanya atas perintah eksplisit human (tidak bagian dari otonomi ini).

### Phase 10 — Pembersihan akhir & SSOT stack baru
- Hapus sisa: `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `node_modules` lama, config Next/Nest/Prisma/Inngest/Redis yang yatim, `CLAUDE.md`/`CCLA.md`/`ICLA.md` **hanya sesuai keputusan license di atas**.
- Update `AGENTS.md`/`ARCHITECTURE.md`/`agents/*` agar SSOT cocok dengan stack baru (wajib di change yang sama), `version.txt` tidak diubah oleh refactor ini kecuali diminta.
- Gate akhir: `bun install && bun run build && bun test` bersih dari root; tidak ada referensi stack lama di luar `plan/`.

## Aturan eksekusi otonom (binding semua phase)

- PM (sesi ini) mengambil semua keputusan teknis; human tidak dimintai konfirmasi di tengah jalan. Keputusan dicatat di file ini (amendemen per phase) supaya jejaknya jelas.
- Tiap phase/sub-phase selesai → verifikasi (build/test/grep gate) → **commit per phase** (`feat(agents)`/`refactor(web)`/`refactor(api)` dsb, format di skill `project-orchestration`) → lanjut phase berikutnya. Push di akhir tiap sesi kerja; tidak ada deploy production dalam otonomi ini.
- Dilarang big-bang: folder lama hanya dihapus setelah penggantinya live dan gate phase itu hijau. Dilarang menyentuh database production (Postgres existing hanya dibaca read-only untuk migrasi dev di Phase 6 bila kredensial dev tersedia; tak ada kredensial dev → seed baru, jangan karang koneksi).
- Secret (kredensial channel/provider existing terenkripsi) formatnya dipertahankan kompatibel (`v2:`) supaya data lama terbaca; key enkripsi tidak pernah dicetak/di-commit.
- Shell: Bun only untuk code baru (`bun run`/`bunx`), foreground bounded 120s per command, dev server satu-instance (cek `lsof` dulu, reuse bila sehat, kill milik sendiri + verifikasi port bebas).
- Bahasa laporan ke human (bila kembali): Indonesia, ringkas per phase.

## Risk Assessment

- `web`: Analisis: wajib | FE rewrite routing/SSR hilang, 1.098 file tsx.
- `api`: Analisis: wajib | BE rewrite Nest→Hono, auth/gate semantics dipertahankan.
- `db`: Analisis: wajib | Prisma/Postgres → Drizzle/SQLite→D1, terjemahan schema penuh.
- `infra`: Analisis: targeted | Bun workspaces + Cloudflare target; Docker ditunda sesuai instruksi.
- Environment: local | semua phase berjalan lokal; production tidak disentuh dalam otonomi ini.

## Manual Test Notes

- Verdict: (belum dieksekusi human) — tutorial per phase akan ditulis di `docs/manual-testing/pm_0001_<phase>.md` bila human ingin memverifikasi manual; eksekusi otonom tidak menunggu verdict ini.

## Catatan eksekusi (diisi PM per phase)

- Phase 0 (selesai, spike terverifikasi di folder tmp di luar repo):
  - BE: `Bun.serve` + Hono + Drizzle (`drizzle-orm/bun-sqlite`) insert/select SQLite in-memory — **lolos** (response JSON benar, port dibunuh-terverifikasi bebas).
  - FE: Vite React-TS `create-vite` + `bun install` + `bun run build` + preview — **lolos** (build ±0,5s, HTML ter-serve, port bebas setelah kill).
  - Keputusan terkunci PM: FE routing = **React Router** (route objects, mirroring pohon `src/app` existing); ORM dialect SQLite dari awal; cache di belakang interface `CacheStore`.
  - Human menyatakan `saya yakin` (gerbang destruktif) — tercatat; destruksi tetap hanya pada config/code repo ini per phase, tidak menyentuh production.
  - Lanjut: Phase 1 (scaffold workspace Bun `apps/web` + `apps/api` + `packages/*`) dieksekusi otonom di langkah berikutnya.
- Phase 1 (selesai): BE `apps/api`+`packages/db`+`packages/domain` commit a63f568f; FE `apps/web` commit 6425a648 — keduanya gate build/test hijau terverifikasi ulang oleh PM.
  - Keputusan PM: root workspace Bun **ditunda** ke Phase 6/7 — root `package.json` lama masih melayani stack lama yang belum dipindah; app baru sementara mandiri via `file:` deps. Menyatukan workspace sekarang akan memaksa install seluruh dependency lama dan mengotori gate phase awal.
  - Batas bukti visual FE: browser tidak tersedia di lingkungan eksekusi (dinyatakan eksplisit sub-agent) — gate visual menyusul saat browser tersedia, dicatat sebagai utang verifikasi, bukan PASS palsu.
- Phase 3 berjalan (BE): terjemahan schema Drizzle penuh per klaster inventory.
- Persiapan Phase 5 berjalan (FE): migrasi komponen bersama framework-neutral + route-map 127 halaman.
- Phase 3 (selesai): schema Drizzle 99 tabel (98 model + 1 join implisit), 303 index, 10 CHECK enum; migrasi `0000_boring_rafael_vega` ter-apply penuh 402 statement di SQLite; commit ed93c114, terverifikasi hitung ulang SQL + `bun test` 5 pass oleh PM.
- Phase 4a berjalan (BE): auth inti (PBKDF2 WebCrypto, JWT HS256 `jose`, refresh rotation), middleware auth/CSRF/RBAC-403/billing-402, org minimal anti-IDOR, seed katalog permission 18×5 dari existing.
- Persiapan Phase 5 FE (selesai): komponen bersama termigrasi (semua form primitives + helper netral; yang bergantung modal/SWR/i18n server ditunda terjadwal), route-map 127 entri (app-utama 109, auth 7, share 3, provider 2, sisanya 6 area kecil); commit 040f2185 terverifikasi PM (test 6 pass, build hijau, 0 import next).
- Phase 5 area auth berjalan (FE): API client + halaman login/register dari halaman lama, kontrak mengikuti BE 4a; asumsi header CSRF `x-csrf-token` menunggu rekonsiliasi BE.
- Phase 5 area auth (selesai): 7 route auth + AuthProvider + API client envelope/CSRF; commit 7be3bc1b terverifikasi PM (test 13 pass, build hijau). Halaman forgot/activate tidak memanggil endpoint yang belum ada di kontrak 4a (menampilkan pesan belum tersedia) — disambungkan saat BE memfinalkan.
- Phase 5 fondasi app-utama berjalan (FE): authenticated shell + halaman organizations + dashboard home dengan placeholder jujur untuk data Phase 4b.
- Phase 5 fondasi app-utama (selesai): ProtectedLayout+guard, OrgProvider, halaman organizations & dashboard; commit 68e95bd1 terverifikasi PM (test 21 pass, build hijau).
- Smoke E2E nyata PM (menutup celah "BE belum live" dari laporan FE): register 201 → GET /auth/me 200 → POST /organizations 201 (cookie + `x-csrf-token`) → GET /organizations 200 berisi org yang dibuat; secret <32 karakter ditolak fail-closed sesuai config (bukan bug). Port terverifikasi bebas sesudahnya.
- Phase 5 area posts/calendar berjalan (FE): kontrak mengikuti BE 4b; asumsi field post FE wajib direkonsiliasi PM dengan laporan BE 4b.
- Phase 5 area posts (UI selesai, kontrak direkonsiliasi): daftar+kalender+detail+form terporting, commit 20644904 terverifikasi PM (test 32 pass). **Mismatch ditemukan PM:** FE mengirim `{content,state,title,publishAt}` tanpa `integrationId`, BE 4b menuntut `{content, publishDate, integrationId, type}` (`apps/api/src/routes/posts.ts:18-22`). Rekonsiliasi didelegasikan ke FE (picker channel dari GET /integrations, type diturunkan dari pilihan draft/jadwal/sekarang) — selesai sebelum klaim E2E posts.
- Phase 4b (selesai): posts CRUD scoped org (IDOR resource tunggal 404, konteks org asing 403), state machine DRAFT⇄QUEUE + ERROR→QUEUE (semantics existing `posts.service.ts`), jadwal masa lalu ditolak, kalender jendela 92 hari, sets CRUD + tags scoped org; soft-delete `deletedAt`; commit 2be3d922 terverifikasi PM (test 19 pass). Worker publishing ditunda ke jobs 4g; create post mensyaratkan `integrationId` milik org (Phase 4c) + subscription aktif (402).
- Phase 4c berjalan (BE): integrations CRUD + kredensial AES-GCM `v2:` (GET tidak pernah kembalikan secret) + resolusi per-org menang/env channels-only + katalog lifecycle minimal. OAuth handshake per provider di luar scope 4c.
- Phase 4c (selesai): integrations+config CRUD (RBAC `channels`, config `channels:manage`), AES-GCM `v2:` kompatibel existing, resolusi per-org > env channels-only tidak dipersist, katalog read-only; commit 3e99910d terverifikasi PM (test 25 pass).
- Rekonsiliasi posts FE (selesai): body dikunci ke schema BE `{content,publishDate,integrationId,type,title?}`, PATCH tanpa integrationId/type, query list `{state,startDate,endDate,limit,page,display}` & calendar `{from,to}`; commit 36859e20 terverifikasi PM (test 41 pass).
- E2E nyata PM #2 (lulus penuh): register→org→POST /integrations→POST /posts `type:schedule` 201 state QUEUE→GET /posts/calendar berisi post; tanpa subscription create integration/post benar menjawab 402; smoke memakai `BILLING_ENABLED=false` (opt-out self-host terdokumentasi di config). Cleanup port terverifikasi.
- Phase 5 area channels berjalan (FE). Phase 4d berjalan (BE, media library).
- Phase 4d (selesai): media library — multipart upload (whitelist MIME tanpa SVG, default maks 25 MB), blob key server `<orgId>/<fileId>.<ext>` (JSON tanpa `path`, checksum SHA-256), serve aman (`nosniff`, `private no-store`, attachment kecuali image/video), folder CRUD + guard force, soft-delete, RBAC `media` 403 + billing 402 hanya upload; commit 83c5f2c7 terverifikasi PM (test 30 pass, `apps/api/data` bersih). StorageProviderConfig/S3/R2/photo studio ditunda ke phase Cloudflare/provider lanjutan.
- Phase 4e berjalan (BE): `notify()` chokepoint + preferences 10 kategori (email dispatch eksternal ditunda eksplisit) dan endpoint forgot/reset (+ aktivasi bila schema existing mendukung) menutup utang kontrak FE.
- Phase 5 area channels (selesai): daftar integration + form tambah channel (select katalog, internalId client, token password-only) + config per-org metadata-only; commit 7140681e terverifikasi PM (test 53 pass). Kontraknya terbukti cocok BE 4c (field persis route). E2E klik UI belum diklaim sesi FE (browser absen) — rantai API-nya sudah dibuktikan smoke PM sebelumnya.
- Phase 5 area media berjalan (FE): grid/upload/folder mengikuti kontrak 4d.
- Phase 5 area media (selesai): grid+pratinjau, uploader drag-drop tervalidasi limits, folder CRUD+force dialog, aksi file; commit fe5870d7 terverifikasi PM (test 66 pass).
- E2E nyata PM #3 (lulus): register→org→upload multipart→metadata (checksum, tanpa path)→download isi identik→list; storage smoke di /tmp dibersihkan, `apps/api/data` bersih, port bebas.
- Phase 5 halaman publik berjalan (FE): landing/site nyata + share pages (endpoint share yang dibutuhkan akan didaftarkan ke PM, tidak dikarang).
- Phase 4e (selesai): `notify()` chokepoint (gate preferensi 10 kategori lockstep existing, `agent` default inApp off, override broadcast) + list/read/preferences scoped; auth recovery anti-enumerasi dengan tabel baru aditif `auth_tokens` (hash SHA-256, TTL 20 mnt, sekali pakai, reset mencabut sesi) — aktivasi didukung karena kolom `users.activated` existing; commit 791192d4 terverifikasi PM (api 36 pass, db 7 pass). Email/push dispatch eksternal ditunda eksplisit (token hanya kembali ke pemanggil server-side) — utang kontrak FE forgot/activate kini punya endpoint, tinggal wiring FE.
- Phase 4f berjalan (BE): campaigns CRUD + items + notes (+UTM util bila murah dari existing).
- Phase 5 halaman publik (selesai): landing nyata menggantikan contoh Phase 1, 3 share pages dengan state jujur, bootstrap auth keluar dari shell publik; commit ee212032 terverifikasi PM (test 70 pass). Batas tercatat: OG dinamis per-share belum ada (client-only).
- **Antrean BE (share publik)** dari FE: `GET /public/analytics-report/:token`, `GET /public/campaign-report/:token`, `GET /public/design-share/:token` (+`/preview`) — token-scoped tanpa auth, whitelist field; dikerjakan setelah 4f/4g sesuai prioritas PM.
- Phase 5 wiring auth-recovery + notifikasi berjalan (FE): endpoint 4e sudah final; token reset dari browser belum bisa sampai ke pengguna sampai transport email ada (copy UI wajib jujur).
- Phase 4h (selesai): settings — members (tambah langsung email terdaftar, plafon role, last-owner guard 409, label role manusiawi), roles/permissions read (katalog 90), profile self, subscription status cermin billingGuard; RBAC mengikuti controller lama per aksi; commit 58174cc1 terverifikasi PM (test 56 pass). Invite email/JWT undangan, CRUD role kustom, dan checkout ditunda eksplisit.
- Phase 4i berjalan (BE): post comments scoped org + analytics read dari snapshot tersimpan (tanpa ingestion karangan).
- Phase 4f (selesai): campaigns CRUD+items+notes/reactions (RBAC mengikuti controller lama: resource `posts`, billing 402 di semua route karena katalog 90 tidak punya resource campaigns), notes plain-text + mentions via chokepoint, util UTM murni; commit eaf7807e terverifikasi PM (test 41 pass). Share report/analytics agregat ditunda (butuh data provider).
- Phase 4g berjalan (BE): job runner in-process + publisher interface — publisher default WAJIB gagal jujur (belum ada client provider) dan tidak pernah menandai PUBLISHED tanpa bukti; sukses hanya via publisher terinjeksi di test.
- Phase 4g (selesai): runner tick Bun, claim atomik `QUEUE→PUBLISHING` dengan guard org (port `claimForPublish` existing), ledger `inngest_function_runs` per post, notifikasi post_published/post_failed via chokepoint, retry ERROR→QUEUE diperbaiki untuk due lama, graceful shutdown; publisher default selalu `PublisherUnavailableError` → ERROR jujur (smoke membuktikan). Commit c0d415ab terverifikasi PM (test 46 pass).
- Phase 5 wiring auth-recovery+notifikasi (selesai): forgot/reset/activate terhubung endpoint 4e (pesan belum tersedia lama dihapus, copy generik jujur soal email), halaman notifikasi + preferensi 10 kategori; commit 9f353893 terverifikasi PM (test 82 pass).
- Berjalan paralel: BE endpoint share publik (analytics/campaign/design token-scoped whitelist); FE area campaigns UI mengikuti kontrak 4f.
- Endpoint share publik (selesai): 4 route tanpa auth token-scoped (404 generik untuk palsu/nonaktif/kedaluwarsa), whitelist JSON mentah cocok hook FE lama, preview design serve blob aman 4d atau 404 jujur, rate-limit 30/60s per token-hash+IP, log tanpa token; commit e1a72efa terverifikasi PM (test 50 pass). Mint/rotate token + komentar/approve publik + render doc ke PNG ditunda eksplisit.
- Phase 4h berjalan (BE): members/roles/profile/subscription-status mengikuti semantics controller lama.
- Phase 5 area campaigns (selesai): daftar/detail/items/notes terporting; commit 984de8fe terverifikasi PM (test 90 pass). **Perbaikan proxy kritis oleh FE:** Vite `rewrite` membuang prefiks `/api` (`vite.config.ts:19`) karena BE memasang route di root — tanpa ini semua panggilan browser FE akan 404. Smoke integrasi FE↔BE lewat proxy oleh FE lulus (register→org→campaign→notes).
- Phase 4a (selesai): PBKDF2 WebCrypto 210k, JWT HS256 `jose` sliding, refresh rotation+reuse-revoke, cookie `auth`/`refresh_token`/`csrf_token` + header `x-csrf-token` — **persis asumsi FE, tidak perlu rekonsiliasi**; RBAC 403 & billing 402 ortogonal (superadmin hanya bypass RBAC); katalog 90 permission dari `rbac-seeder.ts:4-11`; commit 54c7a248 terverifikasi PM (api 13 pass, db 7 pass).
- Phase 4b berjalan (BE): posts CRUD scoped org + state machine + calendar read-model + sets dasar.
- Utang kontrak tercatat: endpoint `/auth/forgot*` & aktivasi (halaman FE sudah ada, belum ada endpoint) — dimasukkan ke scope BE berikutnya (bersama notifikasi 4e).
- Phase 5 area settings (selesai): tab profil/anggota-peran/langganan terporting, commit 48a56505 terverifikasi PM (test 97 pass). **Perbaikan pola org-context:** OrgProvider kini menyuntikkan `X-Org-Id` ke semua request (sebelumnya hanya nama untuk tampilan) — kontrak FE↔BE 4h cocok tanpa rekonsiliasi (members `{email, roleId?}`, patch `role`/`status`, profil termasuk `lastName`/`avatarUrl`).
- Phase 5 area komentar + analytics berjalan (FE): mengikuti kontrak target 4i, normalizer toleran; BE 4i masih berjalan paralel.
- Phase 4i (selesai): komentar internal post (create `{comment}`/list filter unread/soft-delete author, tanpa edit — legacy memang tidak punya) + analytics read dari snapshot tersimpan (`/analytics/summary`, `/analytics/posts/:id`, alert-rules read; kosong jujur `empty:true`, `dataSource:'snapshots'`, alias `/public/v1/analytics/...` untuk hook lama); commit c4293f6f terverifikasi PM (test 59 pass). Kontrak aktual diteruskan PM ke sesi FE yang sedang berjalan.
- Phase 4j berjalan (BE): shortlink per-org (config terenkripsi, CRUD link, redirect publik + pencatatan klik tanpa PII) — registrasi provider eksternal ditunda eksplisit.
- Phase 5 area komentar+analytics (selesai): body `{comment}` maks 5000, `isMine`/`readByMe` + filter unread, analytics canonical `/analytics/summary|posts/:id|alert-rules` dengan empty state jujur; commit 5a26322f terverifikasi PM (test 107 pass, smoke integrasi FE↔BE lewat proxy oleh FE lulus).
- Phase 5 wiring share berjalan (FE): menghubungkan 3 halaman share ke endpoint publik 4i/e1a72efa yang sudah ada (JSON mentah whitelist, preview blob aman, 404 generik).
- Phase 4j (selesai): shortlink — config per-org terenkripsi v2: tanpa env fallback (metadata-only GET), record link lokal CSPRNG dengan `providerRegistered:false` jujur, redirect publik `/s/:code` 302 + rate-limit + klik harian tanpa IP/UA mentah; commit 970549f3 terverifikasi PM (test 63 pass). Registrasi provider eksternal + OAuth ditunda eksplisit.
- Phase 4k berjalan (BE): AI config per-org + katalog AI read-only + status AI per-org — invariant no-env-fallback dibuktikan test; tanpa generasi AI sungguhan di fase ini.
- Phase 5 wiring share (selesai): 3 halaman share terhubung endpoint publik sungguhan (fetch tanpa auth, preview via object URL tanpa token di DOM, whitelist saja yang dirender, 404/429 jujur); commit 1e5651aa terverifikasi PM (test 112 pass, smoke seed data nyata lewat proxy oleh FE). OG dinamis per-share tetap belum ada (client-only).
- Phase 5 area sets & tags berjalan (FE): kontrak BE 4b aktual `/sets` + `/posts/tags` sudah siap dipakai.
- Phase 4k (selesai): AI config — katalog 31 provider dari metadata aktual (7 direct/19 hub/5 action; **drift vs AGENTS.md “17 direct + 14 hubs” dicatat untuk dibetulkan di Phase 10 update SSOT**), CRUD config per-org terenkripsi v2: metadata-only, `isAiEnabled`/`GET /ai/status` tanpa cabang env sama sekali (test membuktikan env AI dummy tetap off), spend log read; commit 7a037c63 terverifikasi PM (test 67 pass). Generasi/test-connection/model-list ditunda.
- Phase 4l berjalan (BE): API keys (hash-only, tampil sekali) + announcements read.
- Phase 5 area sets & tags (selesai): `/settings/content/sets` dengan sets CRUD (PUT berisi id, dialog nama) + tags preset warna aman; commit d5636b21 terverifikasi PM (test 119 pass, smoke integrasi FE↔BE oleh FE lulus).
- Phase 5 settings AI berjalan (FE): halaman `/settings/ai` mengikuti kontrak 4k (katalog 31, config metadata-only, status, spend read).
- Phase 4l (selesai): API keys (format legacy `pm_live_`, hash SHA-256 + prefix, plaintext sekali tampil, revoke soft, rotate; scoped user+org; `verifyApiKey` internal tanpa middleware publik; tanpa kolom scopes — tidak dikarang) + announcements (list auth, create/delete superadmin 403, whitelist) + audit log read scoped org; commit 2100312a terverifikasi PM (test 72 pass).
- Phase 4m berjalan (BE): design CRUD scoped org + versions sejauh schema mendukung (tanpa render engine).
- Phase 5 settings AI (selesai): `/settings/ai` + `llm-providers` — status org jujur, katalog 31, config metadata-only (apiKey password-only, body hanya field terisi), spend read; commit d5117b7a terverifikasi PM (test 129 pass, smoke integrasi FE↔BE oleh FE lulus). Brands/prompt/model-defaults belum dipasang (endpoint BE belum ada).
- Phase 5 settings shortlink + API keys berjalan (FE): kontrak 4j/4l siap; plaintext API key hanya sekali tampil di UI.
- Phase 4m (selesai): design CRUD di `/media/designs` (mengikuti controller lama) — doc JSON object cap 1 MiB, version snapshot cap 20 mengikuti legacy, soft-delete, preview via `/files/:id/content` existing (tanpa ekspos previewFileId), RBAC `media:*` + billing 402 di semua route; commit ab02f445 terverifikasi PM (test 75 pass). Render engine/PNG, batches & template folders CRUD, AI designer ditunda eksplisit.
- Phase 4n berjalan (BE): autopost CRUD scoped org; eksekusi oleh runner hanya bila semantics lama terbaca utuh — selain itu ditunda tercatat, tanpa engine karangan.
- Phase 5 settings shortlink + API keys (selesai): `/settings/shortlinks` (config + link lokal, badge “Tautan internal”, klik on-demand) + section Kunci API di settings (plaintext sekali tampil via dialog yang membersihkan state); commit e3edd648 terverifikasi PM (test 143 pass). **Temuan FE tercatat:** `shortUrl` BE memakai origin request (`c.req.url`) sehingga di dev lewat proxy menunjuk `localhost:3000` — antrean perbaikan BE: base URL dari env `PUBLIC_BASE_URL` dengan fallback origin.
- Phase 5 announcements + dashboard berjalan (FE): banner sesi (tanpa read-tracking BE) + dashboard nyata dari analytics/posts existing.
- Phase 4n (selesai): autopost CRUD `/autopost` scoped org (URL RSS HTTPS publik tervalidasi, referensi integrasi milik org, soft-delete, billing 402 selektif mengikuti controller lama, PUT scoped 404 bukan upsert legacy); **eksekusi ditunda** dengan alasan persis dari kode (rekurensi Inngest per jam + RSS `safeFetch`/`rss-parser` + AI content/image — runner 4g tidak punya primitive itu; test membuktikan tidak ada post dibuat); commit 2ece2e76 terverifikasi PM (test 78 pass).
- Berjalan (BE): perbaikan base URL shortlink (`PUBLIC_BASE_URL`) + Phase 4o webhooks CRUD (tanpa delivery).
- Perbaikan base URL (selesai): env opsional `PUBLIC_BASE_URL` untuk pembuatan `shortUrl` (trim trailing slash, hanya http/https tanpa kredensial, invalid → fallback origin request); commit e43f751b terverifikasi PM (test masuk 83 pass gabungan).
- Phase 4o (selesai): webhooks CRUD `/webhooks` scoped org (6 event dari katalog lama, relasi integrations attach/detach, soft-delete, billing 402 hanya create mengikuti controller lama; tanpa kolom secret — signing legacy deployment-wide; validator URL HTTPS publik kini dipakai bersama autopost); commit 35a2a366 terverifikasi PM. Delivery/test-ping/`POST /send` ditunda ke fondasi safeFetch.
- Phase 4p berjalan (BE): port library `safeFetch` SSRF-safe saja (belum dipasang ke dispatch) — pilihan implementasi Bun (a)/(b) wajib dibuktikan, residu TOCTOU dinyatakan eksplisit, review keamanan menyusul sebelum dipakai.
- Phase 5 announcements + dashboard (selesai): banner pengumuman terbaru (dismiss sesi saja, gagal fetch = diam, color dipetakan ke preset aman) + dashboard nyata (sapaan org, KPI 30 hari dengan empty jujur, postingan terbaru, jalan pintas; hitungan unread TIDAK ditampilkan karena `total` BE = total semua notifikasi); commit 2eba6a0c terverifikasi PM (test 151 pass).
- Phase 5 area designer berjalan (FE): list/detail/versions mengikuti kontrak 4m — tanpa editor visual dan tanpa JSON doc mentah di UI.
- Phase 4p (selesai): library `safeFetch` Bun (opsi (a) validasi URL + DNS-all + fetch manual-redirect; **dinyatakan eksplisit TIDAK setara DNS-pinning legacy** — residu TOCTOU/DNS-rebinding tercatat di kode), cap respons streaming 10 MiB (penambahan di luar legacy), `SafeFetchError` generik tanpa host/IP, normalisasi IPv6-mapped hex fail-closed (perbaikan celah legacy `::ffff:7f00:1`), BlockList `SSRF_ALLOWED_PRIVATE_CIDRS` di validator bersama; commit d477ba3d terverifikasi PM (test 92 pass). Belum dipasang ke dispatch mana pun.
- Security review berjalan (read-only, plan/security_0001_safefetch.md): gerbang wajib sebelum 4q memakai safeFetch untuk webhook delivery — verdict + syarat terukur dari reviewer akan saya kunci sebagai keputusan PM.
- **Verdict security (KEPUTUSAN PM): TIDAK BOLEH dipakai webhook delivery 4q dalam bentuk opsi (a) saat ini** (`plan/security_0001_safefetch.md`, 0 P0, 5 P1 terbukti probe: TOCTOU+`ipFamily` semu, redirect POST+body/signature lintas origin, abort-mid-body=sukses terpotong, parsing CIDR fail-open, regresi `host.docker.internal`/`localhost.`). Syarat naik status: **S1** (jalur kompensasi TOCTOU terverifikasi — PoC undici Agent pinning / IP-pin `tls.connect` / bukti jaringan deploy) **dan S2–S6** lulus. **4q (webhook delivery) DIBLOKIR sampai S1 terpenuhi** — keputusan ini mengunci, bukan “jalan dulu perbaiki nanti”.
- Phase 4p2 berjalan (BE): hardening S2–S6 + P2 terpilih (redirect policy, parser CIDR fail-fast, abort-mid-body→TIMEOUT, deadline fase DNS, semua jalur keluar SafeFetchError, tabel klasifikasi IPv6, cap fallback) + **spike PoC S1 di folder tmp** (di luar repo; hanya naik ke kode produk bila PoC lulus bukti lokal).
- Phase 5 area designer (selesai): `/media/designer` + `/media/designer/view?designId=` mengikuti pola legacy (bukan `/:id`), menu “Desainer” mandiri mengikuti menu lama; commit 42b7bb52 terverifikasi PM (test 162 pass, smoke FE↔BE oleh FE lulus). Editor visual/restore versi/batches ditunda UI.
- Phase 5 halaman autopost berjalan (FE): `/settings/autopost` mengikuti kontrak 4n dengan banner jujur “otomatisasi belum berjalan”.
- Phase 5 halaman autopost (selesai): `/settings/autopost` — CRUD + toggle flag dengan banner eksekusi-belum-berjalan yang selalu tampil (termasuk saat fetch gagal), label opsi boolean netral di bawah legenda “Opsi tersimpan”, `lastUrl` tidak diekspos; commit e9bede29 terverifikasi PM (test 170 pass, smoke FE↔BE oleh FE lulus).
- Phase 5 halaman billing berjalan (FE): panel status langganan dari endpoint 4h, tanpa checkout; `/billing/lifetime` tidak dipasang tanpa dasar data.
- Phase 5 halaman billing (selesai): `/billing` panel status (active/trial/none, copy gate sesuai `gateAllowsAccess`/`billingEnabled`, tier/period nilai BE apa adanya, daftar fitur gate hanya yang terbukti `billingGuard`: integrations/posts/campaigns), tanpa checkout; `/billing/lifetime` tidak dipasang (halaman penawaran legacy); commit 503c234c terverifikasi PM (test 179 pass).
- Phase 5 halaman webhooks berjalan (FE): `/settings/webhooks` mengikuti kontrak 4o dengan banner jujur “pengiriman belum aktif”.
- Phase 4p2 (selesai): hardening safeFetch S2–S6 + P2 terpilih (redirect policy aman default, parser CIDR fail-closed + fail-fast startup, abort-mid-body→TIMEOUT, deadline fase DNS, semua jalur keluar SafeFetchError generik, klasifikasi IPv6 numerik + tolak host.docker.internal/localhost.) — commit 6b0f5b2a terverifikasi PM (test 105 pass). **Spike S1 LULUS jalur (a)** di tmp (undici 6.29.2 pinning: flip publik→privat ditolak saat connect, server lokal 0 hit; catatan kritis: import polos undici di Bun jatuh ke shim internal yang mengabaikan lookup — wajib dibuktikan di repo).
- Phase 4p3 berjalan (BE): integrasi transport undici pinning ke safeFetch sungguhan (library-only, bukti resolusi paket dev+build + test integrasi lokal flip) — 4q tetap terblokir sampai re-review security.
- Phase 5 halaman webhooks (selesai): `/settings/webhooks` — CRUD mengikuti kontrak 4o persis (edit via PUT body penuh), 6 label event Indonesia (kode teknis tidak tampil), banner permanen “Pengiriman webhook belum aktif”, tanpa tombol kirim uji; commit 8829c646 terverifikasi PM (test 187 pass, smoke FE↔BE oleh FE lulus).
- Phase 5 halaman storage audit berjalan (FE): `/settings/storage/audit` dari endpoint audit-log 4l; halaman storage/providers/usage belum dipasang (BE belum ada).
- Phase 5 halaman storage audit (selesai): `/settings/storage/audit` — label aksi/entitas Indonesia terpetakan (kode mentah tidak tampil), aktor generik “Pengguna tim/Sistem” (userId tidak dirender — penyimpangan sadar dari legacy yang menampilkan userId mentah), pagination limit 25/offset; commit 688bb0fd terverifikasi PM (test 196 pass).
- Sisa route-map: 94 dari 127 entri belum terporting (media 47, settings 21, brands 6, agents 2, provider 2, sisanya satisfiable per fase BE mendatang).
- Phase 5 halaman komentar berjalan (FE): `/comments` mendahului BE dengan **kontrak target PM** `GET /comments?page&limit&unread` (komentar internal lintas postingan, tanpa mark-read per komentar) — BE wajib mewujudkan kontrak ini pada fase berikutnya setelah 4p3.
- Phase 4p3 (selesai): transport undici DNS-pinning terintegrasi ke `safeFetch` (undici 6.29.2 eksplisit murni JS; impor relatif `../../node_modules/undici/index.js` — bare import terbukti jatuh ke shim Bun yang mengabaikan lookup, dibuktikan di dev+build; Agent dilepas hanya setelah body selesai; `allowLoopbackHttp` dev legacy dipulihkan terbatas); commit 99fd5081 terverifikasi PM (test 110 pass, test integrasi lokal flip ditolak hit=0). Library-only — belum dipasang ke dispatch.
- Re-review security berjalan (sesi reviewer sama): menilai S1–S8 pasca 4p2/4p3 dari kode aktual; verdict-nya menentukan dibukanya blokir 4q.
- Phase 5 halaman komentar (selesai, mendahului BE): `/comments` inbox komentar internal mengikuti kontrak target PM persis (filter unread, badge tegas, tanpa mark-read/social); perbedaan vs legacy dicatat FE (legacy `/comments` hanya redirect ke `/replies`, komponen lamanya inbox social — tidak ditiru); commit ae862e61 terverifikasi PM (test 203 pass, smoke halaman ter-serve dengan error jujur karena endpoint BE belum ada). **BE wajib mewujudkan `GET /comments` sesuai kontrak target ini pada fase berikutnya.**
- Phase 5 halaman broadcast berjalan (FE): `/settings/broadcast` manajemen pengumuman superadmin mengikuti kontrak 4l.
- **Re-review security (KEPUTUSAN PM): BOLEH untuk 4q dengan syarat S7** (`plan/security_0001_safefetch-rereview.md`; S1–S6+S8 lulus di kode aktual, 0 P1 tersisa; residu hanya P2-R1..R8 dengan syarat acceptance di 4q). Blokir 4q DIBUKA dengan kontrak S7 terdaftar sebagai syarat pemasangan: hanya `safeFetch` tanpa `fetchImpl` di jalur produksi, `timeoutMs` eksplisit `webhookTimeoutMs()`, `allowLoopbackHttp` tidak pernah true untuk URL tenant, `maxBytes` eksplisit ≤10 MiB, body string, 3xx tak-diikuti = gagal terkirim, env CIDR unset pada multi-tenant, keputusan port eksplisit. HTTPS positif di PoC tmp + probe TLS negatif reviewer; test HTTPS positif di repo masuk acceptance 4q.
- Phase 4q berjalan (BE): webhook delivery di atas safeFetch terpin (dispatch dari job-runner post_published/post_failed + comment.new/reply, signing deployment-wide mengikuti legacy, test-ping) + perbaikan P2-R1 NAT64.
- Phase 5 halaman broadcast (selesai): `/settings/broadcast` CRUD pengumuman mengikuti kontrak 4l (legacy broadcast ternyata pengiriman notifikasi massal — semantics-nya TIDAK ditiru); form tetap tampil untuk non-superadmin dengan 403 BE sebagai penegak (flag superadmin tidak ada andal di `/auth/me` FE); commit ff8abb8b terverifikasi PM (test 211 pass). Temuan FE “GET announcements tanpa org aktif = 403” diterima PM sebagai perilaku konsisten (binding konteks org di semua route baru; banner gagal fetch tetap diam) — tanpa perubahan BE.
- Phase 5 halaman developers berjalan (FE): hub informatif `/settings/developers` atas permukaan existing (kunci API, webhook, tautan pendek) dengan hitungan nyata per kartu.
- Phase 5 hub developers (selesai): tiga kartu hitungan dari hook existing (state terisolasi per kartu), tautan Kunci API via jangkar hash ke section existing (+dukungan scroll di SettingsPage), tanpa gate tier karangan; commit 8e1f98a2 terverifikasi PM (test 216 pass).
- Phase 5 alias legacy berjalan (FE): verifikasi isi legacy per kandidat dulu; hanya alias redirect/ekuivalen aman (`/files/*`, `/posts/post`, `/user/me/*` bila terbukti), SKIP wajib untuk `/profile/:id`, `/integrations/social/:provider`, `/replies`.
- Phase 5 alias legacy (selesai): terpasang `/files/*`→`/media`, `/posts/post`→`/posts`, `/user/me` (+profile)→`/settings`, `/user/me/notifications`→`/notifications/preferences` (semua `<Navigate replace>`); SKIP terbukti benar: tab security (ubah password/sesi tidak ada padanannya), profil publik, callback OAuth, inbox replies social; commit 986a5344 terverifikasi PM (test 221 pass).
- **Status FE:** permukaan yang BE-nya siap sudah habis dipetakan. Antrean FE berikutnya menunggu fase BE: verifikasi `/comments` saat endpoint inbox mendarat, lalu brands/prompts, storage config, comms/VPN/content-packs, template store, media studios/stock, designer editor, agent — mengikuti urutan fase BE di bawah.
- Instruksi pemilik (sesi ini): pastikan lisensi, kode existing, dan seluruh config existing termasuk Docker dihapus karena produk hasil full refactor adalah milik penuh project. PM mencatat syarat keputusan lisensi awal TERPENUHI oleh pernyataan tertulis pemilik itu; checklist inventaris terverifikasi filesystem (LICENSE/CCLA/ICLA/CLAUDE, apps frontend+backend+extension+commands+sdk, libraries lama, tools, e2e, Dockerfile+docker-compose+.dockerignore+docker/, config root pnpm lama) dikunci di section Risiko License dan dieksekusi sebagai tugas terdelegasi pada Phase 6/7/8 dengan gerbang grep-nol-referensi + build/test hijau per folder — bukan penghapusan sepihak di tengah phase BE/FE yang sedang berjalan.
- Instruksi pemilik (sesi ini): **selesaikan full refactor terlebih dahulu, BARU cut off (cutover) + pembersihan.** Urutan final yang mengikat: (1) selesaikan sisa porting per inventory — tiap domain dinyatakan selesai hanya bila route BE + halaman FE-nya terporting DAN terverifikasi, atau berstatus ditunda eksplisit dengan alasan dari kode (pola autopost/webhook-delivery); domain tersisa yang harus diputuskan/dikerjakan sebelum cutover dinyatakan siap: comms/VPN/content-pack config, brands/prompts/model-defaults, design batches & template folders, storage provider config, template store, social-comments inbox/read, analytics ingestion, OAuth handshake + publisher adapter (framework + adapter sebagai fase mesin tersendiri, bukan klaim 45 channel sekaligus), AI generation surfaces, designer editor/render, agent chat (keputusan mastra_* per inventory), media studios/stock browsers. (2) Phase 6 cutover. (3) Phase 7+8 pembersihan total termasuk config Docker existing dan file lisensi asal. (4) Phase 9 Cloudflare lokal saja (tanpa deploy). (5) Phase 10 SSOT. Tidak ada deploy, tidak ada sentuhan database production dalam urutan ini.
