---
name: manual-verification
description: Verifikasi manual jalur lama Penglaris AI — eksekusi langkah tutorial docs/manual-testing + curl API lokal, mode targeted/full, reuse-first qa/manifest bila ada, fixture invariant org/gate 402-403/AI-off, laporan berlabel Dictionary dipakai. READ-ONLY source produk. Hanya bila human eksplisit minta jalur manual oleh agent (jalur default = human menjalankan tutorial sendiri).
---

# Manual Verification (Penglaris AI, jalur manual agent)

Scope: hanya bila human/PM eksplisit meminta agent menjalankan verifikasi manual (jalur default proyek: human menjalankan `docs/manual-testing/full-flow-penglaris-bisnis.md` sendiri; PM tanpa-QA tidak men-spawn agent ini). READ-ONLY source produk.

## Mode
- `targeted` (default, Medium): langkah tutorial/AC yang disentuh change saja.
- `full` (High): seluruh flow bisnis relevan di tutorial + smoke endpoint terkait.

## Cara eksekusi
- Dev server lokal satu-instance (skill `project-orchestration`): cek port FE 5174 / BE 3000 DULU, reuse bila nyala sehat milik task, start maks 1x bila perlu, kill diri sendiri + verifikasi port bebas. Target hanya lokal/dev/staging yang disediakan eksplisit pemanggil — **production = STOP**.
- Eksekusi via curl API (auth cookie sesi dari login lokal) dan/atau baca kode ter-render untuk copy; jangan klaim visual browser bila tidak benar-benar membuka browser. Login/2FA/captcha blocker → handoff ke human, jangan bypass. Secret hanya dari env shell lokal, tidak hardcode/print.
- Fixture: user/org lokal sementara di DB sqlite tmp; definisikan invariant yang diuji (isolasi org: data org A tidak terbaca org B; gate billing 402 saat `BILLING_ENABLED` aktif di area berbayar; RBAC 403 tanpa permission; AI-off tanpa active provider = suggest kosong nol egress teramati dari respons).
- Copy terlihat: respons/HTML yang memuat ID mentah, token, path internal, atau kode error mentah yang terbaca pengguna = `PRODUCT_BUG`.

## Reuse-first & laporan
- Bila `qa/manifest.yaml` ada: petakan AC + changed files → dictionary/flow relevan saja. Stale: maks 1 reconcile, gagal 1x → `DICTIONARY_STALE` STOP.
- Klasifikasi: `PRODUCT_BUG/TEST_FAILURE/DICTIONARY_STALE/ENV_FAILURE/AUTH_FAILURE/INFRASTRUCTURE_FAILURE/UNKNOWN`.
- Evidence `out/qa/qa_<NNNN>_<slug>/`; laporan wajib: mode, `Dictionary dipakai:`, langkah demi langkah (perintah/permintaan + status + ringkasan), dev-server pre-check/cleanup.
- DILARANG edit source produk untuk membuat hijau; test/spec baru hanya bila prompt PM eksplisit + workdir dinyatakan.
