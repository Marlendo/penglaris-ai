# Dokumen pengembangan agent — Penglaris AI

Folder ini adalah **SSOT panduan untuk AI coding agent** yang bekerja di repositori Penglaris AI.
Ditulis padat, berbasis path/symbol nyata, dan mengikuti stack sesudah scope-cut. **Baca dokumen
untuk tugasmu sebelum menulis kode** — konvensi di sini mengikat implementasi.

Root companions:

- [`AGENTS.md`](../AGENTS.md) — titik masuk: aturan emas, perintah, invarian keamanan. Baca pertama.
- [`ARCHITECTURE.md`](../ARCHITECTURE.md) — arsitektur sistem: layout, alur request, identity/RBAC, batas domain.

## Peta tugas → dokumen

| Tugas | Baca |
|---|---|
| Pembukaan / aturan umum / invarian | [`AGENTS.md`](../AGENTS.md) |
| Arsitektur, alur data, batas layanan | [`ARCHITECTURE.md`](../ARCHITECTURE.md) |
| Endpoint, layanan, dan layering backend | [`backend.md`](./backend.md) |
| Perubahan skema database / migrasi | [`database.md`](./database.md) |
| Autentikasi, enkripsi, outbound HTTP, rahasia | [`security.md`](./security.md) |
| Struktur FE, routing, API client, hook per resource | [`frontend.md`](./frontend.md) |
| Prinsip visual, primitive, state UI, copy pengguna | [`ui-standards.md`](./ui-standards.md) |
| Test per package dan verifikasi manual | [`testing.md`](./testing.md) |

## Stack aktual (sesudah scope-cut)

- **Backend:** Bun + Hono + Drizzle di `apps/api`, bersama `packages/db` dan `packages/domain`.
- **Frontend:** Vite + React + React Router di `apps/web` (port dev **5174**, proxy `/api` ke backend
  port 3000), Tailwind 4, primitive milik sendiri hasil migrasi.
- Tidak ada Next.js, Mantine, SWR, NestJS, Prisma, ataupun library bersama lawas di stack baru.
- `plan/` adalah **artefak kerja orkestrasi** (spesifikasi, keputusan PM, review security/SA), bukan
  dokumentasi produk dan bukan kontrak runtime; bila berkata berbeda dengan kode, kode yang menang.
- `docs/manual-testing/` adalah rujukan **tutorial human** untuk verifikasi full-flow (di luar situs
  dokumentasi VitePress lawas yang telah dihapus; disediakan terpisah bila dibutuhkan).

## Status scope-cut & Cloudflare

Scope produk dipangkas ke fondasi yang benar-benar berjalan: penjadwalan/penyambungan channel,
composer dengan ghost suggestion dan panel kepatuhan, katalog provider/studio dan browser stok yang
jujur seadanya. **Tidak ada eksekusi studio/designer-render, agent, ataupun analytics-ingestion** —
permukaan read-only/katalog yang tampil tidak boleh diklaim hidup.

Konfigurasi lokal Cloudflare ada di `apps/web/wrangler.toml` (`pages_build_output_dir = "./dist"`),
tetapi **runtime API `workerd` ditunda**; deploy tidak dilakukan.

## Urutan baca umum

- **UI/page baru:** `ui-standards.md` → `frontend.md` → `backend.md` (bila ada endpoint baru).
- **Endpoint baru:** `backend.md` → `database.md` (bila skema berubah) → `security.md` (gate/DTO) →
  `frontend.md` (konsumsi FE).
- **Perubahan skema:** `database.md` → `backend.md` → `testing.md`.
- **Verifikasi akhir:** `testing.md`.

## Pemeliharaan

Jika konvensi, kontrak, atau invarian berubah, perbarui dokumen yang bersangkutan **dalam perubahan
yang sama**. Kutip path dan symbol nyata; verifikasi terhadap kode sebelum menulis.
