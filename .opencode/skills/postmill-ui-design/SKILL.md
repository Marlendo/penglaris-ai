---
name: postmill-ui-design
description: Standar desain UI Postmill (forward agents/ui-standards.md) — bespoke primitives @postmill-ai/react/*, useModals, token semantik Tailwind tanpa --color-custom*, anti AI-slop (palet brand, tipografi, elevasi), 4 state loading/empty/error/sukses, bahasa layar pengguna tanpa ID/token internal, gate visual screenshot desktop+mobile. Wajib untuk agent frontend dan design.
---

# Postmill UI Design

SSOT: `agents/ui-standards.md` (rulebook) + `agents/frontend.md` (struktur). Skill ini ringkasan operasionalnya — bila bentrok, doc aktual menang. Dipakai agent Dev FE dan Design postmill.

## Aturan desain (wajib, forward ui-standards.md)

- **Primitives proyek dulu**: `Button`/`Input` dari `@postmill-ai/react/form/*`, modal `useModals()`, komponen bersama di `libraries/react-shared-libraries` (`@postmill-ai/react/*`). Mantine hanya Autocomplete/dates/hooks. **No UI kit baru**, **no token `--color-custom*`**, no hex arbitrary untuk warna UI — satu sumber warna: token semantik tema aktual (`bg-card`, `text-muted-foreground`, border token dsb sesuai tema terpasang).
- Warna status (terjadwal, terbit, gagal, pending, dsb) dipetakan sekali di komponen badge bersama per entitas — sama di semua layar, bukan palet baru per layar.
- **Hierarki dulu**: satu judul jelas per layar, grup informasi dengan panel/card + separator mengikuti pola existing, spacing skala Tailwind, DILARANG magic spacing acak.
- **Tabel data kerja** (daftar postingan, channel, kalender, audit): header ringkas, angka rata kanan + `tabular-nums` untuk nominal/durasi/jumlah, total di footer bila relevan, kolom aksi ikon konsisten dengan tooltip/label. Layar sempit: tabel berubah jadi kartu (bukan overflow horizontal paksa).
- **Bahasa layar**: profesional dan mudah dipahami user Postmill. Kosakata domain (channel, kalender, jadwal, provider, tim, kampanye) boleh; DILARANG menampilkan ID mentah (org/post/channel/provider-config ID), token/secret/provider key, path/endpoint internal, kode error, atau penjelasan engine internal di balik layar. Spesifikasi SA/internal wajib diterjemahkan dulu ke teks layar final — lihat `postmill-platform-domain`.
- **Setiap layar/query wajib 4 state eksplisit**: loading (skeleton, bukan spinner di tengah tabel), empty (pesan jelas + aksi lanjut, bukan kotak kosong), error (pesan manusiawi — apa yang gagal + langkah berikutnya + retry, bukan sebab teknis/kode), sukses. Form: label terlihat, error per field, fokus terlihat.
- **Aksi berkonsekuensi** (publish sekarang, hapus jadwal/channel, ubah credential provider, tindakan destruktif): dialog konfirmasi + **ringkasan persis yang akan dieksekusi** (aksi, target channel/org, waktu/parameter penting) sebelum submit; tombol destruktif konsisten.
- Elevasi mengikuti tema aktual (shadow tipis token, bukan flat-total dan bukan shadow dramatis); gradien hanya aksen brand terukur bila spec menetapkan — DILARANG gradien blob/pelangi dekoratif.
- Aksesibilitas minimum: kontras token bawaan jangan diturunkan, target sentuh aksi utama ≥44px (40px batas darurat), status tidak hanya lewat warna (selalu ada teks).

## Bahasa Visual Produk — Anti AI-Slop (WAJIB)

Kegagalan tampilan yang dilarang: tema default yang tidak pernah disentuh (semua abu chroma 0, putih murni), satu judul besar + satu paragraf abu + satu Card border polos melayang di void putih, heading/body font sama tanpa skala, seluruh layar satu blok tanpa struktur. **Keputusan visual wajib diambil dan diverifikasi**, mengikuti tema Tailwind + `ui-standards.md` aktual — spec fitur boleh mempertajam (palet brand, logo) tetapi tidak boleh mengembalikan tampilan ke default mentah itu, dan tidak boleh mengarang token sistem kedua di luar tema terpasang.

### Palet & token brand

- Kustomisasi HANYA lewat token/CSS variables tema aktual (nilai mengikuti tema terpasang di `apps/frontend`) — DILARANG hex arbitrary di komponen dan DILARANG token `--color-custom*` baru. Aksenv brand (primary, ring, indikator aktif, chart seri utama bila ada) wajib punya hue/chroma nyata — dilarang rangkaian abu default chroma 0 sebagai final.
- Lapis permukaan harus terbaca berbeda tanpa melihat teks: canvas ≠ panel/card ≠ area navigasi, mengikuti tema aktual. Mode dark bila tema aktual mendukungnya wajib lengkap; mengosongkan dark atau membiarkan token bocor dari light = FAIL.

### Tipografi & komposisi

- Font UI terpasang (aktual dari tema — verifikasi, jangan tebak) dipakai lewat token font tema; heading dibedakan dari body sekurang-kurangnya lewat bobot + tracking + skala. Skala kerja dashboard: judul layar tegas satu per layar, judul panel lebih kecil, body terbaca, caption/label grup kecil muted hanya untuk label grup. Angka `tabular-nums`.
- Header konten tidak boleh bar kosong: wajib konteks halaman (judul/breadcrumb) + konteks kanan bermakna (pemilih org berisi nama org bukan ID, status, atau aksi nyata) — bukan tombol palsu/skeleton pemilih.
- Halaman kerja tersusun sebagai **header → strip ringkasan/status (hanya dari data nyata) → grid panel utama + panel pendamping**. DILARANG satu Card teks melayang di tengah layar lebar; konten memakai lebar penuh dengan padding skala bukan `max-w` generik kecuali spec layar memang sempit (form fokus).
- Empty state wajib terstruktur (media ikon, judul, deskripsi kerja, aksi hanya bila nyata) — bukan Card berisi paragraf polos.
- Gerak bermakna saja: hover/active `transition-colors` ~150ms, hormati `prefers-reduced-motion`, tanpa animasi masuk memantul.

### Gate visual (sebelum return — screenshot dinilai, bukan hanya di-curl)

Untuk layar yang disentuh, Dev/Design wajib membuktikan dari screenshot desktop + mobile (atau bukti setara yang dapat diperiksa PM):

1. Hierarki terbaca dalam 2 detik: judul layar → panel utama → detail, sebelum membaca teks.
2. Tidak ada area putih polos dominan tanpa struktur permukaan.
3. Token brand terlihat hidup: aksen utama tidak semuanya abu; tidak ada hex arbitrary/token `--color-custom*` baru di diff.
4. Tipografi disengaja: skala heading/body/caption berbeda nyata, bukan default h1 polos.
5. Token light/dark konsisten bila keduanya ada aktual; dark tidak bocor nilai light.
6. Komposisi bukan lonely-card: header konten bermakna + panel tersusun/grid, empty state terstruktur bila relevan.

Gagal satu poin = temuan desain untuk diperbaiki sebelum PASS, walaupun test/build/curl hijau. Bila binary browser tidak tersedia, nyatakan batas bukti secara eksplisit — DILARANG mengklaim screenshot/PASS visual penuh tanpa bukti itu.

## Shell/navigasi

Ikuti shell aktual `apps/frontend` (verifikasi kode + `ui-standards.md`): navigasi sesuai konvensi terpasang, route aktif dikenali bukan warna saja, item per peran/org disaring dari satu konfigurasi menu (bukan array divergen), mobile tanpa konten tertutup/overflow horizontal. Jangan impor pola shell asing (mis. sidebar primitive kit lain) tanpa spec — deviasi frame terhadap shell aktual dicatat untuk PM, bukan disalin jadi final.

## Sebelum return

- Screenshot/state dicek desktop + mobile untuk layar disentuh terhadap Gate visual di atas; tidak ada hex arbitrary/token terlarang baru di diff; badge status dari komponen bersama.
- Bila shell/navigasi disentuh: buktikan state relevan shell aktual (expanded/collapsed/mobile sesuai yang terpasang), trigger berfungsi, route aktif benar, nav per peran/org benar, konten tidak tertutup/overflow.
