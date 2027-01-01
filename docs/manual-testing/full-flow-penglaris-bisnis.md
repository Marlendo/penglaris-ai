# Full-flow Bisnis Penglaris AI — Tutorial Tes Manual (Human)

Tutorial ini adalah gerbang verifikasi akhir refactor Penglaris AI. Ikuti
berurutan dari atas ke bawah di mesin lokal kosong. Setiap langkah punya
**hasil yang diharapkan**; bila berbeda, catat nomor langkah + screenshot +
pesan yang tampil, lalu berhenti di langkah itu dan kabari PM. Perbaikan
akan dilakukan PM dengan mengintip implementasi sebelumnya di riwayat git.

Perkiraan waktu: 45–75 menit (bagian publish live opsional menambah waktu
menyiapkan kredensial channel sendiri).

---

## 0. Prasyarat & lingkungan

Yang dibutuhkan: **Bun** terpasang (`bun --version`), terminal, browser.
Tidak perlu pnpm, Docker, Postgres, atau akun Cloudflare apa pun.

1. Clone/pull repo terbaru, lalu dari root repo jalankan:

   ```bash
   bun install
   bun run build   # harus selesai tanpa error
   bun run test    # harus hijau semua (api + web + db)
   ```

   Bila `bun run test` merah di langkah ini, berhenti — itu temuan pertama.

2. Siapkan dua secret lokal (jangan dipakai di production):

   ```bash
   openssl rand -hex 32   # untuk JWT_SECRET (minimal 32 karakter)
   openssl rand -hex 32   # untuk ENCRYPTION_KEY (tepat 64 karakter hex)
   ```

3. Jalankan backend (terminal 1) dengan env berikut:

   ```bash
   mkdir -p /tmp/penglaris-dev
   export JWT_SECRET="<hasil openssl pertama>"
   export ENCRYPTION_KEY="<hasil openssl kedua>"
   export DB_PATH=/tmp/penglaris-dev/dev.sqlite
   export BILLING_ENABLED=false
   bun run --cwd apps/api dev
   ```

   `BILLING_ENABLED=false` hanya untuk pengujian awal tanpa langganan;
   di Langkah 7 kamu akan menyalakannya untuk membuktikan gerbang billing.
   Backend harus menyala di `http://localhost:3000`.

4. Jalankan frontend (terminal 2):

   ```bash
   bun run --cwd apps/web dev
   ```

   Buka **http://localhost:5174**. Halaman harus termuat dalam keadaan
   Penglaris AI (bukan nama lama).

---

## 1. Akun & organisasi

1. Klik **Masuk**, lalu buat akun baru lewat alur daftar yang tersedia
   (email + sandi buatanmu sendiri, misalnya `tes@penglaris.local`).
2. Setelah masuk, buat organisasi pertama (mis. `Org Tes`). Kamu pemiliknya.
3. Muat ulang halaman (F5).
   - **Diharapkan:** sesi tetap login; org aktif tetap `Org Tes`;
     tidak ada teks mentah berisi ID/token/error teknis di layar.
4. Keluar lalu masuk lagi dengan akun yang sama.
   - **Diharapkan:** login berhasil; org yang sama aktif.

Bila kamu ingin akun demo bawaan: fungsi seed dev ada di
`packages/db/src/seed/dev.ts` (email `dev@penglaris.local`,
sandi `DevSandi123!`, org `Org Demo Penglaris`). Itu **tidak** otomatis
tertanam saat server jalan — pendaftaran manual di atas adalah jalur utama.

## 2. Profil, tim & peran

1. Buka pengaturan profil; ubah nama tampilan lalu simpan.
2. Undang anggota kedua bila alurnya ada (email + peran), atau buat sesi
   browser kedua/penyamaran untuk akun kedua.
3. Ubah peran anggota (mis. editor) lalu kembalikan.
   - **Diharapkan:** perubahan tampil setelah muat ulang; tidak ada pesan
     error teknis; sandi/token tidak pernah tampil di layar mana pun.

## 3. Channel (integrasi)

Skenario tanpa kredensial eksternal asli harus tetap bisa diverifikasi:

1. Buka halaman **Channel**.
   - **Diharapkan:** kartu channel yang didukung tampil (antara lain Tumblr,
     Kick, Reddit, Slack, Mastodon, Misskey, Facebook, Medium, Dev.to,
     Hashnode, Bluesky) dengan tombol/penjelasan sesuai cara
     penghubungannya. Channel hasil scope-cut (Twitch, Telegram, X, TikTok,
     YouTube, Discord, dan lain-lain) **memang tidak ada** — itu disengaja.
2. Hubungkan **Bluesky** dari kartunya: isi handle + app password palsu
   (mis. handle `tes.bsky.social`, kata sandi `salah123`).
   - **Diharapkan:** kartu berubah menjadi "terhubung" dari data server;
     muat ulang halaman — status tetap; app password tidak tampil di mana pun.
     (Kamu baru saja membuat channel lokal nonaktif-fungsional bila kredensial
     palsu; publish ke sana nanti harus gagal jujur, lihat Langkah 5.)
3. Pada kartu **Facebook**, mulailah alur Hubungkan bila konfigurasi
   aplikasinya ada; tanpa konfigurasi, halaman harus menjelaskan dengan
   jujur apa yang kurang — bukan halaman error kosong.
4. Pada kartu direct (Dev.to/Hashnode/Medium), pastikan **tidak ada tombol
   OAuth yang bohong**: alurnya lewat formulir tambah channel existing.

## 4. Buat postingan & kalender

1. Di **Postingan**, buat postingan baru: isi konten teks, pilih channel
   dari Langkah 3, simpan sebagai **Draft**.
   - **Diharapkan:** postingan muncul di daftar dan di detailnya; konten
     persis seperti yang kamu ketik.
2. Ubah status menjadi terjadwal dengan tanggal 1 jam dari sekarang.
3. Buka **Kalender**.
   - **Diharapkan:** postingan tampil pada tanggal/jam yang benar.
4. Edit postingan (ubah teks), simpan, muat ulang.
   - **Diharapkan:** perubahan tersimpan; versi lama tidak muncul lagi.

## 5. Publish & bukti hasil

Tanpa kredensial eksternal asli, publish **harus gagal dengan jujur**:

1. Buat postingan "terbitkan sekarang" ke channel Bluesky palsu dari
   Langkah 3, lalu tunggu status akhirnya.
   - **Diharapkan:** status berakhir **Gagal/Error** dengan penjelasan
     manusiawi. Bukan "berhasil" palsu, bukan URL karangan.
2. (Opsional, bila kamu punya kredensial sendiri) Hubungkan Dev.to atau
   Tumblr milikmu yang sungguhan, buat artikel/posting teks, terbitkan.
   - **Diharapkan bila kredensial benar:** status menjadi **Published**
     dan tautan hasil mengarah ke artikel/posting asli di Dev.to/Tumblr.
   - Bila kredensialmu ditolak provider: status Error yang jujur juga
     merupakan hasil yang benar untuk langkah ini.

## 6. Media

1. Unggah satu gambar ke **Media**.
   - **Diharapkan:** muncul di daftar; klik untuk melihat; unduh dan
     pastikan isinya sama persis dengan file asli.
2. Buka **Stok** (Unsplash/Pexels/Pixabay/GIPHY/Jamendo/Iconify).
   - **Diharapkan:** bila kunci stok platform tidak terkonfigurasi, halaman
     menjelaskan jujur bahwa pencarian stok belum aktif — bukan formulir
     yang berputar selamanya.
3. Buka katalog **AI Designer / studio**.
   - **Diharapkan:** daftar 34 studio tampil sebagai katalog baca;
     **memang tidak ada tombol generate** (eksekusi studio dipotong permanen).

## 7. Gerbang billing & hak akses (BILLING_ENABLED)

1. Matikan backend, jalankan lagi dengan `BILLING_ENABLED=true` (tanpa env
   lain berubah), lalu muat ulang frontend dan ulangi aksi berbayar yang
   mudah, misalnya buat **Brand** baru di Brands atau unggah media besar.
   - **Diharapkan:** ditolak dengan pesan upgrade/langganan yang manusiawi
     (kode setara 402), bukan error server mentah. Aksi gratis yang sudah
     terhubung (melihat daftar) tetap bisa.
2. Jalankan lagi dengan `BILLING_ENABLED=false` untuk sisa langkah.

## 8. AI di composer (suggest & compliance)

1. Tanpa konfigurasi AI apa pun, ketik ≥10 karakter di composer buat
   postingan, jeda sebentar.
   - **Diharapkan:** tidak ada gangguan, tidak ada banner error.
     (AI memang mati total tanpa provider aktif — ini benar.)
2. Klik **Periksa kepatuhan** di composer.
   - **Diharapkan:** muncul pesan "Pemeriksaan AI tidak tersedia saat ini.
     Coba lagi nanti." Panel ini **selalu** tidak tersedia untuk semua org
     saat ini (aktivasi live belum dibuka) — itu perilaku yang disengaja,
     bukan kerusakan.
3. (Opsional, bila kamu punya API key provider pilot — apertus/kimi/zai/
   nvidia/demonroute) Sambungkan di pengaturan AI (BYOK), jadikan provider
   aktif, lalu ketik di composer: saran melayang redup boleh muncul;
   **Tab** atau tombol "Terima saran" menyisipkan hanya bila teks belum
   berubah sejak saran dibuat. Mengubah teks menghapus saran.

## 9. Webhook keluar (receiver lokal)

1. Jalankan receiver kecil di terminal 3:

   ```bash
   bun -e "Bun.serve({port:3999, fetch(req){req.text().then(t=>console.log(req.method, JSON.stringify(Object.fromEntries(req.headers)), t)); return new Response('ok')}})"
   ```

2. Di **Webhooks**, buat webhook ke `http://127.0.0.1:3999/tes` untuk event
   postingan, simpan, lalu gunakan **test ping** pada webhook itu.
   - **Diharapkan:** receiver menerima POST berisi header
     `x-penglaris-signature` dan body JSON event; UI menampilkan status
     terkirim. (Receiver lokal loopback hanya boleh di lingkungan dev lokalmu.)
3. Hapus webhook tersebut sesudah tes.

## 10. Kampanye, Brands, Prompts, API keys

1. **Kampanye:** buat satu kampanye, muat ulang.
   - **Diharapkan:** tersimpan dan tampil.
2. **Brands:** buka halaman Brands; pada paket awal tanpa kuota, membuat
   brand harus ditolak jujur, bukan crash.
3. **Prompt templates/library:** buat satu template dari UI, simpan, muat ulang.
   - **Diharapkan:** tersimpan per organisasi; template sistem (bila ada)
     tidak bisa diedit/dihapus.
4. **API Keys:** buat satu key, salin sekali saat ditampilkan, lalu cabut.
   - **Diharapkan:** nilai lengkap key hanya tampil sekali saat dibuat;
     sesudah dicabut tidak bisa dipakai.

## 11. Notifikasi, komentar, analytics, desain

1. Picu satu notifikasi alami bila memungkinkan (mis. publish gagal dari
   Langkah 5) lalu buka panel notifikasi.
   - **Diharapkan:** muncul sebagai notifikasi terbaca manusiawi.
2. **Komentar internal:** buat komentar pada satu postingan.
   - **Diharapkan:** tampil di utas postingan; kotak masuk komentar
     menunjukkan yang belum dibaca berkurang setelah dibuka.
3. **Replies sosial:** buka halamannya.
   - **Diharapkan:** daftar kosong yang rapi (belum ada sync eksternal);
     tidak ada tombol balas/sinkron palsu.
4. **Analytics:** buka ringkasannya.
   - **Diharapkan:** keadaan kosong yang jujur (ingestion memang dipotong);
     bukan angka karangan.
5. **Designer:** buka daftar desain dan panel batches.
   - **Diharapkan:** daftar/katalog tampil bila ada data; tidak ada tombol
     render/export yang menjanjikan proses yang tidak ada.

## 12. Pengaturan lanjutan & ekspor

1. **Defaults model/media:** ubah satu slot lalu kembalikan; muat ulang.
   - **Diharapkan:** tersimpan; tanpa AI aktif halaman menjelaskan jujur.
2. **Data org:** buka riwayat export/portability.
   - **Diharapkan:** daftar riwayat tampil (kosong tidak apa-apa);
     tidak ada tombol buat arsip/unduh/hapus akun — memang dipotong
     permanen demi keamanan.
3. **Aplikasi terhubung:** cabut satu izin (feeds) bila ada.
   - **Diharapkan:** status berubah sesudah muat ulang; token tidak tampil.

## 13. Penutup & lembar verdict

1. Matikan backend + frontend (Ctrl+C). Jalankan dari root repo:

   ```bash
   bun run build
   bun run test
   ```

   - **Diharapkan:** build sukses; test hijau (api 344, web 438, db 8 pada
     hitungan terakhir — berubahnya angka karena test baru tidak apa-apa,
     yang penting 0 gagal).
2. Isi verdict di bawah lalu kirim ke PM beserta catatan langkah yang gagal
   (nomor langkah + screenshot + pesan yang tampil). Bila ada issue, PM akan
   memperbaiki dengan mengintip implementasi sebelumnya dari riwayat git.

### Lembar verdict

| Bagian | Hasil (PASS/FAIL) | Catatan |
|---|---|---|
| 0 Setup mesin | | |
| 1 Akun & organisasi | | |
| 2 Profil, tim & peran | | |
| 3 Channel | | |
| 4 Postingan & kalender | | |
| 5 Publish & bukti | | |
| 6 Media & katalog | | |
| 7 Gerbang billing | | |
| 8 AI composer | | |
| 9 Webhook | | |
| 10 Kampanye/Brands/Prompt/API keys | | |
| 11 Notifikasi/komentar/replies/analytics | | |
| 12 Pengaturan & ekspor | | |
| 13 Build/test penutup | | |

**Verdict akhir full-flow: PASS / FAIL** (lingkari salah satu)

Catatan tambahan untuk PM:

-
