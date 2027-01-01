# Standar UI — `apps/web`

Standar visual untuk seluruh permukaan Penglaris AI. Berlaku bersama
[`frontend.md`](./frontend.md) (struktur & transport) dan [`testing.md`](./testing.md) (gate).

## Prinsip yang tetap berlaku

1. **Primitive milik sendiri lebih dulu.** Pakai `Button`/`Input`/`Select`/`Textarea`/`Checkbox`
   dari `src/components/ui/form/*`, `LinkButton`/`Badge` dari `src/components/ui/button.tsx`,
   state dari `src/components/States.tsx`, dan `Toaster` dari `src/components/ui/toaster.tsx`.
   Cek komponen existing sebelum membuat baru; **dilarang menambah library/kit UI baru**.
2. **Empat state eksplisit untuk setiap layar/query:** `PageSkeleton` (muat), `EmptyState` dengan
   aksi lanjut nyata (kosong), pesan manusiawi + aksi retry (gagal), dan tampilan sukses. Error
   per field diletakkan dekat field dengan label terlihat (pola `react-hook-form` di `PostForm`).
3. **Teks React murni untuk konten dari API.** `dangerouslySetInnerHTML` = 0 di `src`; jangan
   pernah merender HTML/URL mentah dari backend atau model. Pratinjau saran memakai teks biasa
   `aria-hidden`, bukan HTML suntikan.
4. **Token semantik satu sumber.** `src/styles.css` mendefinisikan `--surface-*`, `--line-*`,
   `--ink-*`, `--brand-*`, `--positive-*`, `--danger-*`, `--shadow-panel` untuk `.light`/`.dark`,
   lalu memetakannya ke kelas Tailwind 4 melalui `@theme inline` (`bg-panel`, `text-ink-muted`,
   `border-line-soft`, `bg-brand`, …). **Tanpa `--color-custom*`**, tanpa hex arbitrary untuk
   warna UI, tanpa palet baru per komponen. Elevasi memakai `shadow-panel`, bukan bayangan ad-hoc.
5. **Aksesibilitas dasar:** tombol punya `type` eksplisit, label terlihat, `disabled` + alasan
   halus (`title`/`aria-describedby`) bila ada batas, `aria-label` pada region status, fokus
   terlihat (`focus-visible:outline-brand`), dan target sentuh minimal `min-h-11`.

## Copy bahasa pengguna

- Semua teks layar berbahasa Indonesia yang jelas dan jujur; **0 ID internal, token, path berkas,
  kode error, status upstream, atau nama provider internal yang membingungkan** di permukaan UI.
- Error API dipetakan di modul `src/api/*` ke pesan kerja sebelum sampai ke komponen; komponen
  tidak pernah menampilkan `err.message` mentah.
- Hindari klaim mutlak/jaminan: judul hasil compliance "Tidak ditemukan pelanggaran" (netral),
  kontradiksi `passed:true` + violations → "Perlu ditinjau". Ketika aktivasi AI kosong, tampilkan
  "Pemeriksaan AI tidak tersedia saat ini. Coba lagi nanti." — bukan hasil palsu.
- Untuk fitur yang tidak dieksekusi (studio/designer-render, agent, analytics-ingestion), tampilkan
  katalog/read-only seadanya tanpa tombol atau klaim yang menyesatkan.

## Batasan yang dihapus dari stack lawas

Tidak ada Next.js (`next/*`, `next/font`, App Router), tidak ada Mantine, tidak ada SWR/`useFetch`,
tidak ada `useModals()`, tidak ada `NEXT_PUBLIC_*`. Modal/overlay dibuat dengan elemen semantik
atau `Toaster` existing; data diambil lewat modul `src/api/*` + satu hook per resource.

## Gate visual & kode

```bash
cd apps/web
bun test && bun run build
grep -rIni '<nama-brand-lama>' src index.html       # 0 sisa brand lama (case-insensitive)
grep -rnE "from ['\"]next(/|['\"])|--color-custom|dangerouslySetInnerHTML" src   # 0
```

Periksa hierarki (judul → subjudul → isi), konsistensi token terang/gelap, keberadaan keempat
state, dan kerapian desktop + mobile pada layar yang disentuh sebelum menyelesaikan tugas.
