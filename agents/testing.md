# Testing & verifikasi — Penglaris AI

Semua suite memakai **Bun test**; tidak ada Vitest/Jest/Playwright di stack baru.

## Perintah

```bash
bun test                          # dari root: apps/api, apps/web, packages/db
bun test                          # di apps/api, apps/web, atau packages/db (per package)
bun run test                      # root script: ketiga package berurutan
cd apps/web && bun run build      # tsc --noEmit && vite build
cd apps/api && bun run build      # tsc --noEmit && bun build ...
```

Baseline terakhir: `apps/web` **438 pass, 0 fail** (73 file), `apps/api` **344 pass, 0 fail**
(57 file). Jangan menurunkan asersi demi hijau.

## Pola test FE (`apps/web/src/**/*.test.ts(x)`)

- Test berdampingan dengan modul yang diuji; nama `*.test.ts` / `*.test.tsx`.
- **Transport-fake, bukan jaringan nyata:** ganti `globalThis.fetch` dengan stub yang mengembalikan
  `Response` envelope `{ success, data }` atau `{ success: false, code, message }` + status, lalu
  pulihkan di `afterEach`. Sertakan `document.cookie` dummy untuk `csrf_token` dan
  `setActiveOrgHeader(...)` bila menguji header `x-csrf-token` / `X-Org-Id`.
- Asersi mencakup URL, method, body persis, header, pemetaan error ke copy kerja, dan render
  markup (`renderToStaticMarkup`) tanpa ID/token/path internal/HTML mentah. Untuk logika waktu
  (debounce ghost suggestion) pakai fake timers; untuk abort/sequence guard pakai promise tertunda
  + `AbortSignal`.
- Komponen route/RHF dibungkus `MemoryRouter` atau `FormProvider` dengan `useForm` sesuai
  kebutuhan; tidak ada `SWRConfig`, tidak ada `vi.mock`.

## Pola test BE & server-tangkap lokal

- `apps/api` menguji route/service dengan injeksi dependency (`db`, `egress`, `service`, clock)
  dan SQLite sementara; sertakan uji DTO strict (field asing → 400), gate auth+org+CSRF,
  serta envelope error generik tanpa refleksi upstream.
- Publisher/AI diuji dengan **server-tangkap lokal** atau transport-fake: buktikan permintaan
  keluar yang tepat (path, method, header, body) dan enkripsi kredensial tanpa kontak provider
  eksternal. Jangan memakai kredensial asli atau egress AI nyata di test.

## Smoke bounded dev-server

Bila perlu membuktikan halaman termuat atau jalur FE↔BE:

1. **Pre-check satu instance:** cek `lsof -i :3000` / `:5174` (atau `ss -tlnp`) + `curl` DULU.
   Port sehat → **REUSE**, dilarang start ulang; port dipakai aplikasi lain → STOP.
2. Satu invocation `start → curl → kill → verifikasi`: jangan `background: true` persisten,
   jangan `pkill -f next` atau pola lebar; matikan PID tepat yang di-start.
3. Pakai SQLite sementara dan JWT/ENCRYPTION dummy **test-only di shell**; hapus DB & cookie
   tmp setelahnya, lalu buktikan port bebas.

## Verifikasi akhir produk

**Tidak ada suite Playwright/E2E otomatis** — direktori `e2e/` lama telah dihapus saat cutover.
Verifikasi end-to-end produk dilakukan **manual oleh human** mengikuti tutorial
`docs/manual-testing/` (disimpan terpisah dari situs dokumentasi VitePress lawas yang dihapus;
bila belum tersedia di checkout, minta pemilik menyediakan tutorial tersebut sebelum serah terima).
Unit test + build + smoke bounded membuktikan kontrak dan integrasi lokal, **bukan** penerimaan
visual/full-flow manusia.

## Gate penutup tugas

- `bun test` pada package terkait (dan root bila lintas package) hijau.
- `bun run build` pada `apps/web` hijau.
- `grep` copy/brand: sisa nama brand lama (case-insensitive), `from 'next'`, `--color-custom`,
  `dangerouslySetInnerHTML` = 0 pada `apps/web/src` + `apps/web/index.html`.
- Laporkan exit code tiap perintah dan nyatakan secara eksplisit bila bukti visual/manual tidak
  tersedia; dilarang mengklaim PASS visual tanpa bukti.
