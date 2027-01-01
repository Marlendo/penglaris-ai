# Security Review 0001 — `safeFetch` Bun (`apps/api/src/lib/safe-fetch.ts`)

- **Nomor / domain:** 0001 / outbound HTTP SSRF (fondasi webhook delivery 4q)
- **Status:** READ-ONLY review. Tidak ada kode produk diubah. Satu-satunya tulisan review ini.
- **Commit ditinjau:** `d477ba3d` — `safeFetch` + perubahan `webhook-url.ts` + test (92 pass menurut pemanggil; reviewer menjalankan ulang `bun test apps/api/src/safe-fetch.test.ts` → **9 pass, 0 fail**, Bun 1.4.5, semua network terinjeksi/mock).
- **File dibaca penuh:** `apps/api/src/lib/safe-fetch.ts`, `apps/api/src/lib/webhook-url.ts`, `apps/api/src/safe-fetch.test.ts`; pembanding `libraries/nestjs-libraries/src/dtos/webhooks/{safe.fetch.ts,ssrf.safe.dispatcher.ts,webhook.url.validator.ts}` + spec legacy; `agents/security.md` § Outbound HTTP; pemakai `webhook-url` baru di `apps/api/src/services/{webhook-service,autopost-service}.ts`; status pemasangan di `apps/api/src/routes/webhooks.ts:75` (test-ping/send memang belum dipasang).
- **Probe reviewer (lokal, tanpa network eksternal, tanpa server dev):** (1) impor `webhook-url.ts` di Bun untuk klasifikasi IP & cache CIDR; (2) `safeFetch` dengan `fetchImpl`/`resolveImpl` terinjeksi untuk redirect POST, abort-mid-body, dan CIDR malformed; (3) cek primitif Bun 1.4.5 (`AbortSignal.any/timeout`, konstruktor `Response` 204, normalisasi URL WHATWG). Semua hasil probe dikutip inline sebagai bukti; teksnya tidak memuat secret apa pun.

## Ringkasan verdict

**TIDAK BOLEH dipakai webhook delivery 4q dalam bentuk opsi (a) saat ini.**

Library ini boleh naik status menjadi **"boleh dengan syarat"** hanya bila **S1** (salah satu dari tiga jalur kompensasi TOCTOU yang terverifikasi, § Verdict) **dan S2–S6** lulus sebelum 4q dipasang ke route mana pun. Syarat S1 adalah gate yang **hari ini belum terpenuhi**, jadi keputusan kunci untuk PM hari ini adalah **belum boleh**, bukan "boleh jalan lalu diperbaiki nanti".

Alasan inti: use-case 4q persis adalah jalur yang oleh legacy Postmill sudah ditutup dengan DNS pinning (GHSA yang disebut di `ssrf.safe.dispatcher.ts:11`). Opsi (a) membuka kembali jalur itu secara sadar (`safe-fetch.ts:5-11` mengakuinya). Untuk URL yang dikontrol tenant dan delivery yang bisa dipicu berulang (test-ping/retry event), residu ini bukan teoretis. Di luar itu ada 3 temuan P1 lain yang terbukti lewat probe lokal dan semuanya murah diperbaiki di library sebelum 4q.

## Yang terverifikasi baik (bukan temuan)

Supaya PM tidak membongkar yang sudah benar:

1. **Re-validasi per hop terbukti dari kode, bukan laporan.** Loop `safe-fetch.ts:224-231` menjalankan `assertSafeUrlShape` **dan** `assertResolvedSafe` (DNS `all`) di awal **setiap** iterasi, sebelum `fetchImpl(... redirect:'manual')` di `:243-247`. Redirect ke IP privat literal **dan** redirect ke hostname yang DNS-nya berubah ke privat dibuktikan test `safe-fetch.test.ts:100-136`. Batas: `hop <= MAX_REDIRECTS` (`:224`) = maks. 6 request / 5 redirect yang diikuti; test `:138-154` membuktikan `MAX_REDIRECTS+1` panggilan.
2. **DNS checker fail-closed.** Resolver reject (`safe-fetch.ts:144-145`), hasil kosong (`:147`), record tanpa `address`, dan **satu record privat di antara banyak yang publik** (`:148-151`, test `:68-89`) semuanya `BLOCKED_URL`. Address tak dikenal/format aneh juga terblokir karena `isBlockedIp` mengembalikan `true` untuk non-IP (`webhook-url.ts:116`).
3. **Timeout adalah deadline total, bukan per-hop.** Satu `signal` dibuat sekali sebelum loop (`safe-fetch.ts:215-217`) dan dipakai semua hop + pembacaan body (`:245`, `:272`); paritas dengan legacy (`safe.fetch.ts:120-132`). `AbortSignal.any`/`AbortSignal.timeout` tersedia dan berfungsi di Bun 1.4.5 (probe reviewer). Timer dari `AbortSignal.timeout` memang tidak bisa di-clear (keterbatasan API, sama di legacy) — ia kedaluwarsa sendiri ≤ `timeoutMs`, bukan leak permanen; listener abort di `readBounded` dilepas di `finally` (`:185-187`).
4. **`SafeFetchError` pada jalur utama memang generik.** Tidak ada `cause` yang ditempel (konstruktor `:39-47` hanya `code`+`message`), dan jalur fetch menangkap `err` lalu hanya membaca `err.name` (`:248-254`) — pesan/`cause` upstream dibuang. Test `:63` membuktikan pesan `BLOCKED_URL` tidak memuat IP/host. (Pengecualian jalur mentah: temuan P2-5.)
5. **Normalisasi IPv6-mapped hex adalah perbaikan nyata atas legacy.** `mappedIpv4` (`webhook-url.ts:53-64`) menangani `::ffff:7f00:1` (bentuk hasil normalisasi WHATWG, probe: `new URL('https://[::ffff:127.0.0.1]/').hostname === '[::ffff:7f00:1]'`); probe reviewer: `isBlockedIp('::ffff:7f00:1') === true`. Legacy yang dotted-only (`webhook.url.validator.ts:139-142`) meloloskan bentuk hex ini — celah itu tertutup di porting.
6. **Parser WHATWG menutup trik bentuk host klasik**, karena pengecekan memakai `parsed.hostname`, bukan string mentah: probe reviewer `https://0x7f000001/` dan `https://0177.0.0.1/` dinormalisasi menjadi `127.0.0.1` dan **ditolak**; kredensial inline/`@` ditolak di `webhook-url.ts:148-150`; port di luar rentang membuat `new URL` throw → bentuk ditolak.
7. **Header kredensial inti di-strip lintas origin** (`x-api-key` terbukti test `:240-260`; perbandingan dilakukan terhadap origin **awal**, jadi setelah strip tidak bisa "pulang" membawa kredensial lagi). Celah daftar header-nya ada di P1-2/P2-7.

---

## Temuan P1 (blocker rekomendasi sebelum 4q dipasang)

### P1-1 — TOCTOU / DNS-rebinding opsi (a) + `ipFamily` hanya menyaring cek, bukan koneksi

- **Lokasi:** `apps/api/src/lib/safe-fetch.ts:5-11` (pengakuan), `:138-151` (cek DNS), `:243-247` (fetch memakai string URL asli → Bun resolve ulang). Pembanding legacy: `ssrf.safe.dispatcher.ts:18-47` (resolve+cek **di dalam connect**, semua alamat terpin).
- **Skenario eksploitasi konkret:** Tenant (anggota org yang punya izin `webhooks:create`, route sudah di-gate itu di `apps/api/src/routes/webhooks.ts:50`) menyimpan URL webhook `https://hooks.tenant.example/hook` dengan authoritative DNS yang dikontrol tenant, TTL 0–1 detik. Pada delivery: (1) checker `dnsLookup(all)` menerima jawaban publik; (2) sesaat kemudian resolver Bun di dalam `fetch` menerima jawaban **privat** (`169.254.169.254`, `10/172.16/192.168`, `127.0.0.1`, atau alamat internal lain). Penyerang tidak perlu menang balapan waktu — DNS per-query-flip menjawab berdasarkan urutan/sumber query, dan delivery bisa dipicu ulang (test-ping, retry event) sampai kena. Ini persis kelas GHSA yang legacy tutup dengan pinning.
- **Nuansa dampak yang jujur (jangan dibaca sebagai "aman"):** fetch awal wajib HTTPS dengan verifikasi sertifikat atas nama hostname, jadi rebinding ke IP privat pada umumnya mentok di handshake TLS (sertifikat privat tidak valid untuk hostname penyerang) — metadata cloud HTTP polos & layanan internal bersertifikat nama lain **tidak** terbaca responsnya. Yang tetap terbuka: koneksi TCP + ClientHello ke IP/port privat (oracle port-scan dari jenis error/timing), target privat yang memang menyajikan sertifikat valid untuk nama itu (split-horizon DNS korporat, wildcard di host yang sama, atau layanan instance sendiri yang terjangkau via IP publiknya), dan seluruh permukaan bila 4q keliru meneruskan `allowLoopbackHttp` untuk URL tenant. Atenuasi TLS mengurangi, **tidak menutup**.
- **Varian `ipFamily` (lebih buruk dari sekadar TOCTOU):** bila pemanggil meminta `ipFamily: 4`, checker hanya *melihat* record A (`safe-fetch.ts:140-142`) dan memblokir bila ada yang privat **di dalam keluarga itu** (`:150`). Bun fetch tidak terikat keluarga apa pun — nama yang punya A publik + AAAA privat **lolos cek keluarga-4** dan koneksinya bebas memilih AAAA privat. Legacy menutup ini karena lookup connect-time dispatcher difilter keluarga yang sama (`ssrf.safe.dispatcher.ts:29-31`).
- **Mitigasi murah yang TIDAK cukup (eksplisit, supaya tidak dikunci sebagai kompromi):**
  - *Re-resolve sesaat sebelum fetch* — sudah terjadi (`:231` berdekatan `:243`); flip-per-query mengalahkannya tanpa perlu balapan.
  - *Resolve dua kali lalu bandingkan* — DNS penyerang dapat menjawab publik untuk N query pertama dari resolver yang sama, lalu privat. Paling banter menangkap penyerang amatir.
  - *TTL paksa dari sisi kita* — kita tidak bisa memaksa TTL authoritative eksternal; cache lokal bersama pun tidak menolong karena jalur fetch Bun tidak terbukti memakai hasil cache checker.
  - *Peringatan deployment/doc saja* — nol efek teknis pada jalur eksploitasi.
- **Rekomendasi (pilih salah satu sebagai gate S1, buktinya terukur di § Verdict):**
  - **(a) Spike undici Agent pinning di Bun — wajib dievaluasi dulu.** Fakta probe reviewer: `undici` terimpor dan `Agent` custom-lookup **dapat dikonstruksi** di Bun 1.4.5 tanpa error; tetapi `apps/api/package.json:12-18` belum memuat dependensi undici dan tidak ada bukti di tree bahwa `undici.fetch` + Agent berfungsi end-to-end di Bun (TLS SNI, keep-alive, `redirect:'manual'`). Spike harus membuktikan dengan server lokal: lookup connect-time hanya menerima alamat yang lolos `isBlockedIp`, resolver flip kedua ditolak, HTTPS dengan sertifikat nama host lolos, redirect manual tetap jalan. Bila lulus, jalur ini menutup TOCTOU **dan** `ipFamily` sekaligus (paritas legacy).
  - **(b) IP-pin koneksi manual via `tls.connect`** ke IP yang sudah dicek + `servername` hostname. Kuat secara teknis, tapi berarti menulis ulang framing HTTP (chunked, gzip, ALPN) — upaya besar; hanya bila (a) gagal.
  - **(c) Kompensasi jaringan di target deploy:** worker delivery tanpa route ke RFC1918/link-local/ULA dan dengan egress yang memblokir metadata `169.254.169.254/32` (mis. nftables OUTPUT default-deny ke rentang privat + IMDSv2 hop-limit 1). Firewall melihat IP tujuan **saat SYN**, sehingga rebinding tidak punya celah — ini menutup TOCTOU tanpa pinning aplikasi, tetapi hanya masuk akal untuk deployment multi-tenant terpusat; self-hosted di LAN (alasan `SSRF_ALLOWED_PRIVATE_CIDRS` ada) tidak bisa mengklaim (c).

### P1-2 — Redirect mengikuti semua method; body POST dan header tanda tangan ikut lintas origin

- **Lokasi:** `apps/api/src/lib/safe-fetch.ts:256-267`. Begitu status 300–399 dengan `Location`, `currentInit` hanya diubah untuk header kredensial (`:264-266`); `method` dan `body` diteruskan apa adanya ke hop berikutnya (`:233-247`). Berkaca legacy (`safe.fetch.ts:170-184` identik) — paritas legacy **bukan** justifikasi untuk webhook POST. Probe reviewer (fetch terinjeksi): POST pertama dijawab `302` ke origin lain → hop kedua tetap `{"method":"POST","body":"<payload>","headers":{"x-postmill-signature":"…","proxy-authorization":"…"}}`; hanya `x-api-key` yang ter-strip.
- **Skenario:** Endpoint tenant menjawab 302/307 ke host publik ketiga `https://pengumpul.example/hook`. Webhook payload (isi post/komentar/analytics org) terkirim verbatim ke sana, lengkap dengan header tanda tangan delivery (skema legacy menandatangani body mentah saja, `safe.fetch.ts` legacy `:86-94`) — cukup untuk replay meyakinkan ke penerima asli. Sekaligus POST yang seharusnya menurut spesifikasi fetch berubah jadi GET pada 301/302/303 tetap POST, jadi penyerang bisa menembakkan payload tersebut ke endpoint state-changing pihak ketiga seolah permintaan sah.
- **Rekomendasi (kebijakan redirect untuk webhook, bukan default library):** 4q **tidak mengikuti redirect untuk POST webhook** (3xx = delivery gagal/retriable), atau bila product menuntutnya: hanya 307/308 same-origin yang diikuti dengan body; 301/302/303 dikonversi GET tanpa body (buang header `content-*` dan tanda tangan); lintas origin selalu strip juga `proxy-authorization` dan header `*signature*` (lihat P2-7). Tambahkan opsi eksplisit di library (mis. `redirectPolicy`) dengan default aman untuk caller webhook — jangan mewarisi default legacy yang dibuat untuk GET artifact provider.
- **Catatan turunan:** body berupa stream yang sudah terkonsumsi pada hop pertama akan dipakai ulang kosong/error pada hop redirect. Untuk 4q pakai body string (syarat kompatibel dengan kebijakan di atas).

### P1-3 — Abort/timeout di tengah body mengembalikan body terpotong sebagai sukses HTTP 200

- **Lokasi:** `apps/api/src/lib/safe-fetch.ts:165-187` (`readBounded`). Listener abort hanya me-`reader.cancel()` (`:166-168`); `reader.read()` yang ter-pending lalu selesai dengan `{done:true}`; loop `break` **tanpa** memeriksa ulang `signal.aborted` sebelum `return result` (`:188-194`). Probe reviewer (stream terinjeksi, abort saat jeda antar-chunk): `safeFetch` **resolve** dengan status 200 dan body `"PARTIAL-"` — persis kegagalan ini.
- **Dampak:** Deadline total tidak ditegakkan pada fase body untuk penyerang slow-drip (kirim parsial lalu stall): delivery tercatat berhasil dengan body terpotong. Untuk consumer yang mem-parse body (JSON provider/artifacts) ini korupsi senyap; untuk webhook minimal status-sukses palsu & retry logic hilang. Ini juga membuat klaim "cap + timeout streaming" di header library tidak sepenuhnya benar.
- **Rekomendasi:** setelah loop di `readBounded`, `if (signal?.aborted) throw timeoutError();` sebelum menyusun hasil; bungkus juga rejection `reader.read()`/`arrayBuffer()` menjadi `SafeFetchError` (P2-5). Tambah test abort-mid-stream (case yang reviewer pakai) — test saat ini (`safe-fetch.test.ts:190-221`) hanya menguji abort **sebelum** fetch, bukan di tengah body.

### P1-4 — Parsing `SSRF_ALLOWED_PRIVATE_CIDRS`: cache teracuni (fail-open) dan prefix kosong menjadi `/0`

- **Lokasi:** `apps/api/src/lib/webhook-url.ts:9-49`.
- **(a) Fail-open setelah error pertama.** `cachedKey = raw` dieksekusi di `:12` **sebelum** parsing; bila parsing throw (`:45-47`), `cachedList` menahan nilai lama. Panggilan berikutnya dengan raw yang sama persis mengenai cache (`:11`) dan mengembalikan list **lama** tanpa error. Urutan ter-probe reviewer dengan impor modul yang sama:
  1. env valid `10.0.0.0/8` → `isBlockedIp('10.1.2.3') === false` (ter-allowlist);
  2. env diganti `bukan-ip/32` → panggilan pertama **throw** `SSRF_ALLOWED_PRIVATE_CIDRS tidak valid…`;
  3. panggilan kedua dengan env malformed yang sama → `isBlockedIp('10.1.2.3') === false` — **allowlist lama tetap hidup**. Lewat `safeFetch` hostname probe reviewer bahkan sampai `RESOLVED` pada panggilan kedua (panggilan pertama lolos sebagai `Error` mentah berisi entri env, lihat P2-5). Rotasi env ke nilai valid bekerja normal (kunci cache adalah string raw dan dibaca ulang tiap panggilan, `:10-11`) — jadi cacatnya spesifik: *satu* error konfigurasi pertama diikuti perilaku diam-diam berbeda selamanya di proses itu.
- **(b) `10.0.0.0/` (slash tanpa angka) menjadi allowlist semua IPv4.** `Number('') === 0` (`:34`) lolos validasi rentang, lalu `addSubnet(addr, 0)`. Probe: dengan env itu, `isBlockedIp('192.168.1.1') === false` — artinya metadata `169.254.169.254` pun ter-allowlist oleh satu typo pengetikan. Entri `10.0.0.0/8/extra` juga diterima diam-diam sebagai `/8` (destruktur `split('/')` membuang sisanya, `:22`).
- **Dampak:** ini permukaan konfigurasi operator, bukan input tenant — tetapi akibatnya fail-open menyeluruh pada kontrol SSRF yang paling sensitif, dan senyap setelah panggilan pertama. Di jalur request, throw mentah pertama juga menolak **semua** outbound (termasuk IP publik, karena `isBlockedIp` memeriksa allowlist lebih dulu di `:108`) — fail-closed yang berisik-sekali-lalu-diam, pola terburuk untuk operabilitas.
- **Rekomendasi:** (i) hanya set `cachedKey` **setelah** parse sukses (atau jangan cache kegagalan — throw ulang konsisten); (ii) validasi prefix dengan regex digit murni dan tolak entri ber-`/` lebih dari satu; (iii) validasi env **fail-fast saat startup** modul delivery (operator tahu dalam hitungan detik, bukan pada webhook pertama) — dan di dalam `safeFetch`, error konfigurasi harus menjadi `BLOCKED_URL` generik secara konsisten, bukan `Error` mentah. Test wajib: urutan valid→malformed→malformed, `10.0.0.0/`, `10.0.0.0/8/extra`, `fd00::/129` (sudah ada semangatnya di legacy spec).

### P1-5 — Regresi validasi bentuk: `host.docker.internal` (dan `localhost.`) kini diterima saat pembuatan URL

- **Lokasi:** `apps/api/src/lib/webhook-url.ts:144-154`. Nama `host.docker.internal` masuk daftar `loopback` (`:145`) hanya untuk menentukan izin HTTP; penolakan nama (`:152-154`) hanya menyebut `localhost`. `https://host.docker.internal:2376/x` **lolos** shape-check (probe reviewer: **ACCEPTED**), padahal implementasi Bun sebelum commit `d477ba3d` menolak nama ini secara eksplisit, dan validator legacy menolaknya lewat DNS (di Docker nama ini ter-resolve ke gateway privat melalui `/etc/hosts`).
- **Pemakai terdampak:** `assertSafePublicHttpsUrl` dipakai saat pembuatan di `apps/api/src/services/webhook-service.ts:138,159` dan `apps/api/src/services/autopost-service.ts:39-41` — jadi URL semacam itu kini bisa **tersimpan** sebagai webhook/autopost.
- **Penilaian jujur:** ini bukan SSRF langsung pada 4q *selama* 4q memakai `safeFetch` — DNS checker akan menyelesaikan nama itu ke alamat privat (di dalam Docker) atau NXDOMAIN (di luar Docker) dan memblokir di delivery. Jadi ini regresi defense-in-depth + perilaku pembuatan yang berubah senyap dari pre-port, bukan bypass mandiri. Karena perbaikannya murah, reviewer memasukkannya ke daftar syarat sebelum 4q (S6) dan mengklasifikasikannya **P1 sebagai regresi kontrak validasi** — bila PM menilai backstop delivery cukup, kelasnya boleh diturunkan ke P2, tetapi perbaikannya tetap satu baris: tolak `host.docker.internal` sebagai nama apa pun bentuknya (dan normalkan trailing dot: `localhost.` juga ter-probe **ACCEPTED** saat ini; pertimbangkan juga sufiks `.localhost` yang oleh resolver sistem/glibc dipetakan ke loopback).

---

## Temuan P2 (hardening/saran; tercatat boleh jalan bila bukan syarat eksplisit di § Verdict)

### P2-1 — Fase DNS tidak terikat deadline sama sekali

- **Lokasi:** `apps/api/src/lib/safe-fetch.ts:138-146,231`. Sinyal timeout dibuat di muka (`:217`), tetapi `dnsLookup` tidak menerima sinyal apa pun dan `assertResolvedSafe` di-`await` tanpa balapan terhadap deadline. Nama yang authoritative DNS-nya sengaja lambat (tenant mengontrolnya) menahan slot worker selama timeout resolver sistem per hop (dikalikan sampai 6 hop redirect), jauh melampaui `timeoutMs` yang dijanjikan. Sama seperti legacy, tetapi kontrak library baru mengklaim budget timeout — buat kontraknya benar: balapkan lookup dengan sinyal (`Promise.race`; getaddrinfo di threadpool memang tidak bisa dibatalkan, tapi pemanggil dibebaskan tepat waktu). Test: resolver yang tidak pernah resolve + sinyal timeout → `TIMEOUT` dalam batas.

### P2-2 — Cap ukuran: jalur streaming benar, tiga kebocoran kecil di sekitarnya

- **Lokasi:** `apps/api/src/lib/safe-fetch.ts:154-195,256-277`.
- **Yang benar:** jalur utama membaca per-chunk dan membatalkan reader begitu total terlampaui (`:178-182`); test membuktikan `cancel()` sumber terpanggil (`safe-fetch.test.ts:156-177`). Body tanpa `Content-Length` (chunked) **tidak bisa** mengakali cap — precheck `Number(null)===0` lolos, tetapi penghitung aktual per-chunk tetap menangkapnya; `Content-Length` palsu-kecil pun tertangkap penghitung yang sama. Depresi transparan oleh Bun ikut terhitung di level stream, jadi cap adalah batas atas byte hasil dekompresi.
- **Kebocoran:** (i) jalur fallback tanpa `getReader()` mem-buffer seluruh body via `arrayBuffer()` **sebelum** memeriksa ukuran (`:160-164`) — pada `Response` fetch asli Bun selalu ada reader jadi jalur ini hanya menyangkut `fetchImpl` kustom, tetapi kontrak deps bersifat publik; lebih aman jadikan tanpa-reader → `UPSTREAM_ERROR`. (ii) Lemparan `content-length` berlebih (`:270-271`) dan `continue` redirect (`:256-267`) sama-sama **tidak meng-cancel body respons** — koneksi menggantung sampai GC/timeout sinyal; pada server tenant yang membalas redirect berantai + body besar berulang, ini pengurasan koneksi. (iii) Memori nyata per request ≈ chunks yang ditahan + salinan final di `:188-193` ≈ **2× `maxBytes`** ditambah satu chunk dari sumber yang ukurannya ditentukan `fetchImpl` — pada default 10 MiB dapat diterima, tetapi sebutkan apa adanya di komentar kontrak, dan jangan menaikkan cap tanpa menghitung konkurensi worker 4q.

### P2-3 — Klasifikasi rentang IP IPv6 (dan dokumentasi IPv4) belum lengkap

- **Lokasi:** `apps/api/src/lib/webhook-url.ts:98-105` (`isBlockedIPv6` berbasis prefix string). Hasil probe reviewer (semua `blocked=false` alias **lolos**): `::7f00:1` (bentuk IPv4-compatible `::127.0.0.1` — bukan mapped `::ffff:`, jadi tak tertangkap `:112-113`), `febf::1` (link-local `fe80::/10` bagian atas; cek saat ini hanya `fe80:`), `fec0::1` (site-local usang `fec0::/10`), `64:ff9b::a9fe:a9fe` (NAT64 well-known yang menanam `169.254.169.254`), `2001:db8::1`. IPv4 dokumentasi `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24` juga lolos (IPv4 lain terverifikasi tertutup: runutan `0/8` termasuk `0.1.2.3` diblokir).
- **Keterjangkauan jujur:** sebagian besar bentuk ini tidak praktis mencapai layanan korban dari stack modern tanpa kondisi khusus (zona antarmuka untuk link-local, gateway NAT64 untuk `64:ff9b::/96`, perlakuan kernel atas `::/96`). Karena itu P2, bukan P1 — tetapi fungsi ini mengklaim "memblokir privat/loopback/link-local/reserved" dan celahnya adalah daftar yang bisa ditulis sebagai test tabel. **Rekomendasi:** parse hextet numerik, blokir secara numerik: `::1/128`, `::/128`, `::ffff:0:0/96` (sudah), embedded IPv4 di `::/96` & `64:ff9b::/96` (ekstrak lalu `isBlockedIPv4`), `100::/64`, `2001:db8::/32`, `fc00::/7` numerik (menggantikan `startsWith('fc')` yang rapuh terhadap bentuk), `fe80::/10` numerik, `fec0::/10`, `ff00::/8`; IPv4 tambah dokumentasi + `192.0.0.0/24`. Perhatikan `a >= 224` di IPv4 (`:94`) sudah menutup 240/4 & broadcast.

### P2-4 — Validasi input pemanggil: `maxBytes` NaN menonaktifkan cap; `timeoutMs` negatif melempar mentah

- **Lokasi:** `apps/api/src/lib/safe-fetch.ts:210-218`. `maxBytes: NaN` lolos `??` (`:218`), lalu setiap perbandingan `total > NaN` bernilai false — cap mati senyap. `timeoutMs: -1` lolos `Number.isFinite` dan `AbortSignal.timeout(-1)` melempar `TypeError` mentah (probe reviewer) keluar `safeFetch` tanpa pembungkus. Keduanya hanya terjangkau kode server (bukan input tenant), jadi P2: validasi `Number.isFinite && > 0` untuk keduanya dengan fallback default (pola `envMs` di `:77-80` sudah benar — pakai pola yang sama).

### P2-5 — Jalur error mentah masih bisa keluar: rejection body, error CIDR, dan risiko `cause` di tangan 4q

- **Lokasi:** rejection `reader.read()`/`arrayBuffer()` tidak dibungkus (`safe-fetch.ts:161,175`) — pesan error fetch Bun lazimnya membawa konteks kegagalan jaringan yang bisa memuat hostname/IP hasil resolusi kedua (IP privat rebinding adalah justru data yang tidak boleh bocor ke tenant/log delivery); error CIDR mentah berisi entri env (`webhook-url.ts:45-47`) keluar lewat jalur resolved-DNS seperti terbukti di P1-4; `TypeError` timeout negatif (P2-4). `SafeFetchError` sendiri sudah tidak menempel `cause` (baik) — tetapi 4q **dilarang** meng-log/menyimpan/ mengembalikan `err.message` mentah untuk error non-`SafeFetchError` dan dilarang men-store rantai `cause`. Rekomendasi library: bungkus semua jalur keluar menjadi `SafeFetchError` (tambah kode `CONFIG_ERROR` terpisah bila ingin membedakan 500 operator vs 4xx tenant), dan test untuk **setiap** kode: `cause === undefined` dan message tidak cocok pola IP/host/URL.

### P2-6 — Port bebas & URL yang di-fetch adalah string mentah, bukan hasil parse yang dicek

- **Lokasi:** `apps/api/src/lib/webhook-url.ts:130-160` (tanpa batas port), `safe-fetch.ts:243` (`fetchImpl(currentUrl)`), `:227` (hasil parse dibuang setelah cek).
- Port apa pun pada host publik memang disengaja untuk receiver self-hosted nonstandar (paritas legacy penuh), tetapi artinya tenant bisa menyasar `https://<host-publik>:2376`-style layanan admin di IP publik mana pun, termasuk IP publik instance sendiri. Ini keputusan deployment (egress policy S1c menutupnya secara jaringan), bukan cacat library tersendiri — catat sebagai permukaan yang diterima sadar atau batasi kebijakan port di 4q (mis. default 443 + daftar port eksplisit per deployment).
- Mengoper `parsed.toString()` (bukan string mentah) ke fetch meniadakan kelas parser-differential antara parser WHATWG checker dan parser fetch Bun pada hop pertama (hop redirect sudah ternormalisasi di `:260`). Murah; lakukan sekalian.

### P2-7 — Daftar strip kredensial belum mencakup header delivery sendiri

- **Lokasi:** `safe-fetch.ts:21-29` (paritas legacy `:44-52`). Probe reviewer: hop lintas-origin masih membawa `proxy-authorization` dan `x-postmill-signature`. Untuk jalur provider generik daftar ini cukup, tetapi 4q akan menambahkan header tanda tangannya sendiri — masukkan `x-postmill-signature` (dan `proxy-authorization`) ke daftar, atau strip berdasarkan pola nama (`*signature*`, `*token*`, `*secret*`) khusus pada kebijakan redirect webhook.

### P2-8 — Celah cakupan test (jawaban terstruktur atas pertanyaan cakupan)

Test yang ada bagus untuk: literal privat v4/v6, campuran publik+privat IPv4, redirect ke literal privat & DNS-berubah-privat, rantai redirect, streaming cap + CL besar, timeout pra-fetch, kredensial inline, allowlist dua arah, strip `x-api-key`, pembuangan opsi kustom. **Belum ada test untuk:**

1. Record tercampur termasuk **IPv6 privat** (`2606:…` publik + `fe80::1`/`fd00::1`) — cabang `isBlockedIp` per record ada, contohnya tidak.
2. Resolver **reject/throw** (jalur fail-closed `:144-145` tidak teruji sama sekali) dan record ber-`address` tak valid.
3. `ipFamily: 4` ketika resolver **mengembalikan AAAA privat / A publik saja** (cabang `:135,:150` tak tersentuh; dan perilaku Bun memilih keluarga juga tak bisa diuji dengan mock — kebutuhan PoC S1a).
4. Redirect **POST dengan body** — method/body/header tanda tangan pada hop kedua (temuan P1-2 lolos dari suite).
5. Abort **di tengah streaming body** (P1-3), resolver menggantung melampaui deadline (P2-1), dan `AbortSignal.any` nyata di Bun bersama caller signal (test sekarang menginjeksi factory / memakai jalur `timeoutMs: 0`; jalur `any()` dengan dua sinyal nyata belum pernah jalan di test).
6. Satu chunk tunggal > cap, body tanpa reader (jalur fallback), `Content-Length` ganda/tak numerik, redirect yang body-nya tidak di-cancel (P2-2).
7. Bentuk host: `host.docker.internal`, `localhost.`, `.localhost`, userinfo `@` terenkode, port 0 / port raksasa, IPv6 `::7f00:1`/`febf::1` (P1-5, P2-3).
8. Rentang IPv4 `0.0.0.0/8` literal, `100.64/10`, `198.18/15`, `>=224` sebagai **kasus test** (kode menutupnya — `webhook-url.ts:88-94` — tetapi tidak ada yang mengunci regresi).
9. Sekuens CIDR rusak dua panggilan & prefix kosong/`/extra` (P1-4), fetch upstream yang throw (pembungkus generik + `cause` absen, P2-5), respons 204/empty-body (probe reviewer: konstruktor `Response` Bun menerima body kosong pada 204 — aman, tetapi tak terkunci test), dan deadline DNS.

---

## Jawaban langsung per pertanyaan PM

1. **TOCTOU realistis untuk webhook tenant?** Ya — tenant mengontrol DNS dan bisa memicu delivery berulang; flip per-query mengalahkan mitigasi berbasis pemeriksaan ulang. Atenuasi TLS menahan sebagian besar bacaan respons, tidak menahan koneksi ke target privat maupun kasus sertifikat-valid. Mitigasi murah (re-resolve, bandingkan dua jawaban, paksa TTL) **ditolak sebagai pengganti**. Gate yang dapat dikunci: **S1a** undici-Agent pinning di Bun terbukti PoC lokal (impor & konstruksi Agent sudah OK di 1.4.5, end-to-end belum), **S1b** IP-pin `tls.connect`, atau **S1c** bukti egress jaringan target deploy. Lihat P1-1.
2. **Redirect:** semua method, body ikut (terproke), batas 5 redirect/6 request, dan **ya** — bentuk + DNS divalidasi ulang di puncak loop setiap hop (`safe-fetch.ts:224-231`), termasuk hop yang berasal dari `Location` relatif/scheme-relative. Header kredensial daftar-inti ter-strip lintas origin asal; tanda tangan & `proxy-authorization` tidak (P2-7). Rekomendasi webhook berbeda dari legacy: P1-2.
3. **Cap ukuran:** streaming menghentikan pembacaan (`reader.cancel()`, `:179-182`) pada jalur `Response` asli; body belum ter-buffer utuh oleh fetch Bun (stream socket). Chunked tidak mengakali (penghitung aktual). Pengecualian: fallback `arrayBuffer()` meng-buffer sebelum memeriksa, jalur throw/redirect tidak meng-cancel body, dan memori nyata ≈ 2× cap + satu chunk sumber. Lihat P2-2.
4. **Timeout:** deadline **total** (satu sinyal untuk semua hop + body), bukan per-hop; `AbortSignal.any` berfungsi di Bun 1.4.5. Timer sukses tidak bocor permanen (kedaluwarsa sendiri, dapat diterima). Dua lubang: fase DNS tak terikat sinyal (P2-1) dan abort-mid-body yang berubah jadi sukses terpotong (P1-3).
5. **`SSRF_ALLOWED_PRIVATE_CIDRS`:** parsing malformed **throw di jalur request** pada panggilan pertama (dan, lewat `safeFetch`, sebagai `Error` mentah — helpers pembuatan URL menelan jadi penolakan generik, fail-closed), lalu cache teracuni membuatnya **fail-open senyap** pada panggilan berikutnya bila sebelumnya ada list valid. Rotasi ke nilai valid lain tanpa restart bekerja (kunci = string raw). IPv6 CIDR/host-murni didukung (`addSubnet`/`addAddress`, `webhook-url.ts:31-39`) termasuk pencocokan mapped; prefix kosong = `/0` adalah footgun terpisah. Lihat P1-4.
6. **Error leakage:** `SafeFetchError` bersih (tanpa `cause`, tanpa interpolasi host/IP/URL) **pada jalur-jalur yang ia tangani**; jalur mentah yang bocor adalah rejection body, error CIDR, dan `TypeError` timeout negatif — 4q dilarang mengekspos `message`/`cause` dari jalur itu (P2-5). Pemakaian ulang `assertSafePublicHttpsUrl` di autopost/webhook: perilaku identik **bila env unset**, kecuali regresi nama `host.docker.internal`/`localhost.` (P1-5) dan satu perubahan sadar: bila operator menyetel allowlist CIDR, literal privat kini diterima di pembuatan URL (paritas validator legacy) — deployment SaaS wajib membiarkan env itu unset.
7. **Celah test:** lihat P2-8 (daftar bernomor). Yang paling tajam: IPv6 privat tercampur, resolver-throw, interaksi `ipFamily`, abort-mid-body, redirect POST, sekuens CIDR rusak, dan jalur `AbortSignal.any` nyata.
8. **Verdict:** di bawah.

## Verdict akhir & syarat terukur

**Verdict: TIDAK BOLEH dipakai untuk webhook delivery 4q dalam bentuk sekarang.**
Status boleh berubah menjadi **"boleh dengan syarat"** hanya setelah semua syarat berikut terpenuhi dan dibuktikan (bukan dinyatakan) sebelum route delivery pertama dipasang:

- **S1 (gate TOCTOU — salah satu, pilih & buktikan):**
  - **S1a** PoC/test di Bun: undici `fetch` + Agent custom lookup menolak alamat privat yang muncul pada resolusi connect-time (resolver flip publik→privat antara cek dan connect ditolak), sambil HTTPS publik normal, port nonstandar, dan redirect manual tetap berfungsi; undici tercatat sebagai dependensi `apps/api` dan `bun build` hijau. Termasuk pembuktian `ipFamily` ditegakkan saat connect, bukan hanya saat cek.
  - **S1b** PoC/test IP-pin via `tls.connect(servername=hostname)` dengan hasil yang sama seperti S1a bila S1a gagal.
  - **S1c** Bukti jaringan target deploy (hanya deployment terpusat): dari dalam worker, koneksi ke `169.254.169.254`, alamat RFC1918/ULA/link-local gagal di lapisan jaringan, HTTPS publik berhasil; konfigurasi deny egress privat terlampir. Self-hosted LAN tidak dapat mengklaim S1c.
  - Dinyatakan tidak diterima: double-lookup, TTL paksa, peringatan dokumentasi, atau penerimaan risiko lisan.
- **S2** Kebijakan redirect webhook terimplementasi & teruji: POST tidak mengikuti redirect (atau hanya 307/308 same-origin; 301/302/303 → GET tanpa body), strip lintas-origin mencakup header tanda tangan delivery & `proxy-authorization` (P1-2, P2-7; nama header tanda tangan mengikuti implementasi 4q).
- **S3** Perbaikan parser CIDR (P1-4): cache hanya sesudah sukses, prefix wajib digit & satu `/`, validasi fail-fast saat startup; test sekuens valid→malformed→malformed, `10.0.0.0/`, `10.0.0.0/8/extra` hijau.
- **S4** Abort di tengah body menjadi `TIMEOUT` (P1-3) dengan test slow-drip; deadline juga mengikat fase DNS (P2-1) dengan test resolver menggantung.
- **S5** Semua jalur keluar berupa `SafeFetchError` (P2-5) dan test per-kode membuktikan `cause` absen serta pesan bebas IP/host/URL; kontrak 4q melarang log/return `message` mentah dari error non-typed.
- **S6** Regresi bentuk ditutup (P1-5, P2-3): `host.docker.internal`, `localhost.`, (dan `.localhost`) ditolak di pembuatan URL; tabel klasifikasi IPv6 diperbaiki minimal untuk `::/96` embedded, `fe80::/10` numerik, `fc00::/7` numerik — dengan test tabel.
- **S7** Kontrak pemanggil 4q terkunci di kode: `timeoutMs` eksplisit dari `webhookTimeoutMs(env)` (jangan mewarisi default outbound 30s), `allowLoopbackHttp` **tidak pernah** `true` untuk URL tenant, `SSRF_ALLOWED_PRIVATE_CIDRS` unset pada deployment multi-tenant, `maxBytes` eksplisit ≤ 10 MiB dengan perhitungan konkurensi 2× (P2-2), body string.
- **S8** Test penerimaan P2-8 (butir 1–9) masuk suite; suite aktual hijau di Bun.

Bila PM/human memilih menerima risiko TOCTOU secara sadar untuk deployment **single-tenant/self-hosted tertentu saja**, penerimaan itu harus tertulis per-deployment (bukan sebagai status library) dan tetap tidak menghapus S2–S8. Rekomendasi reviewer: jangan.

---

## Lampiran — peta file:line untuk delegasi perbaikan

| Temuan | Lokasi utama | Delegasi perbaikan |
|---|---|---|
| P1-1 TOCTOU + `ipFamily` | `apps/api/src/lib/safe-fetch.ts:138-151,243-247`; pembanding `libraries/…/ssrf.safe.dispatcher.ts:18-47` | Spike PoC dulu (BE), baru implementasi jalur S1 terpilih |
| P1-2 Redirect semua method | `apps/api/src/lib/safe-fetch.ts:256-267` | BE (opsi kebijakan redirect + integrasi 4q) |
| P1-3 Abort-mid-body | `apps/api/src/lib/safe-fetch.ts:165-194` | BE |
| P1-4 CIDR cache/prefix | `apps/api/src/lib/webhook-url.ts:9-49` | BE (+ validasi startup) |
| P1-5 Regresi nama host | `apps/api/src/lib/webhook-url.ts:144-154` | BE |
| P2-1 DNS deadline | `apps/api/src/lib/safe-fetch.ts:138-146` | BE |
| P2-2 Cap & cancel body | `apps/api/src/lib/safe-fetch.ts:154-195,256-277` | BE |
| P2-3 Klasifikasi IPv6 | `apps/api/src/lib/webhook-url.ts:98-105` | BE |
| P2-4 Validasi input | `apps/api/src/lib/safe-fetch.ts:210-218` | BE |
| P2-5 Error mentah | `safe-fetch.ts:161,175,248-254`; `webhook-url.ts:45-47` | BE (+ aturan log di 4q) |
| P2-6 Port & URL mentah | `webhook-url.ts:130-160`; `safe-fetch.ts:227,243` | BE / keputusan deployment PM |
| P2-7 Daftar strip | `apps/api/src/lib/safe-fetch.ts:21-29` | BE |
