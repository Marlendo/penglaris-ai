---
name: postmill-ui-design
description: Standar desain UI Penglaris AI (forward docs/ui-standards.md) — primitives milik sendiri apps/web/src/components/ui/*, Tailwind 4 via @tailwindcss/vite tanpa token --color-custom*, anti AI-slop (palet brand, tipografi, elevasi), 4 state loading/empty/error/sukses, bahasa layar pengguna tanpa ID/token/path internal, tanpa UI kit baru. Wajib untuk agent frontend dan design.
---

# Penglaris AI UI Design

SSOT: `docs/ui-standards.md` (rulebook) + `docs/frontend.md` (struktur). Skill ini ringkasan operasionalnya — bila bentrok, doc aktual menang. Dipakai agent Dev FE dan Design.

## Aktual repo (jangan karang)
- Stack visual: Tailwind CSS 4 lewat `@tailwindcss/vite`; tema/token di `apps/web/src/styles.css`. Tanpa UI kit eksternal baru dan tanpa token `--color-custom*`.
- Primitives di `apps/web/src/components/ui/*` (button, form, data-table, disclosure, empty-state `States.tsx`, context-menu, color-picker, dll) — pakai dulu, perluas di folder yang sama bila pola baru terbukti.
- Logo/brand: teks "Penglaris AI" di shell (`src/components/brand/`); jangan kembalikan brand lama.

## Prinsip
- Anti AI-slop: hindari gradasi generik, emoji sebagai ikon, dan layout template; pakai palet brand + tipografi sistem yang ada, elevasi secukupnya, mode terang/gelap mengikuti tema aktual (`useColorPalette`/preferensi existing).
- Setiap layar wajib punya state: loading (skeleton/spinner konsisten), empty (+aksi lanjut), error (copy pengguna + retry), sukses (konfirmasi jelas). Kontrol dinonaktifkan/loading diekspos dengan benar saat mutation berjalan.
- Komposisi mengikuti `docs/ui-standards.md`: spacing skala tema, lebar konten konsisten, tabel/daftar dengan state kosong, dialog untuk aksi destruktif dengan label aksi eksplisit berbahasa pengguna.
- Ikon: pakai set ikon yang sudah terpasang di repo (cek `lucide*`/ikon lokal existing sebelum menambah dependensi ikon baru — dependensi baru = Medium risk, catat di spec).

## Bahasa layar (gate)
- Semua teks terlihat pengguna: bahasa kerja profesional yang mudah dipahami user Penglaris AI (channel, kalender, jadwal, provider, tim).
- DILARANG terlihat: ID mentah (org/post/channel/provider config id), token/secret (termasuk API key), path/endpoint internal (mis. `/api/...`), kode error (`NOT_FOUND`, `FORBIDDEN`), nama file/fungsi, pesan error API mentah.
- Error API dipetakan di lapisan api client/hooks ke copy tetap per area (`ApiError` handling di `src/api/client.ts` + pemetaan per modul); komponen menampilkan hasil pemetaan itu.
- Gate grep copy sebelum selesai: cari pola `*_id` mentah, `token`, `Bearer`, `/api/`, path `src/` di string JSX area yang diubah — temuan terbaca pengguna = perbaiki.

## Design agent
- Input Figma (bila ada) → `plan/design_<NNNN>_<slug>.md` + aset `out/figma/*`: mapping frame → route React Router aktual (`src/app/route-map.ts`), token/spacing dari tema Tailwind + `docs/ui-standards.md` AKTUAL (jangan karang token baru), state per layar, teks final tiap layar bahasa pengguna. Design tidak mengedit source produk.
- Teks layar dari design/SA dikunci PM di spec; Dev FE memasang; verifikasi copy terlihat = bagian acceptance.
