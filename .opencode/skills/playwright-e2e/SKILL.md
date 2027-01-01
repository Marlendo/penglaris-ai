---
name: playwright-e2e
description: E2E Chromium beneran dengan suite Playwright existing di e2e/ Postmill (config per-area aktual seperti playwright.config.ts/composer/designer, seed-test-data.js) — reuse-first wajib lewat qa/manifest.yaml + dictionary/flows terpetakan ke spec, preflight runner, evidence trace/screenshot. Hanya untuk varian PM QA-E2E postmill; jalur lain tutorial manual/browse legacy.
---

# Playwright E2E (suite e2e/ existing, reuse-first dictionary)

Status: **aktual** — suite Playwright **sudah ada di `e2e/`** repo ini (banyak `playwright.*.config.ts` per area: composer, designer, designer-live/ci, media, mobile-audit, brand-studio, ai-designer-live, provider-live/video, audit, local + `e2e/tests/**` + `seed-test-data.js` + agregator `aggregate-*.ts`). Tidak ada scaffold dari nol. Verifikasi selalu dari file aktual (`e2e/package.json`, config yang prompt PM sebut, `e2e/tests/**`) — jangan hafalan nama config/script.

Scope: Playwright **hanya** untuk varian PM QA-E2E postmill. Varian PM default mengikuti body-nya (tanpa QA agent = human tes via tutorial manual PM); QA browse lama (`browser-verification`) tetap hidup sebagai legacy. Di jalur ini DILARANG Playwright MCP, DILARANG fallback ke browse/jsdom/happy-dom/unit-render sebagai bukti E2E, DILARANG install diam-diam oleh QA agent.

## Logic dictionary WAJIB (sama dengan browser-verification)

1. **Baca `qa/manifest.yaml` DULU (SSOT)** + `qa/dictionary/**` + `qa/flows/**` (bootstrap pada QA pertama bila belum ada). Prompt PM wajib menyebut `mode, domain, NNNN, scope AC, affected pages/flows, changed files, Dictionary: <path>, Flow: <path>, Playwright config: <path>, spec relevan: <path>` — tanpa itu minta PM melengkapi.
2. **Petakan sebelum menulis/menjalankan spec:** AC + changed files → entry manifest → dictionary+flow relevan → spec existing yang memetakan flow itu (judul `test`/`describe`, nama file per flow di `e2e/tests/**`). Load HANYA yang relevan. Spec baru hanya bila belum ada padanannya — path dicatat balik ke manifest/dictionary terkait. DILARANG full-suite default; `targeted` = spec AC berubah dengan config per-area-nya, `full` = flow lengkap domain (tetap config per-area, bukan semua config sekaligus kecuali dictionary memintanya).
3. Route, locator semantik (role/label/teks terlihat), fixture/seed, assertion **berasal dari** dictionary/flow + copy layar final. Data uji memakai mekanisme seed suite aktual (`e2e/seed-test-data.js` / fixtures sejawat yang ada) — jangan karang seeder baru. Bila implementasi aktual berbeda dari dictionary, dictionary direkonsiliasi — bukan spec diam-diam mengikuti kode.
4. **STALE:** reconcile tepat 1 elemen + naikkan `metadata.version`/`last_verified`; gagal 1x → STOP `DICTIONARY_STALE` ke PM. Belum ada dictionary/flow → discover sekali → tulis dictionary/flow + manifest + spec → eksekusi → persist (`missing→created`).
5. Laporan wajib: `Dictionary dipakai: <path> (<healthy|stale|missing>) + Reconcile: <detail>` **dan** `Playwright: <path spec> · passed/failed/skipped <n> · config <path> · baseURL <url> · trace/screenshot <evidence>`. Tanpa baris dictionary laporan tidak sah meski test hijau.

## Preflight (sebelum test pertama)

Verifikasi di `e2e/`: config yang prompt sebut ada, dependensi suite terpasang untuk workdir itu (cek `e2e/package.json` + lockfile/workspace aktual — pnpm), browser Chromium terpasang, spec relevan terdaftar via list (`--list -c <config>` dengan cara aktual dari `e2e/package.json`/lockfile, exit 0). Salah satu hilang → **STOP `INFRASTRUCTURE_FAILURE`** lapor PM untuk setup oleh Dev FE/Dev BE sesuai area. QA DILARANG install sendiri/mengarang-mengubah config (`playwright.*.config.ts` + seeder milik dev area — butuh perubahan = eskalasi PM). Kredensial uji hanya dari key env yang disebut PM, dibaca dari `process.env`, tidak hardcode/dicetak/dicommit. Login terhalang 2FA/captcha → STOP eskalasi PM/human, jangan bypass. Target hanya lokal/dev/staging yang disediakan PM.

## Menulis & menjalankan spec

- Locator semantik dulu (`getByRole`, `getByLabel`, `getByText` teks kerja terlihat), auto-wait bawaan (`expect(locator).toBeVisible()`) — DILARANG `waitForTimeout`/sleep buatan sebagai strategi tunggu (kecuali bagian skenario tercatat alasannya).
- Cakupan per spek mengikuti dictionary/flow: navigasi App Router tetap jalan, copy UI tanpa ID/token/path/kode internal (temuan = `PRODUCT_BUG`), fixture invariant (isolasi antar-org, gate billing 402/RBAC 403 di backend, menu per peran/org, AI-off tanpa active provider bila relevan), dan bila shell disentuh tampilannya terhadap `agents/ui-standards.md`.
- Default **targeted per file spec dengan config per-area-nya** (foreground bounded maks 120000ms/cmd, pecah per file bila runtime mendekati batas). Perintah persis mengikuti `e2e/package.json` aktual + config yang prompt sebut — verifikasi, jangan hafalan wrapper (`run.sh`/`run-comprehensive-tests.sh` hanya bila prompt/dictionary memintanya). Rerun flaky maks **1x** ke instance sama, catat hasilnya. JANGAN jalankan live-configs (`*-live`/`provider-live`) terhadap layanan nyata kecuali prompt PM secara eksplisit menugaskannya dengan target + kredensialnya — default hanya lokal/dev/staging.
- Bukti: screenshot kegagalan + trace dirujuk ke `out/qa/qa_<NNNN>_<slug>/`; ringkasan passed/failed/skipped + durasi + baseURL + config masuk `plan/qa_*`. HTML report raksasa tidak dicommit ke evidence kecuali PM minta.
- Spec baru hanya di `e2e/tests/**` mengikuti konvensi penamaan/lokasi area existing. Read-only `apps/**` + `libraries/**` produk.

## Dev server lokal (tunduk SSOT `project-orchestration`)

Cek port dulu (`lsof -i :<port>` macOS / `ss -tlnp` Linux + curl; port dari config aktual — FE umumnya `4200`, BE `PORT||3000`, verifikasi): nyala sehat → **reuse**; bebas → server boleh start satu instance untuk run itu (via mekanisme `webServer` config bila config aktual memakainya, atau start manual satu invocation). Reuse tidak di-kill; yang start berakhir bersama run + diverifikasi port bebas. Bukti akhir: `Dev server: pre-check port <p> bebas|reuse PID <n> · cleanup: kill terverifikasi port bebas|reuse tidak di-kill (masih nyala PID <n>)`. DILARANG `pkill -f next|playwright` pola lebar.

## Klasifikasi & anti-loop

`PRODUCT_BUG / TEST_FAILURE / DICTIONARY_STALE / ENV_FAILURE / AUTH_FAILURE / INFRASTRUCTURE_FAILURE / UNKNOWN` — runner/browser/config/seed absen = `INFRASTRUCTURE_FAILURE` (STOP ke PM untuk delegasi setup ke dev area, bukan fallback alat). Test merah sama 3x/error tak teratasi → STOP dengan evidence terakhir. QA read-only source produk: boleh tulis hanya `plan/qa_*`, `out/qa/*`, `qa/**`, dan spec di `e2e/tests/**`. Config Playwright + seeder milik dev area — QA butuh perubahan = eskalasi PM. Bila pola aktual suite berbeda dari skill ini, aktual menang dan dicatat di laporan.
