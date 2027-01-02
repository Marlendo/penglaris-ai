---
name: bun-test-verification
description: Verifikasi otomatis Penglaris AI stack baru — suite bun test per package (apps/api, apps/web, packages/db) via script root/per-cwd aktual, build tsc/vite/bun, smoke curl lokal terikat dev server satu-instance, reuse-first qa/manifest.yaml bila ada, evidence terstruktur. Untuk varian PM dengan verifikasi otomatis; READ-ONLY source produk. Tidak ada suite e2e/browser terpisah di stack baru (sudah dihapus saat cutover).
---

# Bun Test Verification (Penglaris AI)

Scope: jalur verifikasi otomatis untuk varian PM QA-E2E. **Tidak ada suite Playwright di stack baru** — suite `e2e/` lama sudah dihapus saat cutover (hanya di git history). Bukti jalur ini = (1) suite `bun test` yang relevan hijau, (2) build hijau bila area disentuh, (3) smoke HTTP lokal via curl ke dev server satu-instance. DILARANG mengklaim E2E browser tanpa bukti browser nyata.

## Mode
- `targeted` (default, risk Medium): test area terdampak + smoke endpoint/halaman yang disentuh.
- `full` (risk High): `bun run test` root (api+web+db) + build root + smoke flow utama terkait.

## Perintah aktual (verifikasi dari package.json, jangan karang)
- Root: `bun run test` (= api + web + db), `bun run build` (= api + web).
- Per package: `bun run --cwd apps/api test|build`, `bun run --cwd apps/web test|build`, `bun run --cwd packages/db test|build`.
- Test count saat ini puluhan file per area (`phase4*.test.ts`, `*.test.tsx`) — laporkan hitungan nyata dari output run, jangan tulis angka karangan.

## Dev server untuk smoke (protokol satu instance)
- Cek dulu: BE `lsof -i :3000` + `curl /health`; FE `lsof -i :5174`. Nyala sehat milik task ini → reuse; server task lain → STOP koordinasi PM (jangan start kedua di port sama `strictPort`).
- Start maks 1x foreground dalam shell yang sama; smoke via curl (register/login bila perlu fixture lokal, org, endpoint yang diuji); catat status+ringkasan body (tanpa secret).
- Kill proses sendiri + verifikasi port bebas; baris pre-check/cleanup wajib di laporan. Fixture data hanya DB sqlite sementara lokal (`DB_PATH` file tmp), bersihkan sesudahnya.

## Pengetahuan verifikasi reuse-first
- Bila `qa/manifest.yaml` ada: baca DULU, petakan AC spec + changed files ke dictionary/flow relevan; muat hanya yang relevan. Stale: reconcile maks 1 elemen; gagal 1x → klasifikasikan `DICTIONARY_STALE` dan STOP di titik itu.
- Bila belum ada: jalankan smoke dasar yang tercatat di laporan, usulkan isi manifest pertama (jangan ciptakan klaim cakupan penuh).
- Klasifikasi temuan: `PRODUCT_BUG/TEST_FAILURE/DICTIONARY_STALE/ENV_FAILURE/AUTH_FAILURE/INFRASTRUCTURE_FAILURE/UNKNOWN`. Copy UI terlihat pengguna yang membocorkan ID/token/path internal = `PRODUCT_BUG` (cek via body respons + kode FE yang dirender, nyatakan batas buktinya).

## Laporan & evidence
- Evidence di `out/qa/qa_<NNNN>_<slug>/` (output test terpotong seperlunya, ringkasan curl, status code) — tanpa kredensial.
- Laporan wajib memuat baris `Dictionary dipakai:` (path atau "tidak ada — bootstrap dasar"), mode, perintah + exit code, dev-server pre-check/cleanup.
- READ-ONLY source produk: dilarang edit `apps/**`/`packages/**` untuk membuat test hijau. Test baru hanya bila prompt PM memintanya eksplisit dan workdir-nya dinyatakan.
