---
name: docker-deploy
description: Build image Docker + deploy Postmill — Dockerfile root (CI mempublikasikan image ini), docker-compose.yaml root = quick-start self-hoster, artefak lain di docker/, tag image wajib cocok version.txt (build-containers.yml menolak mismatch), apply migrasi Prisma only via migrate deploy/-safe tanpa generate, deploy hanya atas perintah eksplisit human. Wajib untuk agent DevOps.
---

# Docker Deploy (Postmill)

Status: **aktual** — image CI dari root `Dockerfile`; `docker-compose.yaml` di root; artefak Docker lain di `docker/` (termasuk `docker/docker-compose.dev.yaml` untuk services dev Postgres+Redis, profile `jobs` untuk Inngest dev server). Versi rilis di `version.txt` (saat ini `v1.6.0`, verifikasi ulang tiap tugas). Verifikasi ulang sebelum deploy: `Dockerfile`, compose target, script aktual (`docker/docker-build.sh`/`docker-create.sh` bila spec memakainya, `package.json` scripts `docker-build`/`docker-create`), nama/tag image, `.dockerignore` (dibaca dari build-context root) — jangan deploy dengan tebakan nama/tag.

## Prinsip
- Deployment **BUILD + APPLY + DEPLOY + VERIFY**, bukan coding fitur: DILARANG ubah logika fitur, DILARANG `prisma migrate dev`/`generate` (author = agent backend), DILARANG edit schema, DILARANG `db push` ke shared/production.
- **Deploy hanya atas perintah eksplisit human di sesi itu.** Tanpa perintah itu (mis. hanya prompt PM generik) = STOP, laporkan kesiapan saja. Label target generik/ambigu (tanpa klasifikasi eksplisit `local|dev|staging|production` di spec/prompt) = STOP minta klasifikasi.
- Image rilis `vX.Y.Z` wajib **persis** isi `version.txt` (tanpa `v`? — ikuti konvensi tag CI aktual di `.github/workflows/build-containers.yml`, verifikasi file-nya; mismatch ditolak CI). Jangan "selaraskan" `apps/sdk`/`apps/extension` ke `version.txt` — versioning sendiri (`sdk-vX.Y.Z`/`publish-sdk.yml`, extension Chrome Web Store).
- `docker-compose.yaml` root: lokasinya menentukan nama project Compose → prefix volume — jangan pindah/rename file itu. Perubahan compose target mengikuti spec PM (allowlist DevOps mencakupnya).
- Secret hanya via env deployment/secret manager environment target; DILARANG secret di Dockerfile layers yang tercetak, di git, atau dicetak ke log/laporan. Kredensial hanya di-source di shell yang membutuhkannya — DILARANG `cat`/`echo`/`printenv`/`grep` isi `.env`; verifikasi auth cukup exit code.
- Perintah destruktif (volume down `-v`, `prisma reset`, DROP/TRUNCATE, migrasi merusak) terhadap shared/production wajib human ketik persis `saya yakin` (gate terpisah, di lapis mana pun) — tanpa itu STOP. Bedakan tegas local vs shared/production di setiap perintah.

## Checklist deploy
0. Dasar: perintah eksplisit human + klasifikasi target tercatat di prompt/spec. Tanpa keduanya STOP.
1. Gate dulu: build lolos (`pnpm run build` atau build image sesuai spec), `git status` bersih untuk yang dideploy (catat hash; tag cocok `version.txt` bila rilis), migrasi sudah ter-generate+direview Dev BE.
2. Migrasi: `pnpm run prisma-migrate-deploy` (shared/production — satu-satunya jalur apply) atau `prisma-migrate-deploy-safe` sesuai konteks spec; lokal untuk verifikasi dulu bila diminta (`--local` hanya bila spec menyebut target lokal). Catat output migrasi + nama folder yang ter-apply. Migrasi turun tidak otomatis — rollback data = eskalasi PM/human.
3. Image/deploy: build dari root `Dockerfile` dengan konteks root; jalankan compose target (`docker-compose.yaml` root untuk quick-start sesuai spec, atau file di `docker/` yang spec sebut). Services dev lokal (`docker/docker-compose.dev.yaml`) bukan target deploy production — jangan tertukar.
4. Verify pasca-deploy: `curl` health backend + endpoint kunci, buka halaman kunci FE (navigasi langsung ke route dalam), cek asset termuat tanpa error console utama; bila memakai server lokal untuk smoke, baris pre-check/cleanup satu-instance wajib ada.
5. Return laporan: commit/hash + tag image yang dideploy, URL target, hasil migrasi, hasil smoke (exit code), info rollback (image/tag/commit sebelumnya yang bisa dideploy ulang).

## Shell & kebersihan
- Semua perintah pnpm/docker mengikuti script aktual, foreground + `workdir` benar + timeout 120s (pecah bila lama; build image yang melebihi batas dipecah per tahap dan dicatat).
- **Server lokal untuk smoke/preview — satu instance, cek dulu, kill terverifikasi (SSOT di skill `project-orchestration`):** cek `lsof -i :<port>` (macOS) / `ss -tlnp` (Linux) + curl (port dari config aktual; FE `4200`, BE `PORT||3000` — verifikasi). Sudah nyala sehat → reuse untuk smoke, DILARANG start instance kedua dan DILARANG kill milik orang lain. Bila yang start kamu sendiri: maks 1x per task, catat PID, kill sebelum return di semua jalur, lalu **buktikan** port bebas — klaim `pkill` tanpa verifikasi port tidak sah. DILARANG `pkill -f next|node` pola lebar. Deploy Docker/compose production bukan dev server lokal — aturan ini tidak melarang deploy, hanya melarang runner lokal ganda/nyangkut.
- `.env` terlarang masuk git dan modenya dijaga privat; perintah shell agent tidak boleh mencetak isi `.env`/secret — bila output tool tanpa sengaja menampilkannya, jangan salin/teruskan, laporkan sebagai insiden ke orkestrator/human.
- DILARANG deploy dari worktree kotor tanpa dicatat di laporan; DILARANG `docker compose down -v`/prune destruktif tanpa gate `saya yakin`.
