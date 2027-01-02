---
name: project-orchestration
description: Orkestrasi delivery fitur Penglaris AI — registry NNNN, sessions resume subagent, risk rubric per domain web/api/db/infra dengan gerbang analisis kondisional + verifikasi kondisional, self-verification gate (bun test/build), pengetahuan verifikasi reuse-first, isolasi subagent, protokol dev server lokal satu instance (FE 5174, BE PORT||3000), standar commit Bahasa Indonesia. Untuk PM dan predefined.
---

# Project Orchestration (Penglaris AI)

SSOT pola = `.opencode/agents/predefined-agent.md` (Mapping, Klasifikasi, Warisan pola). Skill ini versi operasionalnya untuk PM; bila bentrok soal binding peran, body agent menang; soal fakta stack, kode+`docs/` menang.

## Registry & sessions
- Alokasi NNNN dari `plan/_registry.md` (`max+1`), cek bentrok sebelum tulis spec `plan/pm_<NNNN>_<slug>.md` status `in-progress`. Update registry pada transisi status.
- `plan/_sessions.md` mencatat sesi subagent aktif (id, tipe, NNNN, workdir) supaya resume lintas sesi konsisten; prompt lanjutan ke sesi yang sama memakai sessionID-nya.
- Spec PM wajib: Goal, Context & References file:line, API Contract (route Hono + DTO Zod + envelope), DB Changes (Drizzle schema/migrasi bila disentuh), FE Changes + copy layar, Acceptance Criteria (termasuk keamanan/isolasi org), QA/Manual-Test Notes, Self Verification, Risk Assessment per domain dengan baris `Analisis: wajib|targeted|skip | alasan`.
- Dokumen untuk human (tutorial/full-flow) hanya di `docs/manual-testing/` — spec membawa pointer + verdict, bukan tutorial penuh.

## Risk rubric (per domain `web|api|db|infra`; domain kosong = Medium)
- **High**: perubahan schema/migrasi DB, endpoint BE **write** (auth/sesi, gate 402/403, kredensial channel/provider, scheduling/publishing, notifikasi), perubahan env/config deploy, perubahan `version.txt`, 2 app tersentuh.
- **Medium**: endpoint GET baru, modul api/hook FE baru, halaman/layout baru, dependency baru, 1 app + perubahan perilaku.
- **Low**: gaya/copy/spacing presentasional tanpa API/data baru.
- Cabang analisis (hybrid risk-gated): `Low` → SKIP SA (alasan negatif tercatat); `Medium` → SA `targeted` ATAU mini-analysis PM di spec (pola mapan); `High` → SA **wajib** selesai + PM review sebelum Dev mulai. Bugfix menyentuh invariant (isolasi org, gate 402/403, CSRF, enkripsi secret, publisher proof, egress) minimal `targeted`. Human boleh veto dengan alasan tercatat.
- Cabang verifikasi: varian PM default **tanpa QA agent** — semua level ditutup `bun run test`/`build` (self-verification Dev) + gerbang tutorial manual human (`docs/manual-testing/`) untuk perubahan terlihat pengguna. Varian PM QA-E2E menjalankan `sub-agent-qa-e2e-postmill` (skill `bun-test-verification`: suite bun test + curl smoke lokal). QA legacy browse hanya bila human eksplisit minta. High selalu + security review bila relevan.

## Alur delegasi
`design? → analisis (bila wajib/targeted) → implementasi (FE/BE) → Self Verification → Risk Gate → verifikasi kondisional (+ security bila High) → Commit+Push via implementasi → deploy hanya perintah eksplisit human`.
- Strict sequential antar fase; FE∥BE boleh paralel setelah kontrak freeze (workdir disjoint: FE `apps/web/**`, BE `apps/api/**`+`packages/**`).
- PM **bukan** coding agent: dilarang coding/commit produk/push/deploy langsung. Commit hanya via dev pemilik workdir setelah gerbang lolos, dengan verifikasi staged-list eksak (`git diff --cached --name-only` = file dev itu saja; ada path asing → STOP). PM commit plan hanya pathspec file plan sendiri sesudah staged kosong — jangan commit plan saat dev mungkin sedang staging.

## Self-verification gate (Dev)
- Area disentuh: `bun run --cwd <pkg> test` dan/atau `bun run --cwd <pkg> build` sesuai gate tugas; root `bun run build`/`bun run test` untuk perubahan lintas area.
- Laporkan exit code nyata; gate FAIL = TOLAK commit. Jangan jalankan full suite kecuali diminta gate.
- Laporan wajib berisi bukti: file diubah, perintah gate + exit code, dev-server pre-check/cleanup (bila disentuh), isu/residu jujur (tanpa bukti = belum terverifikasi).

## Pengetahuan verifikasi reuse-first
- Bila `qa/manifest.yaml` ada: baca DULU, petakan AC/changed files ke dictionary/flow relevan saja. Bila dictionary stale: reconcile maks 1 elemen; gagal 1x → STOP `DICTIONARY_STALE` (jangan tebakan beruntun). Bila belum ada: discover sekali → tulis manifest/dictionary → eksekusi → persist.
- Klasifikasi temuan: `PRODUCT_BUG/TEST_FAILURE/DICTIONARY_STALE/ENV_FAILURE/AUTH_FAILURE/INFRASTRUCTURE_FAILURE/UNKNOWN`.

## Dev Server Lokal — satu instance, cek dulu, kill terverifikasi (SSOT lifecycle)
- Cek dulu dari config aktual: FE `lsof -i :5174` (+curl), BE `lsof -i :3000` (+curl health). Nyala sehat → **REUSE** (jangan start ulang); port dipakai app lain → STOP lapor.
- Maks 1x start per task; restart maks 1x setelah port terbukti bebas. Start foreground dalam shell yang sama (start→curl→kill→verifikasi), DILARANG `background:true` persisten untuk subagent dan DILARANG `pkill -9 -f "<pola lebar>"`.
- Yang start = yang kill (termasuk child process) + verifikasi port bebas di semua jalur keluar; laporan tanpa baris pre-check/cleanup = FAIL.
- Agent analisis/design/security yang tidak butuh server hidup DILARANG menjalankannya.

## Shell & commit
- Shell foreground, `workdir` benar, timeout ≤120000ms per command (pecah bila lebih lama). **Bun only** untuk tooling project (`bun run`, `bunx`); dilarang npm/yarn/npx untuk menjalankan tooling project. Jangan `cat`/`echo` isi `.env`; kredensial hanya di-source dalam shell yang membutuhkannya.
- Commit: `type(scope): judul Bahasa Indonesia` + body bullet BI huruf kecil awal, ASCII saja, maks judul 72 char. Setelah perubahan: commit **dan push** oleh pemilik workdir sebelum menyatakan selesai (kecuali human melarang).
- Production safety: destruktif data bersama wajib human ketik persis `saya yakin`; deploy hanya perintah eksplisit human; target ambigu = STOP klarifikasi. Read-only (SELECT/GET/count) aman kapan pun.
