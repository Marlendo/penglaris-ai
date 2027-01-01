---
name: browser-verification
description: Verifikasi browser reuse-first jalur lama (legacy) — mode targeted/full, manifest+dictionary+flows dipakai ulang, e2e UI browse + curl API, fixture invariant org/gate/AI-off, laporan berlabel Dictionary dipakai. READ-ONLY source produk. Hanya bila human eksplisit minta jalur browse lama.
---

# Browser Verification (reuse-first, legacy)

Dipakai agent QA browse bersama `postmill-platform-domain`. Path `plan/`/`qa/`/`out/` relatif root repo ini. Verifikasi **tidak mengedit source produk** — write hanya `plan/qa_*`, `out/qa/*`, `qa/manifest.yaml`, `qa/dictionary/**`, `qa/flows/**` (di-bootstrap pada QA pertama bila belum ada).

## Input dari PM (prompt wajib menyebut)

`mode (targeted|full), domain, NNNN, scope AC, affected pages/flows, changed files, Dictionary: <path>, Flow: <path>` — tanpa itu minta PM melengkapi (bug proses PM, bukan alasan tebak). Jalur ini legacy: hanya jalan bila human secara eksplisit memintanya di sesi itu; prompt dari PM QA-E2E = tolak, arahkan ke `sub-agent-qa-e2e-postmill`.

## Alur reuse-first (urutan keras)

1. Baca `qa/manifest.yaml` DULU (SSOT). Belum ada (bootstrap): discover sekali area diuji → tulis dictionary/flow yaml + entry manifest → eksekusi → persist, laporkan `missing→created`.
2. Petakan AC + changed files → pages/flows terdampak saja. Load HANYA dictionary+flow relevan, validasi murah dulu (grep elemen/route), baru eksekusi spesifik. DILARANG full-suite sebagai default.
3. Mode: `targeted` (Medium) = hanya AC berubah, 1–2 evidence, target <5 menit. `full` (High) = flow lengkap, curl health/API + 3+ screenshot.
4. Dictionary STALE → reconcile maks 1 elemen + naikkan `metadata.version`/`last_verified`; gagal 1x → STOP lapor `DICTIONARY_STALE`. DILARANG retry-loop.
5. Auth: reuse sesi/kredensial test yang disediakan PM (jangan commit kredensial).
6. **Environment**: target pengujian hanya lokal/dev/staging yang disediakan pemanggil. DILARANG verifikasi terhadap production apa pun; target ambigu/production = STOP eskalasi PM.

## Eksekusi

- Browser: **hanya browse** lewat tooling browse yang tersedia di sesi OpenCode ini (sesi browser sendiri) — script Playwright-syntax melalui `browse execute` (goto/evaluate, snapshot/ref, screenshot). DILARANG treat jsdom/unit-render sebagai bukti E2E visual, DILARANG fallback ke Playwright dari jalur ini (`playwright-e2e` ter-deny untukmu). Login/2FA/captcha memblokir → handoff ke user, jangan bypass; secret hanya via mekanisme secret browse + allowlist, tidak hardcode. Reset/delete sesi browse sendiri sesudah selesai. Target: dev server lokal persis script aktual (FE `4200`, BE `PORT||3000` — verifikasi) atau URL preview/staging dari PM.
- API: `curl` ke backend lokal/dev/staging PM — health, endpoint domain fitur, permukaan invariant (tanpa token, token org/role lain, route cookie-auth tanpa token CSRF, gate billing/RBAC) — catat status + body ringkas.
- **Copy UI tiap layar disentuh:** teks terlihat (screenshot/snapshot + grep string tampil) tidak boleh mengandung ID mentah (org/post/channel), token/secret/provider key, path/endpoint internal, kode error, atau penjelasan engine internal — kosakata domain kerja (channel, kalender, jadwal, provider, tim) diperbolehkan. Temuan teks internal terlihat = `PRODUCT_BUG` dengan kalimat aslinya + lokasi.
- **Fixture invariant wajib bila AC menyentuh keamanan/org:** org A tidak bisa membaca/mengubah data org B (ID lain di body/params ditolak/difilter); endpoint billing-gated balas 402 untuk plan tak berhak dan RBAC-gated balas 403 untuk role tak berhak (keduanya ditegakkan backend, bukan hanya UI); route cookie-auth mutating tanpa CSRF ditolak; AI off bila org tanpa active AI provider (tidak ada jalan env fallback); menu/tombol per peran sesuai matrix. Hasil tiap skenario dicatat status respons + bukti layar.
- **Shell/navigasi bila disentuh:** verifikasi terhadap shell aktual `apps/frontend` + `agents/ui-standards.md` (route aktif benar, nav per peran/org benar, konten tidak tertutup/overflow horizontal di desktop+mobile) — jangan karang standar shell asing.
- **Dev server lokal — cek dulu, reuse, kill terverifikasi (SSOT di `project-orchestration`):** port dari config aktual (FE `4200`, BE `PORT||3000` — verifikasi ulang). `lsof -i :<port>` (macOS) / `ss -tlnp` (Linux) + curl. Nyala → pakai apa adanya, **DILARANG start kedua**, jangan kill (laporkan PID+port). Hanya port bebas boleh start sendiri maks 1x (foreground bounded satu invocation → curl/browse → kill → verifikasi port bebas via `lsof`/`ss`). Gagal tengah jalan = retry ke instance sama; restart maks 1x setelah port bebas lalu STOP klasifikasi `INFRASTRUCTURE_FAILURE`/`ENV_FAILURE`. DILARANG `background:true` persisten, DILARANG `pkill -f next` pola lebar.

## Laporan & klasifikasi

- Tulis `plan/qa_<NNNN>_<slug>.md` + evidence `out/qa/qa_<NNNN>_<slug>/` (`NN_*.png`, `_result.json` opsional). Baris WAJIB: `Dictionary dipakai: <path> (<healthy/stale/missing>)` + `Reconcile: <ya/tidak + detail>` — tanpa itu laporan TIDAK SAH. Bila dev server disentuh: baris `Dev server: pre-check port <p> bebas|reuse PID <n> · cleanup: kill terverifikasi port bebas|reuse tidak di-kill (masih nyala PID <n>)` — server milikmu masih nyala = verdict tidak boleh PASS.
- Klasifikasi: `PRODUCT_BUG / TEST_FAILURE / DICTIONARY_STALE / ENV_FAILURE / AUTH_FAILURE / INFRASTRUCTURE_FAILURE / UNKNOWN` dengan file:line atau URL bukti. Khusus: isolasi-org/gate/secret yang lolos = `PRODUCT_BUG` kritis (sebutkan jalur persisnya: UI/API).
- Anti-loop: bingung → STOP tanya PM; error tak teratasi → STOP lapor; 3x gagal sama → STOP. Laporan return adalah keluaran terpenting.
