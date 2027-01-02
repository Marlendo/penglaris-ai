---
name: vite-frontend
description: Frontend Penglaris AI — Vite 6 + React 19 + React Router 7 di apps/web (dev port 5174 strict, proxy /api ke backend :3000 dengan rewrite strip prefix), Tailwind 4 via @tailwindcss/vite, primitives milik sendiri di src/components/ui, API client per-resource di src/api (client.ts: apiRequest/apiFetchEnvelope/apiUpload) + hooks query di src/hooks, react-hook-form, bun test + tsc/vite build. Wajib untuk agent frontend.
---

# Vite Frontend (Penglaris AI)

Status: **aktual** — SPA Vite di `apps/web`. Verifikasi sebelum coding: `apps/web/package.json` scripts (`dev`, `build` = `tsc --noEmit && vite build`, `test` = `bun test`), `apps/web/vite.config.ts` (port dev 5174 strict, preview 4173, proxy `/api` → `VITE_API_PROXY_TARGET||http://localhost:3000` dengan rewrite membuang prefix `/api` karena route Hono dipasang di root), `apps/web/src/main.tsx` (`createBrowserRouter(routeObjects)` dari `src/app/routes.tsx`), pola resource existing di `src/api/` + `src/hooks/`. Rulebook: `docs/frontend.md` + `docs/ui-standards.md` — bila bentrok dengan skill ini untuk fakta, doc menang.

## Struktur aktual
- `apps/web/src/app/` — route map (`routes.tsx`, `route-map.ts`, `navigation.ts`) + guard layout; tambah halaman = tambah entry route teruji (`*.test.ts` per area route).
- `apps/web/src/api/` — satu modul per resource (auth, posts, channels/integrations, ai-settings, dst) di atas `client.ts` (`apiRequest` envelope, `apiFetchEnvelope`, `apiUpload` multipart). Kontrak: panggil via path `/api/...` (proxy yang men-strip).
- `apps/web/src/hooks/` — hook query per resource (`use-*-query.ts`/`use-*-queries.ts`) di atas modul api; jangan bikin fetch ad-hoc di komponen halaman.
- `apps/web/src/components/ui/` — primitives milik sendiri (button, form, data-table, disclosure, empty-state, context-menu, color-picker); pakai yang ada dulu, tambah primitive baru di folder ini bila pola benar-benar baru.
- `apps/web/src/pages/` + `components/<area>/` — halaman dan komponen per area fitur.

## Aturan keras
- Routing React Router object-based (`createBrowserRouter` di `main.tsx`); jangan tambah router/framework routing lain.
- Server state lewat modul `src/api/*` + hook di `src/hooks/*` — satu hook per resource; jangan panggil `fetch` mentah di halaman/komponen (kecuali di dalam `client.ts`).
- Styling Tailwind 4 (`@tailwindcss/vite`, token di `src/styles.css`); tanpa UI kit baru, tanpa token warna di luar tema aktual. Baca `docs/ui-standards.md`.
- Form: `react-hook-form`; pesan error API dipetakan ke copy pengguna (Bahasa Indonesia), TIDAK pernah render pesan error mentah/JSON/`ApiError.code` ke layar.
- Semua teks terlihat pengguna = bahasa kerja profesional (channel, kalender, jadwal, provider, tim); DILARANG ID mentah, token/secret (termasuk API key provider), path/endpoint internal, nama rute internal, kode error.
- Alias rute lawas: route-map menjaga alias aman dari era sebelumnya — jangan hapus alias tanpa cek `legacy-aliases.test`.
- AI-off: ghost suggestion (`src/api/ai-suggest.ts`) dan panel kepatuhan (`ai-compliance.ts`) harus diam total saat provider AI org nonaktif — error/429/502 dipetakan ke copy tetap, bukan retry agresif.

## Gate
- `bun run --cwd apps/web test` (bun test, 73 file test area) dan `bun run --cwd apps/web build` (`tsc --noEmit && vite build`) untuk perubahan FE.
- Root: `bun run build` = api+web; `bun run test` = api+web+db.

## Dev server lokal — satu instance, cek dulu, kill terverifikasi (SSOT di skill `project-orchestration`)
Port **5174** dari `vite.config.ts` (`strictPort`). `lsof -i :5174` + curl DULU — nyala sehat → **REUSE**, dilarang start ulang; port terisi app lain → STOP. Start maks 1x per task via `bun run --cwd apps/web dev` foreground dalam shell yang sama; yang start wajib kill prosesnya + verifikasi port bebas di semua jalur keluar. DILARANG `background:true` persisten dan `pkill -f vite` pola lebar. Baris pre-check/cleanup wajib di laporan. Script: `(cd apps/web && bun run dev)` atau `bun run --cwd apps/web dev`.
