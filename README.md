# Penglaris AI

Penglaris AI adalah platform open-source untuk menjadwalkan konten ke kanal media sosial dan chat,
dengan pengelolaan organisasi, koneksi publisher, composer berbantuan saran, serta katalog provider
dan media. Fokus implementasi saat ini adalah fondasi yang benar-benar berjalan: API Hono + Drizzle
dan antarmuka Vite + React, dengan batas kemampuan yang dinyatakan jujur di produk.

## Stack

- **Runtime & paket:** Bun (`bun.lock` di root); `pnpm` tidak dipakai lagi.
- **Backend:** `apps/api` — Bun + Hono + Zod + Drizzle, bersama `packages/db` (skema & klien) dan
  `packages/domain`.
- **Frontend:** `apps/web` — Vite 6 + React 19 + React Router 7 + Tailwind 4; dev port **5174**
  dengan proxy `/api` (rewrite ke root backend, default `http://localhost:3000`, dapat diubah lewat
  `VITE_API_PROXY_TARGET`).
- **Lisensi:** AGPL-3.0.

## Setup & perintah

```bash
bun install                 # dependensi workspace dari root

bun run build               # build apps/api lalu apps/web
bun run test                # bun test apps/api, apps/web, packages/db

# Pengembangan lokal (dua terminal)
bun run --cwd apps/api dev  # API di port 3000
bun run --cwd apps/web dev  # UI di port 5174, proxy /api -> 3000
```

Konfigurasi lingkungan contoh ada di `.env.example`. Untuk menguji tanpa kredensial eksternal,
jalankan backend dengan `DB_PATH` SQLite sementara dan nilai `JWT_SECRET` / `ENCRYPTION_KEY`
dummy **test-only** di shell, lalu bersihkan berkas sementara setelahnya.

## Struktur

| Path | Isi |
|---|---|
| `apps/api` | Route, service, middleware, dan titik masuk backend |
| `apps/web` | Aplikasi Vite + React (`src/app`, `src/pages`, `src/components`, `src/api`, `src/hooks`) |
| `packages/db`, `packages/domain` | Skema/klien Drizzle dan tipe domain bersama |
| `.opencode/docs/` | SSOT panduan pengembangan agent (mulai dari [`.opencode/docs/README.md`](./.opencode/docs/README.md)) |
| `plan/` | Artefak kerja orkestrasi (spesifikasi, keputusan, review) |

## Status scope-cut & Cloudflare

Sesudah scope-cut pemilik, **tidak ada eksekusi studio/designer-render, agent, maupun
analytics-ingestion**; permukaan katalog dan read-only yang tampil adalah data seadanya. Panel
kepatuhan di composer saat ini selalu melaporkan "tidak tersedia" karena himpunan aktivasi AI
backend masih kosong.

Konfigurasi lokal Cloudflare Pages tersedia di `apps/web/wrangler.toml`
(`pages_build_output_dir = "./dist"`), namun **runtime API `workerd` ditunda** dan tidak ada
deploy yang dilakukan pada tahap ini.

## Panduan pengembangan

Baca [`.opencode/docs/README.md`](./.opencode/docs/README.md) sebagai indeks SSOT, lalu
[`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) untuk alur sistem. `plan/` berisi jejak
keputusan orkestrasi, bukan kontrak runtime.
