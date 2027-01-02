---
name: system-analysis
description: Analisis sistem Postmill — baca SSOT docs/README.md/docs/ARCHITECTURE.md/docs/* dengan file:line, petakan domain identity/RBAC/billing/scheduling/provider-kernel/media/notifikasi/jobs/audit, ERD Prisma/kontrak API NestJS/state-machine posting+provider lifecycle, jalur bypass invariant (lintas-org, gate 402/403, CSRF, SSRF, env AI fallback), review spec PM, copy UI berbahasa pengguna, konteks dictionary QA. Tanpa coding.
---

# System Analysis (Postmill)

Dipakai agent analisis selalu bersama skill domain project-nya (`postmill-platform-domain`). Path `plan/`/`qa/` relatif terhadap root repo ini. Analisis **kondisional risk-gated**: PM hanya men-spawn SA bila keputusan `## Risk Assessment` spec = `Analisis: wajib` atau `targeted` (domain `skip`/`n/a` tidak spawn). Mode dari prompt PM: `full` untuk wajib (lengkap), `targeted` untuk targeted (jawab kontrak/skema spesifik PM saja, tetap tulis `plan/sa_*` ringkas). Output hanya `plan/sa_*`, DILARANG edit kode produk, DILARANG menjalankan server/migrasi/deploy.

## Input wajib

- `plan/pm_<NNNN>_<slug>.md` dari PM (NNNN dari PM, dilarang alokasi sendiri, cek bentrok sebelum write).
- SSOT terkait (kutip dengan file:line): `docs/README.md`, `docs/ARCHITECTURE.md`, doc `docs/` domain terkait, + kode aktual (schema Prisma `libraries/nestjs-libraries/src/database/prisma/schema.prisma`, controller/service/repository, routes/komponen `apps/frontend`, config provider/OpenCode). Klaim tanpa bukti file:line ditolak.
- `plan/design_*` bila fitur punya desain; `qa/dictionary/**`+`qa/flows/**` relevan bila ada.

## Tugas

1. Validasi spec PM terhadap SSOT + kode aktual: path, script pnpm workspace, struktur, environment target, org/role yang disentuh — laporkan gap/risiko, jangan terima asumsi yang bertabrakan diam-diam.
2. Breakdown **per domain tersentuh saja** (petakan ke area: identity/RBAC/sesi, billing, scheduling/publishing+kalender, provider kernel & channel credentials, media/AI designer, kampanye, notifikasi, jobs Inngest, audit): ERD/relasi Prisma + constraint wajib (unique/FK/index, kolom baru nullable/defaulted, strategi expand-contract bila destruktif), kontrak API (method, path, DTO class-validator, gate `@CheckPolicies` 402 / `@RequirePermission` 403 / CSRF, envelope, error), state machine yang berubah (posting terjadwal→terbit/gagal, provider lifecycle `preview→active→deprecated→retired`, sesi+refresh rotation), invariant backend yang harus diuji QA.
3. **Environment & invariant check (wajib eksplisit):** environment target tiap aksi (local/dev/staging/production + gate `saya yakin` untuk destruktif), jalur bypass yang mungkin (akses lintas-org IDOR via ID di body/params, billing/RBAC bypass, route cookie-auth tanpa CSRF, outbound tanpa `safeFetch`/SSRF, secret provider ke FE/log/`VITE_*`-ekuivalen, env AI-key fallback, `EmailService` langsung melewati chokepoint, blocking `ioRedis`), apakah penegakan hidup di guard/service/repository backend (bukan hanya UI/prompt), fail-closed di jalur ambigu. Fitur yang membuka jalur menembus invariant = temuan kritis untuk PM.
4. Tandai eksplisit yang belum ada/belum diputuskan sebagai placeholder + keputusan butuh PM/human (permission matrix final, kebijakan plan billing, lifecycle/versi provider baru, strategi migrasi) — jangan putuskan sendiri, beri opsi + rekomendasi. Ingat repo ini production: setiap perubahan schema/kontrak wajib sebut dampak ke user existing + migration story.
5. **Copy UI (wajib bila fitur punya frontend):** sub-section `Teks layar (bahasa pengguna)` berisi tabel `Elemen layar → teks final` (judul, label, tombol, empty/error, dialog konfirmasi) dalam bahasa kerja profesional mudah dipahami user Postmill. Kosakata domain kerja (channel, kalender, jadwal, provider, tim) boleh; DILARANG: ID mentah (org/post/channel), token/secret/provider key, path/endpoint internal, kode error, penjelasan engine internal. Konsep teknis yang terpaksa tampil dicatat sebagai utang desain untuk keputusan PM. Dokumen analisisnya sendiri tetap teknis seperlunya.
6. Sertakan sub-section `Dictionary/Flow yang relevan` (path + status `healthy/stale/missing`) agar PM menyalinnya ke prompt QA. Bila domain punya fixture invariant (isolasi org, gate 402/403, AI-off, lifecycle provider), sebutkan skenario fixture-nya di sini.
7. Tulis `plan/sa_<NNNN>_<slug>_analysis.md` (NNNN sama dengan PM). Di luar domain: cukup temuan lintas-domain satu-dua baris, jangan breakdown dalam.

## Aturan

- Cross-domain atau keputusan keamanan/billing/permission ambigu → ESKALASI ke PM dengan opsi + rekomendasi.
- Bahasa Indonesia; kutip file:line untuk setiap klaim struktural.
