---
name: project-orchestration
description: Orkestrasi delivery fitur Postmill — registry NNNN, sessions resume subagent, risk rubric per domain web/api/db/infra dengan gerbang analisis kondisional + verifikasi kondisional, self-verification gate, pengetahuan verifikasi reuse-first, isolasi subagent, protokol dev server lokal satu instance, standar commit Bahasa Indonesia.
---

# Project Orchestration (Postmill)

Status: pola warisan repo acuan disesuaikan Postmill. `plan/` dan `qa/` **belum ter-bootstrap** — dibuat orkestrator pada fitur pertama (registry/sessions; manifest QA minimal saat QA pertama), bukan alasan melewatkan pola.

## Kapan dipakai
- Setiap fitur/bug dari human yang diorkestrasi PM postmill / PM QA-E2E postmill.

## `plan/` vs `docs/` — spec kerja vs dokumen untuk human (WAJIB, jangan tertukar)

- **`plan/` = artefak kerja internal orkestrasi** (bukan tempat dokumen yang dibaca/dijalankan human): spec `plan/pm_<NNNN>_<slug>.md`, analisis `plan/sa_*`, desain `plan/design_*`, laporan QA `plan/qa_*`, review `plan/security_*`, registry `plan/_registry.md`, sessions `plan/_sessions.md`. Semua terikat NNNN fitur dan hidup selama delivery fitur itu.
- **`docs/` = dokumen resmi untuk human** — yang dicari, dibaca, dan dijalankan manusia di luar konteks satu spec: situs VitePress existing, panduan/runbook, dan khusus tutorial pengujian manual **`docs/manual-testing/`**.
- **Tutorial manual testing (per fitur maupun full-flow lintas fitur) WAJIB di `docs/manual-testing/`**, DILARANG ditulis penuh di `plan/` dan DILARANG dialokasikan sebagai NNNN fitur baru di `plan/_registry.md` (dokumen pengujian bukan fitur). Penamaan: per-fitur `docs/manual-testing/pm_<NNNN>_<slug>.md` (NNNN fitur sumbernya); full-flow/standalone `docs/manual-testing/full-flow-<slug>.md` tanpa NNNN baru (sebut NNNN fitur terkait di isi).
- Di spec `plan/pm_<NNNN>` hanya section **`## Manual Test Notes` yang ringkas**: pointer path + ringkasan 1-3 baris + `Verdict: PASS|FAIL` hasil tes human. DILARANG menempel tutorial penuh ke spec.
- Yang **tetap di `plan/`**: spec, `sa_*`/`design_*`/`qa_*`/`security_*` sebagai artefak kerja per-NNNN — bahan orkestrasi antar-agent.

## Workflow inti
1. Guard repo + analisis codebase AKTUAL sebelum spec (`docs/README.md`, `docs/ARCHITECTURE.md`, doc `docs/` terkait file:line, config workspace terkait).
2. Alokasi NNNN: baca `plan/_registry.md`, `NEXT = max+1` terformat `%04d`, cross-check filesystem (`ls plan/ | grep -oE '[0-9]{4}' | sort -n | tail -1`), cek bentrok `grep "_${NEXT}_"` KOSONG, tulis registry `in-progress` SEBELUM spec.
3. Tulis `plan/pm_<NNNN>_<slug>.md`: Goal, Context & References (file:line), API Contract (NestJS: method/path/DTO/gate 402-403), DB Changes (Prisma bila disentuh), FE Changes (Next.js + copy layar), Acceptance Criteria per domain, Catatan Verifikasi/Manual Test Notes ringkas, Self Verification, Risk Assessment — termasuk `Analisis: wajib|targeted|skip | alasan` **dan** `Environment: local|dev|staging|production | alasan` per domain.
4. Delegasi strict sequential dengan analisis kondisional (hybrid risk-gated): `design? → analisis (hanya bila wajib/targeted) → implementasi (FE/BE) → Self Verification → Risk Gate → verifikasi kondisional (+ security bila High) → Commit+Push via implementasi → Deploy via deployment (hanya perintah eksplisit human)`. **Pengecualian varian tanpa QA:** PM yang body-nya melarang spawn QA mengganti langkah verifikasi kondisional dengan **tutorial manual testing untuk human + gerbang hasil tes human** sebelum commit. Varian dengan QA E2E menjalankan langkah ini lewat `sub-agent-qa-e2e-postmill` (skill `playwright-e2e`, suite `e2e/` existing), tetap reuse-first dictionary yang sama. Bila analisis di-spawn, DILARANG analisis∥implementasi — implementasi mulai setelah analisis selesai dan PM review (kontrak freeze). Bila analisis `skip`, PM langsung delegasi implementasi. FE∥BE boleh paralel setelah kontrak freeze (workdir disjoint); DILARANG implementasi∥verifikasi. Paralel hanya dalam fase yang sama dan beda job.
5. Resume subagent: baca `plan/_sessions.md` sebelum tiap spawn; `status=active` + NNNN/actor sama → reuse `sessionID`; `done`/expired → spawn baru lalu catat SEBELUM lanjut.
6. Risk per domain (+ cabang analisis/QA): High (migrasi DB/schema Prisma, endpoint BE write — auth/sesi, gate billing/RBAC, provider config+version+credentials, scheduling/publishing, notifikasi, perubahan env/config deploy/`version.txt`, 2 app tersentuh) → analisis **wajib** sebelum implementasi + verifikasi full + security; Medium (endpoint GET baru, hook SWR baru, halaman/layout baru, dependency baru, 1 app + perubahan perilaku) → analisis `targeted` **atau** PM mini-analysis di spec bila pola sudah mapan (PM catat pilihannya) + verifikasi targeted (varian QA-E2E)/tutorial (varian tanpa QA); Low (gaya/copy/spacing/ikon presentasional tanpa API/data baru) → analisis skip, PM langsung ke implementasi + skip verifikasi (alasan negatif wajib). Bugfix sekecil apa pun yang menyentuh invariant (isolasi org, gate 402/403, CSRF, enkripsi secret, ProviderKernel, AI-off) = minimal `targeted`. `n/a` → tanpa analisis/implementasi/verifikasi domain itu. Human boleh veto dengan alasan tercatat.
7. Commit+push adalah tugas implementasi (re-prompt dev `commit + push`) **setiap perubahan selesai — sebelum menyatakan tugas selesai**; `git add` satu per satu file workdir sendiri, DILARANG `add ./-A`/`--force`; Self-Verification FAIL = TOLAK. Format: `type(scope): judul BI` + bullet BI huruf kecil awal, istilah teknis English, ASCII only (cek `git log -1 --format=%B | LC_ALL=C grep '[^ -~]'` kosong).

## Dev Server Lokal — Satu Instance, Cek Dulu, Kill Wajib (anti multiple runner)

Insiden pola: agent menjalankan dev server lokal berulang kali tanpa cek → banyak runner menumpuk di laptop. Protokol ini SSOT untuk semua agent yang menyentuh server lokal. Versi operasional per stack ada di skill eksekutor (`nextjs-frontend`, `nestjs-backend`, `browser-verification`, `docker-deploy`, `playwright-e2e`) — bila versi ringkas di skill lain bentrok soal lifecycle server, section ini menang.

1. **CEK DULU — dilarang start buta.** Tentukan port target dari config AKTUAL tiap task (verifikasi ulang, jangan hafalan): FE Next.js `4200` (`apps/frontend` scripts), BE `PORT||3000` (`apps/backend/src/main.ts`). Di macOS cek `lsof -i :<port>`; di Linux `ss -tlnp | grep ":<port> "`. Wajib `curl` health/root ke port itu; catat hasilnya.
   - Sudah nyala dan `curl` sehat → **REUSE instance itu**. DILARANG menjalankan ulang `pnpm run dev:frontend`/`dev:backend`/runner dengan alasan apa pun (retry test, curl gagal sesaat, sesi/task baru). Arahkan ulang curl/test/browser ke instance yang sama. Next/Nest pindah port bukan solusi — laporkan, jangan kejar port liar.
   - Port terisi proses lain (bukan app ini) → DILARANG kill proses asing dan DILARANG diam-diam pindah port → STOP, lapor PM/human.
   - Sudah ada >1 instance untuk workdir yang sama → DILARANG menambah instance baru; reuse satu, laporkan PID+port duplikatnya eksplisit di return.
2. **SATU INSTANCE PER TASK.** Satu task maks 1x start per workdir/port. Retry smoke/test selalu ke instance yang sama. Restart hanya bila instance terbukti mati (port bebas terverifikasi) atau sudah dibunuh-terverifikasi (langkah 3), maks 1x restart per task — gagal lagi STOP dan eskalasi dengan log, jangan loop start. Subagent: DILARANG `background:true` persisten antar-tool; start foreground bounded dalam satu invocation shell yang sama (catat PID → sleep → curl/test → kill → verifikasi) — `&` hanya hidup di dalam invocation itu bersama kill+verifikasinya. Main agent: background hanya bila cek port lolos bebas, PID pemilik port dicatat sesudah start, dan tetap di-kill sebelum task selesai. Server yang ditinggal hidup tanpa pernyataan eksplisit di return = pelanggaran. **Setelah testing selesai, kill semua dev server milik task ini agar port bebas dan laptop tidak terbebani.**
3. **YANG START = YANG KILL, DAN BUKTIKAN MATI.** Instance reuse **bukan milikmu → TIDAK di-kill**; laporkan `reuse PID <n> port <p>, masih nyala, bukan milik task ini`. Instance milikmu WAJIB di-kill di semua jalur keluar (sukses, gate FAIL, error, timeout, STOP) sebelum return. Kill terarah ke PID milikmu saja (SIGTERM dulu, `kill -9` bila masih hidup; sertakan anak proses — patokan akhir adalah port). DILARANG `pkill -9 -f "<pola lebar>"` (mis. semua `next`/`node`) — bisa membunuh server project lain/manual human. **Verifikasi mati wajib:** `lsof -i :<port>` kosong (port bebas) dan tidak ada proses pola itu tertinggal. Klaim "sudah pkill" tanpa verifikasi port = cleanup belum selesai; cleanup gagal dibuktikan → task TIDAK boleh PASS.
4. **BARIS LAPORAN WAJIB** di Self-Verification / laporan QA / checklist DevOps setiap kali dev server disentuh: `Dev server pre-check: port <p> bebas|reuse PID <n> sehat|konflik (STOP) · start (bila start): <command> PID <n> port <p> · cleanup: kill PID <n> terverifikasi port bebas|reuse tidak di-kill (masih nyala PID <n>)`. Tanpa ketiga unsur itu padahal server dipakai → laporan tidak sah. PM DILARANG meneruskan hasil yang server sementaranya masih nyala tanpa handover eksplisit.

Pola shell subagent yang benar (satu invocation, FE contoh — sesuaikan port/command aktual, macOS):

```
lsof -i :4200 && echo "SUDAH NYALA - REUSE, JANGAN START" || echo "port bebas"
# HANYA bila port bebas:
pnpm run dev:frontend & DEV_PID=$!; sleep 3; curl -s -o /dev/null -w "%{http_code}\n" http://localhost:4200/; kill $DEV_PID 2>/dev/null; sleep 2; kill -9 $DEV_PID 2>/dev/null; lsof -i :4200 || echo "port 4200 bebas, cleanup OK"
```

## Pengetahuan Verifikasi Reuse-First (jangan di-skip)
- Tiap prompt verifikasi wajib berisi: `mode, domain, NNNN, scope AC, affected pages/flows, changed files, Dictionary: <path>, Flow: <path>` dari `qa/manifest.yaml` (+ untuk Playwright: config/spec aktual — lihat skill `playwright-e2e`).
- Bila analisis di-spawn (wajib/targeted), laporan analisis wajib sertakan sub-section dictionary/flow relevan; PM menyalinnya ke prompt verifikasi. Bila analisis `skip` atau diganti PM mini-analysis, PM sendiri yang menulis relevansi dictionary/flow itu di spec dan prompt verifikasi — jangan kosong.
- Laporan verifikasi tanpa baris `Dictionary dipakai: ...` + `Reconcile: ...` = tidak sah, kembalikan ke verifikasi.

## Production safety (ringkas — detail di `postmill-platform-domain`)
- Repo ini production dengan banyak user: utamakan backward-compatible. Destruktif production (DROP/DELETE/UPDATE/ALTER/TRUNCATE/migrasi merusak) wajib human ketik persis `saya yakin`. Deploy hanya perintah eksplisit human; migrasi production hanya `migrate deploy` (DevOps). Target ambigu = STOP. Read-only query aman.

## Aturan
- PM hanya mengoordinasikan: DILARANG coding/commit/push/deploy langsung — semua via subagent.
- Tiap domain kosong di risk = Medium. Satu NNNN = satu fitur utuh untuk semua artefak.
- Batas folder wajib: artefak kerja di `plan/`, dokumen untuk human (termasuk semua tutorial/full-flow manual testing) di `docs/manual-testing/` — DILARANG membuat dokumen tutorial sebagai `plan/pm_<NNNN>` atau menempel tutorial penuh di spec.
- Keputusan analisis per domain wajib satu baris di `## Risk Assessment` (`Analisis: wajib|targeted|skip | alasan`) — tanpa baris itu spec belum boleh delegasi ke implementasi.
- Komunikasi Bahasa Indonesia; shell pnpm only, foreground bounded 120s untuk subagent; dev server tunduk section di atas.
