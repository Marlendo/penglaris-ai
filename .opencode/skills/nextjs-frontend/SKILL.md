---
name: nextjs-frontend
description: Frontend Postmill Next.js App Router + React di apps/frontend (port 4200) — Tailwind 4, bespoke primitives @postmill-ai/react/* (Button/Input, useModals), SWR via useFetch satu hook per resource, Mantine hanya Autocomplete/dates/hooks, tanpa UI kit baru dan tanpa token --color-custom*, pesan error dipetakan bukan dirender mentah, gate test/build aktual. Wajib untuk agent frontend.
---

# Next.js Frontend (Postmill)

Status: **aktual** — web app di `apps/frontend` (App Router, `package.json:scripts.dev` port 4200). Workdir agent Dev FE: `apps/frontend/**` + `libraries/react-shared-libraries/**` (+ `apps/extension/**` hanya bila spec eksplisit). Sebelum coding verifikasi aktual: `apps/frontend/package.json` scripts, struktur route App Router terpasang, hook `useFetch` existing, primitives `@postmill-ai/react/*` tersedia, token Tailwind aktual. Rulebook SSOT: `docs/frontend.md` + `docs/ui-standards.md` — skill ini me-forward keduanya.

## Arsitektur (aktual)

- **Next.js App Router + React SSR-capable** (bukan SPA Vite): ikuti pola route/layout terpasang di `apps/frontend/src` — jangan karang konvensi routing baru. Komponen server/client sesuai pola existing area yang disentuh.
- **Server state = SWR via `useFetch`** (`libraries/helpers`): satu hook per resource; komponen tidak `fetch` mentah berulang. Jangan eslint-disable hook, jangan buat fetch wrapper kedua yang menyimpang dari pola existing.
- **Komponen bespoke first**: `Button`/`Input` dari `@postmill-ai/react/form/*`, modal via `useModals()`. Mantine **hanya** Autocomplete/dates/hooks yang disahkan `ui-standards.md`. **No UI kit baru**, **no `--color-custom*` tokens** — warna UI dari token semantik tema aktual.
- **Pesan error API tidak pernah ditampilkan mentah.** Petakan kode/kondisi error menjadi pesan kerja yang jelas (apa yang belum berhasil + langkah berikutnya). DILARANG me-render `message`/violations backend mentah, kode error, path endpoint, token, ID internal, atau detail engine internal ke JSX/toast/dialog. String tampil tunduk gate grep yang sama — kosakata domain kerja (channel, kalender, jadwal, provider, tim) diperbolehkan; ID mentah/token/path tidak.
- **Permission/billing gating di FE hanya UX**: sembunyikan menu/tombol sesuai role/plan boleh, tetapi backend tetap menegakkan (403 RBAC / 402 billing) untuk request langsung. Jangan taruh policy final hanya di komponen; jangan tampilkan secret/provider key di state/bundle FE.
- Ikon mengikuti `ui-standards.md` aktual (jangan tambah set ikon baru tanpa spec).

## Struktur & aturan

- Ikuti pola area existing: route tipis (layout+wiring), komponen per domain, hook per resource, util terpusat. Jangan restrukturisasi besar di fitur kecil.
- Env FE: hanya nilai publik browser — DILARANG secret/token permanen/provider API key (termasuk kredensial storage/AI) di env FE. Upload/media lewat API backend terautentikasi.
- Error/pending/not-found: fallback jelas (skeleton, empty state dengan aksi lanjut, error manusiawi + retry); query error tidak dibiarkan blank. Form: label terlihat (bukan placeholder sebagai label), error per field.
- A11y minimum mengikuti `ui-standards.md`; status tidak hanya lewat warna.

## Sebelum return

- Gate aktual: `vitest run --root apps/frontend` bila area disentuh punya spec + lint dari root bila relevan, build bila perubahan berisiko (`pnpm --filter ./apps/frontend run build`). Catat exit code. Jangan jalankan full suite kecuali diminta.
- **Dev server lokal — satu instance, cek dulu, kill terverifikasi (SSOT di skill `project-orchestration`):** port dari config aktual (FE `4200` dari scripts). `lsof -i :4200` (macOS) / `ss -tlnp` (Linux) + curl DULU — sudah nyala sehat → **REUSE, DILARANG start ulang**; port app lain → STOP lapor PM. Subagent DILARANG `background:true` persisten (satu invocation start→curl→kill→verifikasi port bebas); reuse tidak di-kill dan dilaporkan; DILARANG `pkill -f next` pola lebar. Baris `Dev server pre-check · cleanup terverifikasi|reuse tidak di-kill` wajib di Self-Verification Report. Dev minimal yang disarankan: `pnpm run dev:minimal` (backend+frontend) dengan flag `DEV_DISABLE_*` bila perlu (daftar di `docs/README.md`).
- Return `Self-Verification Report` + daftar file berubah; bukti visual terhadap gate skill `postmill-ui-design` untuk layar disentuh; commit hanya setelah prompt PM.
