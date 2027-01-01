# Frontend architecture & conventions — `apps/web`

Referensi untuk Vite + React + React Router di `apps/web`. Aturan visual ada di
[`ui-standards.md`](./ui-standards.md); kontrak backend ada di [`backend.md`](./backend.md);
test ada di [`testing.md`](./testing.md).

## Stack & struktur

- Vite 6, React 19, React Router 7, Tailwind 4, TypeScript, **Bun** (`bun test`, `bun run build`).
- Dev port **5174** (`strictPort: true`), proxy `/api` dengan rewrite menghapus prefiks `/api`
  menuju `VITE_API_PROXY_TARGET` (default `http://localhost:3000`); prefix proxy sama untuk `preview`
  di port 4173. Backend memasang route di root (`/auth/*`, `/posts/*`, …), FE selalu memanggil `/api/*`.
- `src/main.tsx`: `createBrowserRouter(routeObjects)` + `RouterProvider` di dalam `AuthProvider`.
- `src/app/routes.tsx`: `routeObjects` murni (`RouteObject[]`) agar dapat diuji tanpa DOM; memuat
  `AppShell`, `ProtectedLayout`, `RouteErrorState`, `NotFoundState`, alias legacy dengan `<Navigate replace>`.
- `src/app/route-map.ts`: peta mekanis **127 halaman** hasil porting (artefak pemetaan, bukan konfigurasi
  route aktif). `src/app/navigation.ts`: `PRODUCT_NAME = 'Penglaris AI'` dan item navigasi.
- `src/pages/*`: satu komponen per layar. `src/components/<domain>/*`: komponen fitur;
  `src/components/ui/*`: primitive dan state bersama hasil migrasi; `src/components/States.tsx`:
  `PageSkeleton`, `EmptyState`, `RouteErrorState`, `NotFoundState`.
- `src/api/*`: satu modul API per resource (mis. `posts.ts`, `integrations.ts`, `ai-suggest.ts`,
  `ai-compliance.ts`). `src/hooks/use-*-queries.ts`: **satu hook React per resource**, tanpa SWR.
- `src/auth/AuthProvider.tsx`: sesi/organisasi aktif; `setActiveOrgHeader` di `src/api/client.ts`
  mengisi header `X-Org-Id` untuk request berikutnya.

## Pola data & transport

`src/api/client.ts` adalah satu jalur transport:

- `API_BASE = '/api'`, selalu `credentials: 'include'` (cookie first-party).
- Mutasi mengirim `x-csrf-token` dari cookie `csrf_token`; `RequestOptions.signal` diteruskan ke
  `fetch` untuk pembatalan (dipakai ghost suggestion).
- Membuka envelope `{ success, data | code + message, requestId }`: `apiRequest<T>` mengembalikan
  `data` atau melempar `ApiError` dengan pesan **peta kerja** dari `mapApiError`;
  `apiFetchEnvelope<T>` menyediakan `{ status, payload }` bila pemanggil perlu memvalidasi bentuk
  `data` sendiri sebelum render.
- **Pesan API mentah, kode error, status upstream, path internal tidak pernah dirender ke UI.**
  Setiap modul memetakan error ke copy bahasa pengguna yang terkunci.
- Satu hook per resource di `src/hooks/` mengelola state `loading`/`empty`/`error`/`sukses` dan
  aksi retry; jangan menaruh logika fetch berulang di komponen.
- Tidak ada `NEXT_PUBLIC_*`, tidak ada `from 'next'`; konfigurasi lingkungan hanya lewat variabel
  Vite yang dibaca `vite.config.ts` (saat ini `VITE_API_PROXY_TARGET`).

## Pola connect publisher (`src/components/channels/`)

- **OAuth2 host-tetap:** registry `OAUTH2_CONNECT_SPECS` / `OAUTH2_PROVIDER_IDS` di
  `src/api/oauth2-connect.ts` hanya `tumblr`, `kick`, `reddit`, `slack`; kartu `OAuth2ConnectCard` /
  `TumblrConnectCard` + callback `OAuth2CallbackPage` / `TumblrCallbackPage`. Jangan menambah
  provider di luar yang benar-benar ada di BE.
- **Instance G2 generik:** `G2InstanceConnectCard` + `G2CallbackPage` melayani keluarga Mastodon
  (`mastodon`, `akkoma`, `friendica`, `gotosocial` lewat `MastodonConnectCard` /
  `MastodonCallbackPage`) dan keluarga Misskey/Sharkey (MiAuth `?session=`).
- **Facebook dua-langkah:** `FacebookConnectCard` + `FacebookCallbackPage` (OAuth `code` + `state`,
  pilihan Page setelah callback, state antara hanya di memori).
- **Direct API-key:** `DirectApiKeyChannelCard` dipakai `DevToChannelCard` dan `HashnodeChannelCard`.
- **Bluesky app-password:** `BlueskyChannelCard` mengirim `POST /api/integrations` dengan token JSON
  `{identifier, password}`; input memakai `useRef` dan nilai kata sandi dikosongkan dari DOM segera
  setelah `takeBlueskyPassword`. Jangan pernah menyimpan kredensial di localStorage/sessionStorage.

## Composer: ghost suggestion & panel compliance

Keduanya dipasang **hanya di rumah buat-post utama** `PostForm` (`mode="create"`) pada `PostsPage`,
bukan di `mode="edit"` (`PostDetailPage`) atau permukaan mengetik lain.

- **Ghost suggestion** (`src/api/ai-suggest.ts`, `src/api/ghost-suggestion.ts`,
  `src/hooks/use-ghost-suggestion.ts`, `src/components/posts/GhostSuggestionPreview.tsx`):
  jeda ~800 ms dan `prefix.trim().length >= 10` sebelum `POST /ai/suggest` dengan `{prefix}` maks
  4000 karakter; satu request aktif (`AbortController` + sequence guard); respons basi diabaikan bila
  konten tidak persis sama snapshot. Pratinjau = teks React redup `aria-hidden`, bukan nilai field,
  bukan storage/log; terima lewat tombol kecil "Terima saran" atau Tab (hanya saat pratinjau tampil)
  menyisipkan di caret. Typing/hapus/Esc/blur membersihkan pratinjau; saran kosong/AI-off/error
  diam total tanpa banner/loading/indikator AI.
- **Panel compliance** (`src/api/ai-compliance.ts`, `src/components/posts/CompliancePanel.tsx`):
  tombol "Periksa kepatuhan" aktif hanya saat konten ter-trim 1..4000 karakter, satu klik = satu
  `POST /ai/compliance` `{content}` persis (server yang trim). `openComplianceData` +
  `normalizeComplianceResult` memvalidasi bentuk `envelope.data` sebelum render; bentuk cacat
  diperlakukan tidak tersedia. Tiga cabang judul: tidak ada pelanggaran (netral),
  **"Perlu ditinjau"** untuk kontradiksi `passed:true` + violations terisi (B-13), dan
  "Ada hal yang perlu diperiksa". Severity diterjemahkan manusiawi (`Tinggi`/`Sedang`/`Rendah`);
  `description` menjadi teks utama, `type` internal tidak dirender. Panel punya tombol tutup dan
  dibersihkan saat konten berubah. `passed` **bukan gerbang publikasi**, saran tidak pernah
  auto-apply. Karena himpunan aktivasi BE masih kosong, endpoint saat ini selalu 502 → panel
  menampilkan jujur "Pemeriksaan AI tidak tersedia saat ini. Coba lagi nanti."
  Tidak ada panggilan otomatis saat mengetik, penyimpanan content/hasil, atau log.

## Batas kemampuan yang jujur

Scope-cut menghilangkan eksekusi studio/designer-render, agent, dan analytics-ingestion. Layar
read-only/katalog (katalog studio, browser stok, daftar template/desain tersimpan) menampilkan data
yang benar-benar ada — jangan menambah tombol/klaim "jalankan", "hasilkan", atau "analisis langsung"
yang tidak didukung backend.

## Gate sebelum selesai

```bash
cd apps/web
bun test          # baseline 438 pass, 0 fail
bun run build     # tsc --noEmit && vite build
grep -rIni '<nama-brand-lama>' src index.html        # 0 sisa brand lama (case-insensitive)
grep -rnE "from ['\"]next(/|['\"])|--color-custom|dangerouslySetInnerHTML" src   # 0
```

Semua copy di layar berbahasa Indonesia pengguna: tanpa ID internal, token, path berkas, kode error,
atau detail upstream. Pertahankan validasi `react-hook-form` dan alur submit composer yang ada.
