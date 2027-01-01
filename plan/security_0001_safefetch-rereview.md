# Re-Review Keamanan 0001 — `safeFetch` Bun pasca 4p2 + 4p3

- **Tanggal:** 2027-01-01 (sesi lanjutan pm_0001)
- **Dokumen induk:** `plan/security_0001_safefetch.md` (verdict lama: **TIDAK BOLEH** untuk 4q opsi (a), syarat S1–S8). File baru ini dipilih agar jejak verdict lama tetap utuh; dokumen induk tidak diubah sama sekali.
- **Commit yang direview:** `6b0f5b2a` (4p2 hardening S2–S6) dan `99fd5081` (4p3 transport undici pinning). HEAD saat review `088c6667` hanya commit docs.
- **Metode:** baca kode aktual (bukan laporan BE): `apps/api/src/lib/safe-fetch.ts`, `apps/api/src/lib/webhook-url.ts`, `apps/api/src/lib/undici-transport.ts`, `apps/api/src/index.ts`, tiga file test (`safe-fetch.test.ts`, `safe-fetch-hardening.test.ts`, `safe-fetch-transport.test.ts`), PoC tmp yang dikutip kode (`/Users/marlendo/my-work/tmp/pm0001-s1a-undici/poc.ts`, dibaca saja), `apps/api/package.json`. Probe independen reviewer (lokal, tanpa network eksternal): (1) `bun test` tiga file safe-fetch → **27 pass, 0 fail**; (2) probe TLS: server HTTPS lokal bersertifikat self-signed SAN `example.test` via jalur produksi `safeFetch` tanpa `fetchImpl` → **ditolak** `SafeFetchError/UPSTREAM_ERROR`, `cause` absen (verifikasi sertifikat aktif — lihat § HTTPS); (3) probe klasifikasi NAT64 `/48` (temuan P2-R1); (4) probe bundle: `bun build` entry yang mengimpor `safeFetch` → undici ter-inline (`// apps/api/node_modules/undici/index.js` sebagai header modul bundle, bukan require eksternal); bundle `index.ts` saat ini men-tree-shake undici karena belum ada pemakai produksi — wajar sebelum 4q.
- **Status tulisan:** append/update hanya file re-review ini. Tidak ada kode produk diubah, tidak ada commit/push oleh reviewer.

## Verdict baru (satu verdict utama)

**BOLEH untuk 4q dengan syarat S7 terdaftar.** Tidak ada P1 yang tersisa di library. Syarat S1–S6 dan S8 dari review pertama kini **lulus di kode aktual**; yang tersisa adalah kontrak pemanggil 4q (S7) yang belum ada pemanggil produksinya sama sekali (grep `safeFetch` di `apps/api/src/services/**` = 0 hasil; saat ini hanya test yang memakai) — daftarnya di § Kontrak final 4q dan berlaku sebagai syarat pemasangan, bukan sebagai blocker library.

## Status per syarat S1–S8

| Syarat | Status | Bukti kode/test utama |
|---|---|---|
| **S1a** Pinning connect-time (undici) | ✅ LULUS | `undici-transport.ts:56-94` pinned lookup; `safe-fetch.ts:330-338` jalur default selalu undici; test flip hit=0 `safe-fetch-transport.test.ts:47-73` |
| **S2** Kebijakan redirect | ✅ LULUS | `safe-fetch.ts:360-410`; test matriks method/status `safe-fetch-hardening.test.ts:64-153` |
| **S3** Parser CIDR + fail-fast | ✅ LULUS | `webhook-url.ts:14-63`; `index.ts:13`; test sekuens `safe-fetch-hardening.test.ts:181-197` |
| **S4** Deadline DNS+body, abort→TIMEOUT | ✅ LULUS | `safe-fetch.ts:113-130,306,339,231-248`; test `safe-fetch-hardening.test.ts:200-268` |
| **S5** Semua keluar `SafeFetchError` | ✅ LULUS (residu P2 jalur fake) | inventaris `throw` di `safe-fetch.ts` semuanya factory generik; test `safe-fetch-hardening.test.ts:271-323`; probe TLS reviewer |
| **S6** Nama host lokal + tabel IP | ✅ LULUS (residu P2 NAT64 /48) | `webhook-url.ts:224-242,157-182`; test `safe-fetch-hardening.test.ts:326-357` |
| **S7** Kontrak pemanggil 4q | 🔒 TERKUNCI sebagai syarat pemasangan | § Kontrak final 4q di bawah (belum ada pemanggil produksi untuk dilanggar) |
| **S8** Test penerimaan | ✅ LULUS (residu P2 HTTPS positif) | 27 test hijau independen; pengecualian dicatat di P2-R3 |

### S1a — apakah pinning benar-benar menutup flip checker→connect?

Ya, untuk jalur default. Rantai aktual per hop:

1. `assertSafeUrlShape` + checker DNS (`safe-fetch.ts:301-312`) — ini sekarang hanya lapisan pertama.
2. **Tanpa** `deps.fetchImpl`, eksekusi selalu `undiciSafeFetch(parsed.toString(), …, { resolveImpl: deps.resolveImpl, env, ipFamily })` (`safe-fetch.ts:330-338`). URL yang di-fetch adalah URL hasil parse yang sama yang baru saja dicek.
3. Di transport, `createPinnedLookup` dipanggil undici **tepat sebelum connect** dan: memakai resolver yang sama persis dengan checker (`undici-transport.ts:57,73-76` — keduanya `deps.resolveImpl` atau default `node:dns/promises` yang sama); menolak bila resolver error/kosong; menolak bila **satu pun** record terblokir `isBlockedIp` atau beda keluarga dari yang diminta (`:83-91`); literal IP juga divalidasi di jalur lookup (`:63-71`). Jawaban flip publik→privat karena itu tidak pernah sampai ke `net.connect`.
4. `ipFamily` kini ditegakkan di **connect**, bukan hanya filter cek: `requested` dari `socketOptions.family` atau konfigurasi (`:62`), resolver dipanggil dengan `family` itu (`:75`), record beda keluarga ditolak (`:85`) — menutup varian A-publik+AAAA-privat dari P1-1 lama. Test integrasi `safe-fetch-transport.test.ts:92-113` mensimulasikan resolver yang mengabaikan opsi family sekalipun dan tetap ditolak tanpa hit baru.
5. Test flip (`:47-73`) membuktikan tiga hal sekaligus: resolver dipanggil ≥2 kali (checker + connect — shim yang mengabaikan lookup akan terlihat di sini), penolakan berupa `SafeFetchError` generik tanpa `cause` dan tanpa IP/host di pesan, dan **server lokal 0 hit** (koneksi tidak pernah terjadi). Test konsisten (`:75-90`) dan streaming 819.200 byte utuh (`:115-126`) membuktikan jalur jujur tetap bekerja.

**Jalur diam-diam yang jatuh ke Bun fetch asli:** satu-satunya adalah injeksi `deps.fetchImpl` (`safe-fetch.ts:275,324-329`), yang **menggantikan transport sepenuhnya**. Di tree saat ini pemakai `fetchImpl` hanya test — tidak ada pemanggil produksi. Ini permukaan footgun API, bukan jalur aktif: dikunci sebagai syarat S7 (wiring produksi 4q dilarang menginjeksi `fetchImpl`; verifikasi greppable) dan dicatat P2-R2. Kegagalan impor undici sebaliknya **bukan** fallback senyap: impor statis di `undici-transport.ts:19-24`; path hilang → modul gagal dimuat → aplikasi gagal boot/test merah (fail-closed dan berisik).

**Kerapuhan impor relatif `../../node_modules/undici/index.js`:**
- Dependensi eksplisit dan ter-pin persis: `apps/api/package.json:17` `"undici": "6.29.2"` + `apps/api/bun.lock` ter-commit di 99fd5081. `bun install` bersih merekonstruksi `apps/api/node_modules/undici/` (di tree saat ini direktori nyata berisi `index.js`, bukan symlink shim).
- Path relatif memang bypass `exports` map paket dan shim dalam `undici` milik Bun — itu **disengaja dan terdokumentasi** di `undici-transport.ts:10-17`, dengan pagar regresi: test transport membuktikan `lookupCalls ≥ 2` & hit=0; bila path/layout berubah atau Bun mengubah resolusi, test itu yang pertama merah.
- Bundle: probe reviewer `bun build --target bun` pada entry yang mengimpor `safeFetch` menghasilkan bundle yang **meng-inline** modul relatif tersebut (header modul bundle `// apps/api/node_modules/undici/index.js`, kode Agent & `Blocked address` hadir). Runtime `bun src/index.ts` memakai `node_modules` terpasang. Keduanya ter-cover.
- Upgrade Bun: perilaku shim bisa berubah, tetapi jalur impor file eksplisit tidak bergantung padanya; risiko kompatibilitas `node:net/tls/dns` undici-di-Bun dijaga oleh test integrasi lokal yang nyata (bukan mock) di suite yang sama.
- Klasifikasi: **P2** operasional (layout installer/`pnpm` vs `bun` harus tetap menghasilkan `apps/api/node_modules/undici/index.js`; kegagalan bersifat loud fail-closed, bukan downgrade senyap). Lihat P2-R6.

**Lifecycle Agent:** Agent dibuat **per hop** (`undici-transport.ts:128` di dalam `undiciSafeFetch` yang dipanggil per hop) — tidak ada pool dan tidak ada reuse lintas request, jadi tidak ada lookup/config tercemar antar-request. Cleanup disimpan di `WeakMap` per respons (`:112,139`) dan `releaseTransport` dipanggil di `finally` **setelah** body selesai dibaca/di-cancel (`safe-fetch.ts:423-426`; jalur 3xx-tidak-diikuti membaca body dulu di `:389` baru `finally` berjalan; jalur redirect mengikuti meng-`cancelBody` di `:407` baru `finally`). Pada jalur throw, `undiciSafeFetch` me-`destroy()` agent di `catch` (`undici-transport.ts:141-144`). Tidak ada jalur yang menutup agent sebelum body habis yang reviewer temukan; test streaming 819.200 byte utuh (`safe-fetch-transport.test.ts:115-126`) adalah bukti regresinya. Residu kecil: `agent.destroy()` dipanggil tanpa `await` (fire-and-forget close) dan — bila deadline luar menang balapan sementara `undiciFetch` masih pending di lookup resolver yang menggantung — agent baru benar-benar mati ketika fetch di bawahnya settle (sinyal abort yang sama diteruskan ke undici di `safe-fetch.ts:332` sehingga settle adalah perilaku normal; resolver default OS-bounded). Dicatat P2-R4.

### S2 — kebijakan redirect

Diterapkan di loop dispatch (`safe-fetch.ts:361-410`), bukan sekadar di dokumentasi:

- Method non-idempoten (`POST/PUT/PATCH/DELETE`, `:43`): 301/302/303 **tidak pernah diikuti** (respons 3xx dikembalikan apa adanya setelah body dibaca terbatas, `:387-394`); 307/308 hanya diikuti bila **tidak lintas origin** (`:380-385`). Test matriks 4 method × 3 status + 307/308 lintas origin (`safe-fetch-hardening.test.ts:64-98`) dan 307 same-origin dengan method+body+header utuh (`:100-121`) membuktikannya.
- Lintas origin: strip daftar inti + `proxy-authorization` + `x-postmill-signature` (`:30-40`) **dan** pola nama `signature|token|secret|authorization|cookie|api-key` (`:42`), plus semua `content-*` dan body dibuang (`stripSensitiveHeaders(…, true)`, `:396-406`); method idempoten non-GET/HEAD pada 301/302/303 dikonversi ke GET tanpa body (`:398-404`). Test `:123-153` membuktikan header tersisa tinggal `{accept}` dan body `undefined` di hop kedua.
- Per-hop berikutnya tetap melewati shape+checker+connect pinning di puncak loop (`:297-339`), jadi target redirect tidak pernah lolos dari S1a.
- Konsekuensi kontrak untuk 4q (masuk S7): respons 3xx yang tidak diikuti **dikembalikan ke pemanggil** — logika delivery wajib memperlakukan 3xx sebagai tidak-terkirim, bukan sukses.

### S3 — parser CIDR & fail-fast

- Cache hanya ditulis setelah seluruh entri lolos (`webhook-url.ts:56-62`); kegagalan melempar **tanpa menyentuh** `cachedKey/cachedList`, sehingga panggilan berikutnya dengan env rusak yang sama diparse ulang dan tetap melempar — pola fail-open lama hilang. Test sekuens valid→malformed→malformed→valid (`safe-fetch-hardening.test.ts:181-197`) mengunci persis skenario probe review pertama.
- `10.0.0.0/` ditolak (prefix wajib `/^\d+$/`, `:41`), `10.0.0.0/8/extra` ditolak (satu `/`, `:23-27`), rentang prefix divalidasi (`:46-49`), pesan error generik tanpa isi env (`:58`).
- Startup: `index.ts:13` memanggil `getAllowedPrivateCidrs()` sebelum DB/server bila env ter-set — malformed = proses mati saat boot dengan pesan generik. Env berubah di runtime (mutasi `process.env`): nilai baru selalu dibaca ulang (`webhook-url.ts:15-16`), nilai malformed baru melempar tanpa menghidupkan list lama; di dalam `safeFetch` lemparan itu dikonversi `BLOCKED_URL` (`safe-fetch.ts:305-312`), di jalur pembuatan URL literal menjadi `AppError` generik — fail-closed di semua jalur yang reviewer telusuri.
- Catatan batas (P2, bukan blocker): fail-fast startup hanya di entrypoint `index.ts`; entrypoint lain yang mengimpor `safeFetch` tanpa `index.ts` mengandalkan konversi per-request di atas (tetap fail-closed, hanya tidak secepat saat boot).

### S4 — deadline DNS + connect + body

- Satu sinyal total (`safe-fetch.ts:278-285`) membalapkan tiga fase: checker DNS (`raceWithSignal` di `:306`), eksekusi fetch/connect (`:339`), dan pembacaan body (listener cancel + cek `aborted` sebelum/sesudah loop di `:231,236,248`). Di luar sana `AbortSignal.any` nyata teruji (`safe-fetch-hardening.test.ts:252-268`, caller sudah-abort → `TIMEOUT` tanpa fetch terpanggil), resolver menggantung → `TIMEOUT` (`:231-250`), dan abort-mid-stream → `TIMEOUT` bukan 200 terpotong (`:201-229`) — persis probe kegagalan review pertama, kini tertutup.
- Connect lookup di transport **tidak** ikut dibalapkan sinyal (`undici-transport.ts:72-92`); penahan akhirnya adalah `raceWithSignal(exec)` di pemanggil + abort yang diteruskan ke undici + connect timeout Agent 10 detik (`:103`, paritas legacy). Pemanggil dibebaskan tepat waktu; pekerjaan latar yang menggantung adalah residu P2-R4, bukan lubang deadline dari sisi pemanggil.

### S5 — error generik

Inventaris seluruh `throw` di `safe-fetch.ts` kini semuanya factory `SafeFetchError` (atau `Error` internal di `:366` yang langsung tertangkap dalam blok yang sama). Jalur-jalur yang dulu mentah kini tertangani: checker membungkus error CIDR/resolver → `BLOCKED_URL` (`:307-312`), eksekusi membungkus semua non-`SafeFetchError` → `TIMEOUT`/`UPSTREAM_ERROR` (`:340-348`), rejection reader → `UPSTREAM_ERROR`/`TIMEOUT` (`:233-237`), respons palsu dari `fetchImpl` divalidasi sebelum dipakai (`:350-358`), cleanup transport tidak pernah melempar ke pemanggil. Test per-kode memeriksa `instanceof`, `cause === undefined`, dan pesan bebas pola IP/host/URL untuk semua kode (`safe-fetch-hardening.test.ts:39-60,271-323`).
Residu P2 (bukan jalur produksi): konstruktor `new Response(body, {status})` (`safe-fetch.ts:390,418`) dapat melempar `RangeError` mentah untuk status tak-valid dari `fetchImpl` palsu — status undici asli selalu valid HTTP; `AbortSignal.any` dengan sinyal tiruan bukan `AbortSignal` asli melempar dari kode pemanggil sendiri; `undiciSafeFetch` yang diekspor langsung melempar mentah (`undici-transport.ts:143`) hanya bila dipakai di luar `safeFetch` (grep: tidak ada pemakai). Dicatat P2-R5.

### S6 — nama host & tabel IP

- Pembuatan URL (`assertSafePublicHttpsUrl` → `assertSafeUrlShape(raw, {}, …)`, `webhook-url.ts:252-257`): `host.docker.internal` selalu ditolak, `*.localhost` selalu ditolak, `localhost` ditolak karena opsi selalu kosong (`:229-232`); trailing dot dinormalisasi sebelum cek (`:224`) sehingga `localhost.` tertutup. Test `:327-339` mencakup ketiganya + varian kapital/encoded-`@`/port-raksasa. **S6 pulih untuk jalur pembuatan webhook/autopost.**
- `allowLoopbackHttp` yang dibuka lagi di `:227-234` hanya berlaku bila **pemanggil kode server** mengesetnya; yang bisa mengeset hanyalah pemanggil `safeFetch`/`assertSafeUrlShape` itu sendiri (tidak ada yang bisa diinjeksi tenant — URL hanya string). Efeknya pun terbatas: hanya membuka `http:` untuk nama loopback termasuk `localhost` (`:234`), **tidak** membuka `host.docker.internal` (tetap `forbiddenName` tanpa syarat, `:231`), dan lapisan berikutnya (checker DNS + literal `isBlockedIp`) tetap memblokir loopback kecuali env allowlist menyala. Untuk 4q kunci S7 melarang set `true` untuk URL tenant.
- Tabel IPv6 kini numerik per-hextet (`webhook-url.ts:157-182`): `::`, `::1`, mapped `::ffff:/96`, compatible `::/96` (termasuk `::7f00:1`), `fe80::/10` numerik (termasuk `febf::`), `fec0::/10`, `fc00::/7`, `ff00::/8`, `100::/64`, `2001:db8::/32`, NAT64 well-known `64:ff9b::/96` — kesemuanya tertutup test `:341-357`. IPv4 dokumentasi `192.0.0.0/24`, `192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24` tertutup (`webhook-url.ts:110-113`).
- **Residu terprobe (P2-R1):** NAT64 local-use `64:ff9b:1::/48` salah ekstraksi — kode membaca IPv4 tertanam dari hextet terakhir (`webhook-url.ts:167-172`), padahal untuk /48 IPv4 tertanam berada di bit 48–80. Probe reviewer: `64:ff9b:1:a9fe:0:0:102:304` (tertanam `169.254.0.0`, suffix `1.2.3.4` publik) → `blocked=false` (lolos), padahal seharusnya tertanam-privat. Fixture test yang ada (`64:ff9b:1::a9fe:a9fe`) lolos kebetulan karena suffix dan bentuk lain sama-sama terblokir. Dampak praktis rendah (prefix /48 local-use hanya terjangkau bila jaringan punya translator NAT64 lokal yang terkonfigurasi) — P2, perbaikannya kecil dan sebaiknya masuk sebelum atau bersamaan 4q, tanpa memblokir keputusan ini.

### HTTPS — SNI/sertifikat dengan IP-pinning

- Inspeksi konfigurasi `createPinnedAgent` (`undici-transport.ts:96-109`): opsi connect hanya `timeout`, `autoSelectFamily`, `family` opsional, dan `lookup`. **Tidak ada** `rejectUnauthorized`, tidak ada `servername` override, tidak ada CA/proksi apa pun. Secara konstruksi sertifikat diverifikasi terhadap hostname URL (semantik standar Node/undici: lookup hanya mengganti alamat IP tujuan, SNI & Host tetap dari origin URL) — pola yang sama dengan dispatcher legacy yang sudah produksi di Nest.
- Bukti positif: PoC tmp (`poc.ts:102-121`) fetch `https://example.com/` melalui Agent ber-lookup-pinning yang sama dan berhasil (status + bytes tercatat di sana); repo test tidak punya kasus HTTPS positif (semua lokal HTTP) — dicatat P2-R3.
- Bukti negatif independen (probe reviewer baru): server HTTPS lokal bersertifikat self-signed dengan SAN cocok nama host (`example.test`) diakses lewat jalur produksi tanpa `fetchImpl`, resolver terinjeksi mengembalikan `127.0.0.1` yang di-allowlist env — hasil: **ditolak** `UPSTREAM_ERROR` generik tanpa `cause`. Bila transport menonaktifkan verifikasi secara diam-diam, probe ini akan `RESOLVED 200`. Jadi verifikasi sertifikat **aktif** di undici-di-Bun untuk konfigurasi repo ini. (Probe kontrol pertama dengan `localhost` berhenti di shape-check sesuai desain dan tidak dipakai sebagai bukti TLS.)
- Syarat 4q terkait: tambahkan satu test negatif self-signed HTTPS ke repo (mengunci regresi `rejectUnauthorized`) dan satu smoke HTTPS publik read-only di staging saat 4q diaktifkan — bukan blocker untuk keputusan ini, karena mekanisme pinning yang diuji (lookup sebelum connect) identik untuk HTTP/HTTPS dan verifikasi-aktif sudah terprobe.

### S7/S8 — lihat § Kontrak final (di bawah)

S8 pada dasarnya lulus: butir-butir P2-8 review pertama kini teruji — IPv6 privat tercampur, resolver reject, address invalid, `ipFamily` di checker **dan** connect, redirect POST, abort-mid-body, DNS menggantung, `AbortSignal.any` dengan caller sudah-abort, satu-chunk>cap, tanpa-reader, respons 204, CL tak-numerik, upstream throw generik, bentuk host khusus. Pengecualian tersisa hanya bukti HTTPS positif di dalam repo (P2-R3) dan perilaku konkurensi nyata (bukan bagian suite unit mana pun).

## Sisa P2 (tidak ada P1 tersisa)

- **P2-R1 — NAT64 local-use `/48` salah ekstraksi** (`webhook-url.ts:167-172`; probe di § S6). Perbaiki ekstraksi per-prefix (well-known /96: hextet 7–8; local /48: hextet 4–5) + fixture yang membedakan keduanya. Teredo `2001::/32` juga tetap tidak terblokir (probe reviewer `blocked=false`) — opsional, terjangkau hanya lewat tunnel Teredo.
- **P2-R2 — permukaan `fetchImpl` menonaktifkan pinning secara diam-diam** (`safe-fetch.ts:275,324-329`). Hari ini hanya test. Jadikan syarat wiring S7 + pertimbangkan berikutnya menandai deps ini test-only secara tipe/nama. `undiciSafeFetch` yang diekspor langsung juga membuang pembungkus error bila dipakai tanpa `safeFetch` (transport `:123-145`) — jangan dipakai pemanggil; kontraknya hanya `safeFetch`.
- **P2-R3 — bukti HTTPS positif hanya di PoC tmp, bukan repo.** Tambahkan test negatif self-signed (pola probe reviewer) ke suite transport dan smoke HTTPS staging di acceptance 4q.
- **P2-R4 — lookup resolver di connect tidak dibalapkan sinyal deadline** (`undici-transport.ts:72-92`) dan `agent.destroy()` fire-and-forget (`:139`). Pemanggil terbebas oleh race luar; agent/soket latar mati saat fetch di bawahnya settle via sinyal/lookup timeout OS. Amati di beban 4q bila worker menahan banyak delivery menggantung.
- **P2-R5 — jalur throw mentah untuk input palsu** (`new Response` status tak-valid `safe-fetch.ts:390,418`; `AbortSignal.any` dengan sinyal tiruan `:285`). Hanya terjangkau `fetchImpl`/pemanggil test, bukan jalur undici produksi.
- **P2-R6 — kerapuhan layout impor relatif undici** (`undici-transport.ts:19-24`). Kegagalan bersifat loud (boot/test merah), bukan downgrade. Penjaga: test transport di suite + verifikasi bundle saat 4q menyambungkan pemakai pertama (bundle `index.ts` hari ini men-tree-shake undici karena belum ada pemakai — acceptance 4q wajib grep bundle berisi pinned lookup).
- **P2-R7 — body stream terpakai-ulang pada redirect same-origin 307/308** (residu lama; body stream sudah terkonsumsi di hop pertama). 4q mengunci body string (S7) sehingga tidak terjangkau.
- **P2-R8 — port tetap bebas** (shape tidak membatasi port; paritas legacy). Penerimaan sadar per deployment (receiver tenant nonstandar memang sah) atau daftar port eksplisit — keputusan PM, bukan blocker; lihat kontrak di bawah.

## Kontrak final 4q (S7) — yang bisa dikunci sekarang vs yang wajib dibuktikan test 4q

**Bisa dan wajib dikunci sekarang sebagai syarat pemasangan delivery (dapat diverifikasi grep/test saat review 4q):**

1. Delivery hanya memanggil `safeFetch` (bukan `undiciSafeFetch` langsung, bukan `fetch` global/Bun). `deps.fetchImpl` **tidak** diinjeksi di wiring produksi (grep non-test `fetchImpl` di kode pemanggil = 0); `resolveImpl` dibiarkan default.
2. `timeoutMs` delivery di-set eksplisit dari `webhookTimeoutMs(env)` (default aman 10 detik) — tidak mengandalkan default `safeFetch` 30 detik outbound.
3. `allowLoopbackHttp` tidak pernah `true` untuk URL tenant (pembuatan URL sudah tanpa opsi; delivery mengabaikannya). `ipFamily` hanya diset bila ada kebutuhan provider nyata.
4. `maxBytes` eksplisit ≤ 10 MiB dan anggaran konkurensi worker dihitung dengan memori nyata ≈ 2× cap + satu chunk sumber per delivery bersamaan.
5. Body delivery berupa string/bytes yang dapat dipakai ulang (bukan stream) — kompatibel dengan 307/308 same-origin dan tanpa redirect lintas origin untuk POST.
6. Logika delivery memperlakukan respons 3xx yang dikembalikan `safeFetch` sebagai **gagal terkirim** (bukan sukses), dan hanya mencatat `SafeFetchError.code` — tidak pernah `err.message`/`cause` mentah dari pengecualian non-typed (harusnya tidak ada, tetapi pertahankan sebagai disiplin).
7. Deployment multi-tenant: `SSRF_ALLOWED_PRIVATE_CIDRS` unset. Bila deployment self-hosted menyalakannya, itu keputusan operator tercatat per-deployment (startup fail-fast `index.ts:13` sudah menjaga bentuknya).
8. Keputusan port dinyatakan eksplisit oleh PM (bebas-sadar paritas legacy, atau daftar port) — dicatat, tidak memblokir.

**Wajib dibuktikan oleh test/acceptance 4q (belum bisa dikunci hari ini karena pemanggilnya belum ada):**

9. Test integrasi route delivery: URL tenant dengan DNS flip (pola `safe-fetch-transport.test.ts:47-73`) → tercatat gagal `BLOCKED_URL`, server tujuan 0 hit; POST+302 lintas origin → tidak terkirim ke origin kedua; DNS menggantung → `TIMEOUT` tercatat generik.
10. Smoke HTTPS positif sekali di staging/dev (pola PoC tmp) + test negatif self-signed di repo (P2-R3) sebelum delivery nyata dihidupkan.
11. Bundle produksi pasca-wiring memuat pinned lookup (grep `Blocked address` pada artefak bundle) — menutup catatan tree-shake P2-R6.
12. Perbaikan kecil yang disarankan menyertai 4q tanpa memblokir: ekstraksi NAT64 `/48` (P2-R1).

## Penutup

Keempat lubang aktif dari review pertama (TOCTOU checker→connect termasuk varian `ipFamily`, redirect POST lintas origin, abort-mid-body, parser CIDR fail-open) terbukti tertutup di kode aktual dengan test yang mereproduksi skenario penyerangannya. Dua regresi bentuk (nama host lokal, klasifikasi IPv6) pulih, dengan satu residu ekstraksi NAT64 `/48` berkelas P2. Oleh karena itu verdict review pertama dicabut dan digantikan: **BOLEH untuk 4q dengan syarat S7 terdaftar di atas** — syaratnya mengikat pemanggil 4q, bukan pekerjaan perbaikan library lagi.
