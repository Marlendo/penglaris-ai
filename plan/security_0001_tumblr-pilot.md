# Security 0001 — Pilot Publisher Tumblr (Review Desain SA)

- **Tanggal:** 2027-01-01 (sesi pm_0001)
- **Mode:** read-only. Tidak ada kode produk diubah, tidak ada commit/push, tidak ada probe jaringan (desain pilot belum terimplementasi dan tidak ada target lokal/dev yang disediakan untuk diprobe; verifikasi = baca kode aktual + grep).
- **Dokumen induk:** `plan/sa_0001_publisher-framework.md` (§2.2, §3.2–3.3, §4) dan kontrak mengikat `plan/security_0001_safefetch-rereview.md` (S7, :102-124).
- **Kode yang diaudit:** `libraries/providers/tumblr/src/v1/social.adapter.ts` (legacy), `apps/api/src/services/job-runner.ts`, `apps/api/src/services/post-publisher.ts`, `apps/api/src/routes/integrations.ts`, `apps/api/src/services/channel-credentials-service.ts`, `apps/api/src/services/integration-service.ts`, `apps/api/src/lib/{safe-fetch,crypto,encryption,channel-env-map,jwt,org-context,validation,media-storage}.ts`, `apps/api/src/middleware/{auth-guard,rbac,billing,csrf-guard,error-handler}.ts`, `apps/api/src/app.ts`, `apps/api/src/index.ts`, `packages/domain/src/{cache,memory-cache-store}.ts`, `packages/db/src/schema/{channels,scheduling}.ts`, `apps/api/src/services/file-service.ts`, SSOT `agents/security.md`.
- **Klasifikasi:** P0 = lintas-org/bypass total/secret bocor; P1 = bypass parsial, SSRF satu jalur, IDOR terbatas — wajib diputuskan PM (fix + re-audit) sebelum commit; P2 = hardening/saran, boleh lanjut tercatat.

## Verdict utama

**BOLEH DENGAN SYARAT — pilot teks-saja boleh diimplementasikan, hanya bila syarat mengikat P1-1 … P1-7 di bawah diadopsi PM ke dalam spec/acceptance pilot sebelum commit.** Tanpa syarat itu, statusnya berubah menjadi **DIBLOKIR** untuk commit pilot. Tidak ada P0. Milestone media **dilarang** masuk pilot dan digerbang review terpisah (§6 dokumen ini).

| Butir | Verdict per butir | Inti |
|---|---|---|
| 1. OAuth state + gate authorize/callback | **BOLEH DENGAN SYARAT (P1-1)** | Pola gate port terbukti cukup dan tidak bisa dilewati dari dalam handler; tiga lubang desain SA harus diperketat: bind `userId`, consume atomik (delete-return), satu instance `CacheStore` ter-wiring. |
| 2. Token exchange + publish egress | **BOLEH DENGAN SYARAT (P1-2, P1-3)** | Host tetap `*.tumblr.com` menutup SSRF server *bila* URL dibangun persis seperti §2; jalur tanpa validasi yang harus dikunci: `redirectUri` config org, `client_id` tak ter-encode, `internalId` mentah. Env fallback Tumblr **terverifikasi tidak ada** di legacy maupun port. |
| 3. Refresh-token rotation | **BOLEH DENGAN SYARAT single-instance (P1-4)** | Mutex in-process + persist-sebelum-retry + CAS cukup untuk port in-process saat ini (tick serial). Multi-instance/Cloudflare = **hard gate baru**: lock terdistribusi *sebelum* grant provider, bukan sekadar CAS di DB. |
| 4. Pengetatan runner | **BOLEH DENGAN SYARAT (P1-5)** | Satu UPDATE atomik `state+releaseURL+releaseId` aman; tulis terpisah sebelum/sesudah justru membuka jendela. Audit semua jalur `PUBLISHED` lain: **lulus** — runner adalah satu-satunya choke point produksi. |
| 5. Penyimpanan token | **LULUS (dengan syarat implementasi P1-6)** | Kolom schema memang teks polos, tetapi **semua writer produksi port mengenkripsi `v2:`** — sama seperti legacy (`fixedEncryption`). Bukan temuan plaintext. Callback baru dilarang insert mentah. |
| 6. Milestone media | **DILARANG di pilot; gate terpisah §6** | Pilot wajib *menolak* post ber-media (ERROR jujur), bukan membuang media diam-diam atau meneruskan URL media ke `safeFetch`. |

---

## 1. OAuth state di CacheStore + gate authorize/callback — BOLEH DENGAN SYARAT (P1-1)

### 1.1 Gate: cukup, dan urutan di callback tidak bisa dilewati

Pola port yang sudah terbukti adalah rantai per-route `authGuard → requirePermission(403) → billingGuard(402) → handler (+ parseJson Zod strict di dalam handler)` — persis `apps/api/src/routes/integrations.ts:92-94` untuk `POST /integrations`. Bila kedua route pilot diregistrasi dengan rantai yang sama, tidak ada jalan keluar dari handler melewati gate mana pun:

- **CSRF global lebih dulu, tidak bisa dihilangkan route:** `app.use('*', csrfGuard)` di `apps/api/src/app.ts:72` (sebelum semua route :74-121). Untuk mutasi cookie-auth, `csrfGuard` menuntut double-submit cookie vs header `x-csrf-token` dengan perbandingan `timingSafeEqualStrings` (`apps/api/src/middleware/csrf-guard.ts:17-35`; primitif di `apps/api/src/lib/crypto.ts:28-33`). Pengecualian satu-satunya adalah klien header/Bearer (`csrf-guard.ts:25`) — itu aman karena otoritasnya bukan cookie ambient (token yang dipakai `authGuard` adalah Bearer/header duluan, `apps/api/src/middleware/auth-guard.ts:28`), dan request lintas-situs tidak bisa menyetel header kustom tanpa preflight.
- **Sesi:** `verifyAccessToken` mem-pin `algorithms: ['HS256']` dan menolak token tanpa `exp` (`apps/api/src/lib/jwt.ts:22-28`); identitas dimuat ulang dari DB (`auth-guard.ts:41-49`) sehingga flag sesi selalu segar.
- **RBAC 403:** `requirePermission` menolak tanpa user, mem-bypass hanya `isSuperAdmin` (`apps/api/src/middleware/rbac.ts:29`), memeriksa keanggotaan aktif + grant per resource/action (`rbac.ts:33-76`).
- **Billing 402 ortogonal:** tidak ada cabang super-admin di `billingGuard` — super-admin tanpa subscription aktif tetap 402 (`apps/api/src/middleware/billing.ts:15,39-41`), sesuai invariant. Satu-satunya jalan keluar billing adalah `BILLING_ENABLED !== 'false'` (`apps/api/src/lib/config.ts:13-16`, `billing.ts:19`) — itu saklar deployment operator, bukan input tenant; smoke/tutorial pilot yang mengklaim 402 harus berjalan dengan billing enabled.
- **Org tidak bisa dipilih bebas:** org dipilih dari header/cookie *hanya* di antara keanggotaan aktif user (`apps/api/src/lib/org-context.ts:24-40`); tanpa pilihan, default = keanggotaan pertama (`org-context.ts:43-53`) — fail-closed untuk state lintas-org (lihat 1.2).
- **Zod strict di dalam handler** (`apps/api/src/lib/validation.ts:9-21`) — field tak terdeklarasi ditolak 400; handler callback wajib persis `{code, state}` (preskripsi SA `plan/sa_0001_publisher-framework.md:132`).

Konsekuensi: callback tidak bisa "hanya dijaga di authorize". SA sudah mewajibkan gate yang sama di kedua endpoint (`sa_0001...md:131-132`, risiko P1-5 di :192) — reviewer menegaskan ini **syarat mengikat**, bukan saran: endpoint callback tanpa `perm('channels','create') + billingGuard` = P1 langsung.

### 1.2 State: tiga pengetatan wajib atas desain SA

SA menyimpan `{orgId, providerConfigId, codeVerifier, createdAt}` dengan TTL 3600 di kunci `oauth:state:tumblr:<state>` (`sa_0001...md:131`). Tiga hal belum aman:

1. **Bind `userId`, bukan hanya `orgId` (P1-1a).** Tanpa `userId`, siapa pun anggota org yang sama berkemampuan `channels:create` bisa menyelesaikan callback atas state yang diterbitkan user lain di org yang sama (*account-linking CSRF* ala login-CSRF: korban diarahkan ke halaman callback FE dengan `code+state` penyerang, FE mem-POST atas sesi korban — CSRF guard lolos justru karena FE sendiri yang menyetel header). Dampaknya terbatas (penyerang se-org memang bisa connect sendiri), tetapi preseden template-store legacy mengikat **org+user** (`agents/security.md:142`) dan biayanya nol. Store wajib `{orgId, userId, providerConfigId, createdAt}`; callback menolak bila `orgId` **atau** `userId` sesi tidak cocok (403).
2. **Single-use harus atomik terhadap konkurensi (P1-1b).** Interface `CacheStore` hanya punya `get/set/delete` terpisah (`packages/domain/src/cache.ts:5-11`) — tidak ada operasi *take*/CAS. Dua callback paralel dengan state sama bisa sama-sama lolos pemeriksaan org bila handler melakukan `get → cek → delete` dengan `await` di antaranya: keduanya membaca nilai sebelum salah satu menghapus. Urutan SA (`sa_0001...md:132` a→b→c→d) benar secara urutan logis, tetapi implementasi wajib menjadikan **hasil `delete()` sebagai gerbang**: setelah verifikasi org/user cocok, `if (!(await store.delete(key))) return 400` — hanya pemenang delete yang boleh exchange. `InMemoryCacheStore.delete` mengembalikan true hanya bila kunci benar-benar terhapus (`packages/domain/src/memory-cache-store.ts:32-34`). Tanpa gerbang ini, replay paralel lolos sampai ke exchange (provider biasanya menolak `code` kedua, tetapi upsert ganda adalah permukaan yang tidak perlu dibuka).
3. **Satu instance bersama + TTL eksplisit (P1-1c).** `CacheStore` saat ini **tidak dipakai `apps/api` sama sekali** (grep di `apps/api/src` = 0 hasil; implementasi hanya di `packages/domain`); pilot adalah pemakai pertama. Wajib: satu instance `InMemoryCacheStore` dibuat sekali di wiring aplikasi dan diinjeksi ke route factory authorisasi/callback — `new` per-request/per-handler akan membuat authorize dan callback tidak pernah bertemu. TTL wajib diteruskan eksplisit `3600`: `set` tanpa `ttlSeconds` berarti **tidak pernah kedaluwarsa** (`memory-cache-store.ts:24-29`). Perilaku kedaluwarsa terbukti oleh test (`packages/domain/src/memory-cache-store.test.ts:17-23`).

Hal lain yang sudah benar pada desain SA dan wajib dipertahankan:

- **Entropi:** `makeOauthState()` legacy = 16 byte CSPRNG (`libraries/providers/kernel/src/domains/social-make-id.ts:13-15`, peringatan 24-bit di :8-11); padanan port `randomToken(16)` = 128-bit via `crypto.getRandomValues` (`apps/api/src/lib/crypto.ts:18-20`). Syarat: panggil dengan argumen byte eksplisit ≥16, jangan andalkan default tanpa sadar, jangan `Math.random`.
- **Timing-safe compare:** tidak diperlukan *bila* state adalah kunci lookup (`entries.get(key)`, `memory-cache-store.ts:12-13`) — pencarian Map berbasis hash, bukan perbandingan string yang bisa di-oracle-waktu. Bila implementor menyimpang ke pola scan-compare atas field tersimpan, ia **wajib** memakai `timingSafeEqualStrings` (`crypto.ts:28-33`). Perbandingan `orgId/userId` bukan rahasia — `===` cukup.
- **Kebocoran via log:** `error-handler` hanya mencatat `error.name` (`apps/api/src/middleware/error-handler.ts:45-47`) dan runner hanya `err.name` (`job-runner.ts:174`). Publisher/handler dilarang meng-log `state`, `code`, URL authorize, body provider, atau token apa pun (detail di §2/P1-3).
- **Kebocoran via URL (FE-mediated callback):** `code+state` tiba di URL query halaman FE (`sa_0001...md:137`). State sudah terhapus sebelum exchange sehingga jendela bocor pendek, tetapi halaman callback tetap memegang `code` yang belum dipakai. P2: scrub query dari address bar segera setelah dibaca (`history.replaceState`), tanpa skrip analytics/pihak-ketiga di halaman itu, header `Referrer-Policy: no-referrer` — lihat P2-3.
- **Multi-instance saat ini:** `InMemoryCacheStore` adalah `Map` per-objek per-proses (`memory-cache-store.ts:9-10`). Authorize di proses A + callback di proses B → `get` null → 400 generik = **fail-closed** (hanya ketersediaan connect yang hilang, sama seperti restart kehilangan state menggantung — SA P2-3, `sa_0001...md:195`). Untuk pilot single-instance lokal ini diterima; syarat keras multi-instance ada di §3.
- **Catatan authorize GET:** SA menulis authorize sebagai GET (`sa_0001...md:131`) — satu-satunya endpoint "mutasi" (menciptakan state) yang lolos CSRF global karena `csrfGuard` melewatkan method aman (`csrf-guard.ts:18`). Responsnya hanya `{url}` dan tidak bisa dibaca lintas-origin, jadi dampaknya kecil, tetapi POST lebih benar secara semantik untuk port baru. Klasifikasi P2-2; bila GET dipertahankan, gate sesi+RBAC+billing tetap wajib dan respons wajib `Cache-Control: no-store`.

---

## 2. Token exchange + publish egress — BOLEH DENGAN SYARAT (P1-2, P1-3)

### 2.1 Host tetap: tidak ada SSRF *bila* konstruksi URL dikunci persis

Legacy Tumblr mengunci semua host secara literal: authorize `https://www.tumblr.com/oauth2/authorize` (`social.adapter.ts:63-68`), token `https://api.tumblr.com/v2/oauth2/token` (:77, :115), user-info `https://api.tumblr.com/v2/user/info` (:91), publish `https://api.tumblr.com/v2/blog/<blog>/posts` (:167). Tidak satu pun berasal dari input org. Port wajib meniru persis — **dilarang** mewarisi pola `safeFetch(m.path)` legacy untuk URL apa pun di jalur pilot (itu permukaan media, §6).

Tiga titik konstruksi yang *user-influenced* dan harus dikunci (P1-2):

1. **`redirect_uri`.** Legacy mengambilnya dari env operator `FRONTEND_URL` (`social.adapter.ts:56-58`) — bukan input org. SA membuka dua sumber: kolom `orgProviderConfigurations.redirectUri` atau turunan `PUBLIC_BASE_URL` (`sa_0001...md:139`). Kolom config org saat ini disimpan **tanpa validasi apa pun** selain panjang ≤2048 (`apps/api/src/routes/integrations.ts:58`; diteruskan mentah di `channel-credentials-service.ts:134,155`). `redirect_uri` tidak pernah di-*fetch* server, jadi ia **bukan SSRF** — tetapi ia adalah tujuan redirect browser yang membawa `?code&state`: org-admin jahat (atau `channels:manage` yang disusupi) bisa menanam origin eksternal dan memanen `code` sesi-connect korban. Syarat mengikat: pilot hanya memakai `redirect_uri` turunan env operator (origin publik FE + path persis `/integrations/social/tumblr`), **atau** bila nilai config dipakai, wajib lolos validasi server: origin sama persis dengan origin publik terkonfigurasi + path persis; tidak lolos → 409 generik, authorize URL tidak diterbitkan. Jangan pernah `safeFetch(redirectUri)` atau menjadikannya base URL.
2. **Parameter authorize wajib ter-encode.** Legacy menyisipkan `client_id` mentah (`social.adapter.ts:64`): `client_id = "x&redirect_uri=https://evil"` adalah injeksi parameter ke URL authorize. `clientId` berasal dari config org terenkripsi (port `channel-credentials-service.ts:232-234`) yang bisa disetel pemegang `channels:manage`. Seluruh nilai query (`client_id`, `scope`, `state`, `redirect_uri`) wajib `encodeURIComponent` (legacy sudah meng-encode `scope`/`redirect_uri` di :66-68, lupa di `client_id`).
3. **`internalId` (nama blog) adalah segmen path.** Legacy menyisipkannya mentah ke path publish (`social.adapter.ts:167`) dan ke subdomain releaseURL (:182). Di port, `internalId` bisa disetel arbitrer ≤128 karakter oleh pemegang `channels:create` lewat `POST /integrations` (`integrations.ts:17`) — bukan hanya dari respons `/v2/user/info` saat connect. Karena host terpin, dampaknya bukan SSRF ke internal, melainkan path-injection di dalam `api.tumblr.com` (mis. `internalId` berisi `/`/`?`/`%2f`) dan subdomain palsu di releaseURL. Syarat: validasi pola nama blog `^[a-z0-9][a-z0-9-]*$` saat connect **dan** sebelum publish (tolak = ERROR generik, transport tidak dipanggil), plus `encodeURIComponent` sebagai pertahanan kedua. Berlaku juga untuk `postId` saat membentuk releaseURL (hanya terima dari respons provider 2xx, bentuk dari id yang divalidasi).

Payload publish juga harus whitelist: hanya `{content: [{type:'text', text}], state: 'published'}` yang dibangun publisher dari `post.content` (paritas `social.adapter.ts:143-164` bagian teks); kunci lain di `post.settings` **diabaikan**, tidak pernah disebar ke body provider.

### 2.2 Kredensial: BYO per-org terenkripsi; env fallback Tumblr terverifikasi tidak ada (LULUS, dengan kunci P1-3)

- Port `resolveChannelCredentials` hanya melayani `type='social'` (`channel-credentials-service.ts:209`), config terikat eksplisit yang scoped `(id, organizationId, enabled)` dan terdekripsi server-side menang (:212-241), lalu env channels-only yang live dan tidak dipersist (:243-251). Urutan dan komentar invariantnya di :187-193.
- Peta env port (`apps/api/src/lib/channel-env-map.ts:15-40`) **tidak memuat `tumblr`**; `getEnvClientInfo` mengembalikan null untuk identifier tak terpetakan (:49-51). Legacy juga tidak: grep `tumblr` di `libraries/nestjs-libraries/src/integrations/channel-env-credentials.ts` = 0 hasil. Jadi pilot terpaksa memakai jalur BYO 4c — sesuai keputusan SA (`sa_0001...md:121`) dan **dilarang** menambah mapping env `tumblr` diam-diam dalam pilot (itu keputusan PM terpisah tentang kredensial aplikasi platform, termasuk pertanyaan boleh-tidaknya token hasil app platform dipersist — SA menolaknya di :212).
- Catatan implementasi: resolver 4c yang ada berbentuk `(orgId, integrationId)` atas baris integration yang sudah ada (:194-208). Endpoint authorize berjalan *sebelum* integration ada, jadi pilot butuh jalur resolve config-by-id baru dengan scoping identik: `(id=configId, organizationId, identifier='tumblr', enabled=true)`, tanpa fallback by-identifier (legacy sudah menghapusnya, `sa_0001...md:22`). Tanpa config valid → 409 generik. Di callback, kredensial di-resolve ulang dari `providerConfigId` yang tersimpan di state (scoped org, re-cek enabled) — `clientId/clientSecret/redirect_uri` **tidak boleh** diterima dari body callback (schema strict hanya `{code, state}`).
- Token akun bukan `credentials.token` (field itu hanya terisi dari env `tokenEnv`, :39,:243-251). Publisher wajib mendekripsi `integrations.token` sendiri (SA `sa_0001...md:86`) dan wajib dispatch berdasarkan `providerIdentifier === 'tumblr'` — publisher pilot yang terpasang sebagai publisher produksi tidak boleh mencoba Tumblr atas integration provider lain.

### 2.3 Kontrak egress S7 untuk publisher (P1-3)

`safeFetch` port adalah yang sudah lulus re-review S1–S6; risiko pilot murni di sisi pemanggil (S7, `plan/security_0001_safefetch-rereview.md:106-111`). Fakta load-bearing: bila `deps.fetchImpl` disetel, transport undici ter-pin **digantikan sepenuhnya** (`apps/api/src/lib/safe-fetch.ts:309-323`; jalur default undici di :315-323) — inilah footgun yang oleh re-review dicatat sebagai P2-R2 (:94) dan oleh S7 dikunci untuk wiring produksi. Pola pemakai produksi yang sudah ada mendisiplinkannya lewat deps test-only (`apps/api/src/services/webhook-dispatch-service.ts:25-32,90-102`; `stock-import-service.ts:80-88`) — publisher wajib pola yang sama atau lebih ketat:

1. Jalur produksi publisher memanggil hanya `safeFetch` dengan host literal §2.1; **tidak ada** `fetchImpl`/`resolveImpl` yang diinjeksi di wiring produksi (titik wiring pilot adalah konstruksi publisher di startup, bandingkan `apps/api/src/index.ts:27-32` yang hari ini belum memasang publisher apa pun — default `UnconfiguredPostPublisher` gagal jujur, `job-runner.ts:45-46`). Grep gate penerimaan: pemindaian konstruksi publisher produksi = 0 `fetchImpl`; injeksi fake hanya di test.
2. `timeoutMs` dan `maxBytes` **eksplisit** di setiap panggilan (exchange/info/publish), body berupa string (`URLSearchParams`/JSON ter-serialisasi) — bukan stream/FormData (media digerbang §6).
3. Respons non-2xx — **termasuk 3xx yang dikembalikan `safeFetch` untuk POST** (`safe-fetch.ts:372-380`, kebijakan S2) — diperlakukan gagal *sebelum* parse JSON. Legacy mem-parse tanpa cek status (`social.adapter.ts:76-94`); port tidak boleh meniru: `id` hanya dibaca dari body 2xx.
4. `allowLoopbackHttp` tidak pernah `true`; `SSRF_ALLOWED_PRIVATE_CIDRS` deployment multi-tenant tetap unset (S7 butir 3,7).
5. Error yang dilempar publisher tidak boleh memuat token, `client_secret`, `code`, URL, atau body provider; log handler/runner tetap hanya `error.name` (`error-handler.ts:46`, `job-runner.ts:174`) dan pesan user generik (`job-runner.ts:25-26`).
6. Bukti HTTPS/sertifikat dan pinning connect-time sudah terverifikasi di library (`security_0001_safefetch-rereview.md:80-85`); acceptance pilot menambah satu test pemanggil: transport fake membuktikan ketiga URL persis literal di atas dan header `Authorization` hanya terkirim ke `api.tumblr.com`.

---

## 3. Refresh-token rotation — BOLEH DENGAN SYARAT single-instance (P1-4)

### 3.1 Mengapa race ini nyata

Tumblr memutar refresh-token (`social.adapter.ts:111-132`, dengan fallback mempertahankan refresh lama bila provider tidak mengembalikan baru di :129). Skenario dua-proses yang dinilai eksplisit:

1. P1 dan P2 sama-sama membaca pasangan lama `(A0, R0)`.
2. Keduanya mempresentasikan `R0` ke grant `refresh_token`. Yang pertama menerima `(A1, R1)` dan `R0` mati di sisi provider; yang kedua menyajikan kredensial yang sudah terotasi — pada provider dengan reuse-detection ini bisa **mencabut seluruh rantai token** (channel mati total sampai reconnect).
3. Siapa pun yang *persist terakhir* menang di DB — bila P2 menyimpan pasangan basi/objek hasil grant-nya setelah P1, DB menunjuk token yang sudah tidak valid di provider.

Legacy tidak punya lock sama sekali — hanya gate `refreshNeeded/disabled/deleted` (`libraries/nestjs-libraries/src/integrations/refresh.integration.service.ts:37-43`) dan persist tanpa syarat (`refresh.integration.service.ts:76-88`; upsert repository hanya berdasar unique org+internalId, `libraries/nestjs-libraries/src/database/prisma/integrations/integration.repository.ts:289-295`). Mitigasi legacy adalah serialisasi pool Inngest, yang tidak ada di port.

### 3.2 Kecukupan untuk port in-process saat ini — cukup bila tiga syarat dipenuhi

Kondisi port hari ini menguntungkan: satu proses, runner memproses batch **berurutan** (`job-runner.ts:236-241`) di balik flag anti-tumpang-tindih (`job-runner.ts:214-217,244`), satu instance runner di wiring startup (`index.ts:27-33`). Race tersisa di dalam satu proses adalah publisher vs `PATCH /integrations/:id` manual (update tanpa syarat apa pun, `integration-service.ts:169-190`). Mitigasi SA (mutex per-integration + persist-sebelum-retry + CAS `updatedAt`, `sa_0001...md:188`) **cukup untuk pilot dengan tiga penajaman mengikat**:

1. **Lock menutupi seluruh operasi publish per-integration, dan penunggu membaca ulang.** Mutex dipegang dari sebelum percobaan publish pertama sampai sesudah persist hasil refresh (bukan hanya membungkus panggilan grant). Pemanggil yang menunggu lock wajib **membaca ulang baris integration setelah lock diperoleh** dan memakai pasangan DB terkini — snapshot `integration` yang diteruskan runner (`job-runner.ts:128`) bisa basi persis selama menunggu. Tanpa re-read ini, single-flight hanya mengurangi race, tidak menutupnya.
2. **Persist sebelum retry, dari DB.** Setelah grant refresh berhasil: enkripsi pasangan baru → persist → *baru* publish ulang satu kali (paritas legacy yang membaca ulang dari DB, `sa_0001...md:55`). Publish ulang memakai nilai yang terbaca dari DB pasca-persist. Crash di antara grant dan persist = `R0` sudah mati di provider tetapi DB masih `R0` → refresh berikutnya gagal → `refreshNeeded=true` → reconnect manual. Itu kehilangan ketersediaan channel, bukan kebocoran — diterima untuk pilot, dan jendelanya dibuat sekecil mungkin dengan persist sebagai aksi pertama setelah grant (tanpa log/await lain di antaranya).
3. **CAS atas ciphertext refresh lama, bukan hanya `updatedAt`.** SA mengusulkan CAS `updatedAt` (`sa_0001...md:188`; kolom `$onUpdateFn` di `packages/db/src/schema/channels.ts:61`) — resolusi `timestamp_ms` berarti dua tulis dalam milidetik yang sama dapat berbagi nilai `updatedAt`, sehingga CAS bisa lolos palsu tepat pada race yang ingin ditutup. Kunci versi yang kuat sudah tersedia gratis: ciphertext tersimpan berubah pada setiap enkripsi (IV acak, `apps/api/src/lib/encryption.ts:14-24`). Update wajib bersyarat `id + organizationId + refreshToken = <ciphertext terbaca> + deletedAt IS NULL` (ditambah `updatedAt` terbaca bila mau). Baris terpengaruh 0 → publisher **abort**: baca ulang pasangan DB terkini; jangan publish dengan token hasil grant yang gagal persist, dan jangan menimpa. Set `refreshNeeded=true` saat refresh gagal juga bersyarat ciphertext yang sama.

### 3.3 Syarat keras sebelum multi-instance / Cloudflare (Phase 9) — hard gate

Mutex in-process dan CAS-DB **tidak** cukup lintas proses: CAS mencegah penimpaan di DB, tetapi tidak mencegah P2 menyajikan `R0` yang sudah terotasi ke provider lebih dulu (langkah 2 di §3.1 sudah terlanjur terjadi sebelum CAS sempat menolak). Sebelum pilot boleh berjalan multi-instance, wajib terpenuhi dan **di-review ulang oleh security**:

1. Lock terdistribusi per-integration (lease DB/DO/antrean dengan kunci konkurensi per-integration) yang diperoleh **sebelum** panggilan grant provider, dengan lease > timeout grant dan token pemilik saat release.
2. Re-read pasangan kredensial setelah lock diperoleh; publish pertama selalu dengan pasangan DB terkini.
3. Persist CAS ciphertext (§3.2 butir 3) di dalam lease yang sama.
4. Gagal memperoleh lock = publish gagal jujur (ERROR), **tidak** memanggil provider dengan token tebakan.
5. `CacheStore` KV Phase 9 yang eventual-consistent tidak dihitung sebagai lock; state OAuth yang dipindah ke KV juga sebaiknya memakai kunci ter-hash (sha256 atas state) agar dump KV tidak langsung memberi capability yang bisa dipakai — keputusan gate Phase 9.

---

## 4. Pengetatan runner — BOLEH DENGAN SYARAT (P1-5); jalur `PUBLISHED` lain LULUS

### 4.1 Masalah hari ini terverifikasi

`PublishResult` mengizinkan kedua field bukti absen (`apps/api/src/services/post-publisher.ts:7-10`), dan runner menandai `PUBLISHED` untuk hasil apa pun — `releaseURL` hanya disalin bila ada, `releaseId` tidak pernah ditulis (`apps/api/src/services/job-runner.ts:128-146`; grep `releaseId` di file itu = 0). Publisher `{}` hari ini menghasilkan `PUBLISHED` tanpa bukti eksternal apa pun. Ini persis celah §2.2 SA butir 3.

### 4.2 Urutan tulis yang aman: satu UPDATE atomik

Pengetatan wajib pilot (penajaman atas `sa_0001...md:151`):

- **Validasi sebelum UPDATE apa pun:** `releaseURL` wajib string non-kosong yang ter-parse sebagai URL `https:`; untuk kontrak Tumblr `externalId` juga wajib non-kosong (publisher Tumblr sendiri sudah melempar bila provider tidak mengembalikan id, `social.adapter.ts:174-177` — runner tidak boleh lebih longgar dari publisher-nya). Tanpa bukti → lempar error di dalam `try` yang sama sehingga jalur tangkap yang ada menandai `ERROR` + notifikasi `post_failed` + webhook `post.failed` (`job-runner.ts:172-208`) dan **tidak** pernah menyentuh `post.published`.
- **Satu UPDATE berisi ketiganya:** `SET state='PUBLISHED', releaseURL=<...>, releaseId=<externalId>, error=null` dengan guard lama `id + organizationId + state='PUBLISHING'` (`job-runner.ts:130-146`). SQLite mengeksekusi satu statement secara atomik — tidak ada jendela teramati di mana post berstatus `PUBLISHED` tanpa bukti.
- **Tulis terpisah adalah pola yang salah:** `releaseId` sebelum `PUBLISHED` meninggalkan baris `PUBLISHING`+bukti saat crash (aman dari tampak-selesai, tetapi mengundang recovery yang keliru); sesudah `PUBLISHED` meninggalkan post tampak-selesai tanpa `releaseId` pada crash — persis penyakit yang ditutup pilot. Baris `updated.length === 0` tetap melempar (`job-runner.ts:147-149`); UPDATE `ERROR` di jalur tangkap juga berguard `PUBLISHING` (:181-188) sehingga klaim yang berubah tidak bisa ditimpa.

### 4.3 Jendela crash → duplikat: diterima untuk pilot, dengan fakta port yang lebih sempit dari SA

Alur: claim `QUEUE→PUBLISHING` (:57-72) → `ledgerStart` mencatat intent *sebelum* publisher dipanggil (:74-90, dipanggil di :109, publisher di :128) → POST provider → UPDATE bukti. Bila proses mati setelah POST berhasil tetapi sebelum UPDATE: post **terjebak `PUBLISHING`**, bukan kembali ke `QUEUE` — tick hanya memilih `QUEUE` (:219-232) dan transisi user `PUBLISHING→PUBLISHING` saja (`apps/api/src/lib/post-state.ts:13`). Jadi pada kode port saat ini **tidak ada duplikat otomatis**; risiko duplikat hanya muncul bila operator/runbook me-reset post `PUBLISHING` basi ke `QUEUE` secara membabi-buta. Syarat operasional pilot: runbook reset basi wajib memeriksa blog Tumblr terlebih dahulu (ledger `running` yang menggantung adalah jejak intent-nya), dan klaim "aman volume-tinggi" tetap digerbang keputusan tabel `publish_attempts` oleh PM (SA P1-3, `sa_0001...md:190`). Jangan mengarang header idempotency yang tidak dibuktikan provider mendukung.

### 4.4 Audit semua jalur penerbit `PUBLISHED` — nihil jalur lain

Diverifikasi dengan grep atas `apps/api/src` (non-test):

- Literal `state: 'PUBLISHED'` pada update produksi **hanya satu**: `job-runner.ts:133`.
- Jalur PATCH user tidak bisa menerbitkan: `assertTransition` hanya mengizinkan `PUBLISHED→PUBLISHED` (`post-state.ts:8-14`), ditegakkan di `post-service.ts:240-242`, dan target state lain dari input tetap melewati assertion yang sama (:261-273). State awal pembuatan hanya `DRAFT|QUEUE` (`post-state.ts:26-28`).
- `campaign-service` hanya mengubah `campaignId` pada post (:233-237, :291-301), tidak pernah `state`.
- Sisanya adalah fixture test yang menyisipkan baris `PUBLISHED` langsung — bukan jalur produksi.

Satu-satunya choke point adalah runner; pengetatan §4.2 cukup. (Residu P2 lama: notifikasi dikirim *setelah* commit `PUBLISHED` (:150-159) — bila `notify` melempar, jalur tangkap mencoba `ERROR` yang berguard sehingga tidak menimpa `PUBLISHED`, tetapi notifikasi gagalnya bisa terkirim kontradiktif. Perilaku lama, di luar cakupan pilot — P2-5.)

---

## 5. Penyimpanan token di integrations — LULUS (syarat implementasi P1-6)

Jawaban atas pertanyaan "plaintext vs terenkripsi": **terenkripsi di port, sama seperti legacy.** Buktinya berlapis:

- **Schema memang teks polos** — `token` not-null dan `refreshToken` nullable sebagai `text` (`packages/db/src/schema/channels.ts:54,57`). Enkripsi adalah properti *writer*, bukan kolom; karena itu satu-satunya pertanyaan adalah: apakah ada writer produksi yang menyimpan mentah?
- **Port:** `IntegrationService.create` mengenkripsi token dan refresh sebelum insert (`apps/api/src/services/integration-service.ts:111-114,126-127`); `patch` mengenkripsi keduanya (:162-174). Kredensial config org juga terenkripsi (`channel-credentials-service.ts:91-106`) dan didekripsi hanya server-side (:225-237). Formatnya `v2:` + AES-256-GCM IV acak 12 byte (`apps/api/src/lib/encryption.ts:3-25`), kompatibel format legacy. `decryptSecret` **menolak nilai non-`v2:`** (:28-30) — token plaintext yang terselip lewat jalur lain gagal tertutup (melempar generik), tidak pernah terpakai.
- **Legacy:** repository mengenkripsi token dan refreshToken dengan `AuthService.fixedEncryption` sebelum upsert, dengan komentar eksplisit "Encrypt token and refreshToken at rest" (`libraries/nestjs-libraries/src/database/prisma/integrations/integration.repository.ts:283-287`) — rute per-org/legacy yang sama dengan SSOT (`agents/security.md:62-80`; model satu-kunci, isolasi oleh scoping query, bukan kunci per-org).
- **Respons HTTP tidak membocorkan:** metadata integration hanya `hasToken/hasRefreshToken` boolean (`integration-service.ts:41-67`); config hanya `hasClientId/hasClientSecret` (`channel-credentials-service.ts:46-63`).
- Grep writer produksi: satu-satunya `insert(integrations)`/`update(integrations)` non-test ada di `integration-service.ts` (:118, :170, :198 soft-delete) — semuanya melalui enkripsi di atas. Insert plaintext hanya ada di fixture test.

Karena itu **tidak ada temuan plaintext dan tidak perlu perubahan schema** — kesimpulan SA §3.4 (`sa_0001...md:160`) terverifikasi benar. Syarat mengikat P1-6 menempel pada kode pilot yang *belum ada*: callback meng-upsert lewat jalur service yang mengenkripsi (tambah method upsert di `IntegrationService` yang memakai `encryptSecret` yang sama, atau handler mengenkripsi sebelum tulis) — **dilarang** `db.insert(integrations)` mentah dari route/publisher. Catatan: `IntegrationService.create` yang ada melempar 409 untuk `internalId` duplikat (:138-140), jadi reconnect blog yang sama membutuhkan jalur upsert eksplisit, bukan adaptasi diam-diam. Pilot juga dilarang menyimpan token/secret apa pun ke `additionalSettings`/`customInstanceDetails`/`profile` — nilai-nilai itu diekspos apa adanya oleh `toMetadata` (:53,60-62). Kunci enkripsi publisher harus berasal dari sumber yang sama dengan writer (derivasi `getEncryptionKey`, `apps/api/src/lib/config.ts:23-41` — fail-closed tanpa `ENCRYPTION_KEY` valid, tanpa fallback JWT/env AI).

---

## 6. Milestone media — gate terpisah (dilarang masuk pilot)

### 6.1 Larangan untuk pilot teks

Legacy meneruskan media lewat `safeFetch(m.path)` ke blob lalu FormData (`social.adapter.ts:149-159,146,161-164`) — `m.path` adalah URL hasil resolusi legacy. Port belum punya resolusi media untuk post (SA §2.2 butir 4, `sa_0001...md:99`); kolom `posts.image` ada (`packages/db/src/schema/scheduling.ts:43`) tetapi tidak diresolve siapa pun. Karena itu pilot mengikat:

- Publisher pilot **menolak** post yang membawa media (`posts.image` non-kosong, atau media apa pun pada `settings`) dengan error generik → `ERROR` + notifikasi. Dilarang dua perilaku lain: (a) meneruskan URL/path media apa pun ke `safeFetch`/`readBlob`, (b) mempublikasikan teks-saja secara diam-diam sambil membuang media (status menjadi bohong).
- Test penerimaan pilot wajib membuktikan penolakan ini dengan transport hit = 0.

### 6.2 Syarat persis milestone media (dibuka hanya setelah security review baru menandatangani butir-butir ini)

1. **Resolusi path→blob server-side saja.** Input media dari post hanya boleh berupa *file id* yang disimpan di `posts.image`; publisher me-resolve lewat lookup scoped org dari `post.organizationId` hasil klaim (pola `FileService.scopedFile`, `apps/api/src/services/file-service.ts:99-107`, dan baca-blob hanya dari `row.path` sesudah lookup, :202-212). File lintas-org/soft-deleted = gagal generik. `row.path` adalah kunci buatan server `<orgId>/<id>.<ext>` (`apps/api/src/lib/media-storage.ts:67-81`) yang lolos `SAFE_KEY` + guard traversal (:48-65) — segmen org pada path wajib sama dengan org baris. Tidak ada titik di mana string dari `posts.image`/`settings` diteruskan mentah ke `safeFetch` atau `readBlob`.
2. **Jenis berkas dari server, bukan ekstensi user.** Tipe diambil dari baris file (`type`/`metadata.mimeType`) dan wajib anggota whitelist bersama `ALLOWED_MIME_TYPES` (`media-storage.ts:9-14`) yang dipotong ke tipe yang benar-benar didukung Tumblr pada milestone itu. Klasifikasi legacy berbasis `m.path.endsWith('.mp4')` (`social.adapter.ts:155`) dilarang ditiru. Blob yang di-append dibangun publisher sebagai `Blob([bytes], {type: <mime baris>})`.
3. **Batas ukuran sebelum baca penuh.** `readBlob` memuat seluruh file ke memori (`media-storage.ts:83-88`); karena itu penolakan wajib terjadi dari metadata DB (`fileSize`, `file-service.ts:141`) **sebelum** `readBlob`: per-file ≤ min(cap upload deployment `getMaxFileSizeBytes`, cap transfer yang ditetapkan milestone), jumlah media per post dibatasi eksplisit (angka ditetapkan milestone dari batas provider, bukan tak-hingga dari JSON settings), dan total payload dianggarkan terhadap konkurensi runner serial. `maxBytes` pada `safeFetch` hanya membatasi *respons* provider — tidak boleh dikacaukan sebagai batas upload.
4. **Multipart hanya lewat transport terpin yang terbukti.** Pembuktian wajib test integrasi lokal (server tangkap tiruan, injeksi resolver hanya di test) bahwa body FormData sampai utuh dengan boundary + header `Authorization` benar melalui `undiciSafeFetch` di runtime Bun — legacy menyelesaikan ini dengan normalisasi manual (`sa_0001...md:148` menunjuk `social-base.ts:84-119`); jangan mengasumsikan, buktikan. Semua respons 3xx pada POST publish diperlakukan gagal (FormData stream tidak dapat dipakai ulang untuk redirect 307/308), `timeoutMs` eksplisit, `fetchImpl` produksi tetap 0 (S7).
5. **Whitelist isi.** Teks ≤ batas panjang adapter (4096 karakter, `social.adapter.ts:52-54`), alt-text dan kunci settings lain hanya yang dienumerasi milestone; tidak ada penyebaran settings mentah ke payload provider.
6. **Bukti sama seperti pilot.** `releaseURL`+`externalId` wajib dari respons 2xx; kegagalan upload sebagaian = `ERROR` utuh, tidak ada `PUBLISHED` parsial.
7. **Gate prosedural.** Implementasi media tidak digabung ke branch/commit pilot teks; ia dibuka sebagai milestone dengan review security ini sebagai prasyarat tertulis, dan bukti test butir 1–6 dilampirkan pada review tersebut.

---

## 7. Tabel temuan

### P0 — tidak ada

Tidak ditemukan jalur lintas-org, bypass total gate, atau kebocoran secret pada desain/kode yang diaudit. Auth sesi port mem-pin HS256 + `exp` wajib (`jwt.ts:22-28`), dan tidak ada env AI-key fallback yang disentuh pilot (invarian SSOT `agents/security.md:7-20` tidak berubah oleh desain ini).

### P1 — syarat mengikat sebelum commit pilot

| ID | Temuan (butir) | Lokasi bukti | Syarat mengikat (ringkas) |
|---|---|---|---|
| P1-1 | State callback tidak terikat user, single-use non-atomik, dan `CacheStore` belum ter-wiring; TTL bisa abadi bila tak diteruskan (1) | Desain store SA `sa_0001...md:131`; interface tanpa operasi atomik `packages/domain/src/cache.ts:5-11`; `set` tanpa TTL = abadi `memory-cache-store.ts:24-29`; grep `CacheStore` di `apps/api/src` = 0 | Store `{orgId,userId,providerConfigId,createdAt}` TTL 3600 eksplisit; verifikasi org+user cocok lalu `delete()`-return = gerbang exchange; satu instance bersama di wiring app |
| P1-2 | Konstruksi URL authorize/publish menerima nilai org tanpa validasi/encoding: `redirectUri` config, `client_id` mentah, `internalId` arbitrer (2) | `redirectUri` bebas `apps/api/src/routes/integrations.ts:58`, `channel-credentials-service.ts:134`; `client_id` tak ter-encode `social.adapter.ts:64`; `internalId` bebas `integrations.ts:17`, dipakai mentah `social.adapter.ts:167,182` | Host literal; `redirect_uri` dari env operator atau allowlist origin+path persis (gagal = 409); `encodeURIComponent` semua param; validasi pola nama blog + encode segmen path/subdomain |
| P1-3 | Publisher baru adalah pemakai `safeFetch` produksi pertama di jalur publish — footgun `fetchImpl` mematikan pinning secara diam-diam (2) | Penggantian transport `safe-fetch.ts:309-323`; kontrak S7 `plan/security_0001_safefetch-rereview.md:106-111`; wiring produksi `apps/api/src/index.ts:27-32` | Hanya `safeFetch` host literal, tanpa `fetchImpl/resolveImpl` di wiring produksi (grep gate); `timeoutMs`+`maxBytes` eksplisit; body string; non-2xx termasuk 3xx = gagal sebelum parse; tidak ada token/`code`/body provider di log/error |
| P1-4 | Race rotasi refresh-token dalam satu proses masih bisa ditabrak `PATCH` manual; CAS `updatedAt` SA resolusi-ms terlalu lemah (3) | Urutan SA + CAS `updatedAt` `sa_0001...md:188`; kolom ms `packages/db/src/schema/channels.ts:61`; `PATCH` tanpa syarat `integration-service.ts:169-190`; legacy tanpa lock `refresh.integration.service.ts:37-88` | Mutex per-integration menutupi seluruh publish; penunggu re-read DB; persist pasangan baru **sebelum** retry; CAS atas ciphertext refresh lama scoped org; CAS 0 = abort + re-read, jangan publish dengan grant tak terpersist; tepat satu percobaan refresh |
| P1-5 | Runner menandai `PUBLISHED` tanpa bukti; `releaseId` tak pernah ditulis (4) | `apps/api/src/services/post-publisher.ts:7-10`; `apps/api/src/services/job-runner.ts:128-146` | Validasi `releaseURL` https non-kosong + `externalId` non-kosong **sebelum** update; satu UPDATE atomik `state+releaseURL+releaseId` berguard `PUBLISHING`+org; tanpa bukti = jalur `ERROR` yang ada |
| P1-6 | Callback pilot adalah writer token baru — bila insert mentah, satu-satunya jalur plaintext adalah yang baru dibuat sendiri (5) | Schema teks `channels.ts:54,57`; writer aman existing `integration-service.ts:111-127,162-174`; `decryptSecret` menolak non-`v2:` `encryption.ts:28-30`; preskripsi upsert SA `sa_0001...md:132` | Upsert wajib lewat jalur service yang mengenkripsi `v2:` (tambah method upsert di service); dilarang insert mentah dari route/publisher; token tidak disimpan di `additionalSettings/customInstanceDetails/profile` |
| P1-7 | Post ber-media pada pilot berisiko diteruskan sebagai URL fetch arbitrer atau dibuang diam-diam (6) | Legacy `safeFetch(m.path)` `social.adapter.ts:152`; port tanpa resolusi media `sa_0001...md:99`; kolom `posts.image` `scheduling.ts:43` | Pilot menolak post ber-media (`posts.image`/`settings` media) → `ERROR` generik; transport hit = 0 dibuktikan test; media hanya lewat gate §6 |

### P2 — hardening tercatat, tidak memblokir pilot

| ID | Catatan | Lokasi / tindak lanjut |
|---|---|---|
| P2-1 | `codeVerifier` pada store SA adalah dead state: Tumblr legacy tidak memakai PKCE (challenge tidak dikirim saat authorize, verifier tidak dikirim saat exchange) | `sa_0001...md:131` vs `social.adapter.ts:60-86`. Hapus field dari store pilot; klaim PKCE hanya bila dibuktikan smoke. |
| P2-2 | Authorize sebagai GET adalah mutasi yang lolos CSRF; `CacheStore` in-memory tak berpenjaga jumlah entri (pengguna berizin+billing bisa membanjiri hingga TTL) | `csrf-guard.ts:18`; `memory-cache-store.ts:9-10,24-29`. Pilot: utamakan POST authorize; bila GET dipertahankan wajib `Cache-Control: no-store`. Pertimbangkan cap/prune per-user atau per-org pada milestone berikutnya. |
| P2-3 | `code+state` singgah di URL query halaman callback FE | `sa_0001...md:137`. Scrub via `history.replaceState` segera setelah dibaca; tanpa analytics/pihak-ketiga di halaman itu; `Referrer-Policy: no-referrer`. |
| P2-4 | Jendela crash meninggalkan `PUBLISHING` menggantung; reset membabi-buta ke `QUEUE` akan menduplikat post | `job-runner.ts:57-72,219-232`. Runbook: periksa blog + ledger `running` (`job-runner.ts:74-90`) sebelum reset manual. Tabel `publish_attempts` = keputusan PM fase lanjut (SA `sa_0001...md:190`). |
| P2-5 | Notifikasi pasca-commit bisa kontradiktif bila `notify` melempar sesudah `PUBLISHED` tertulis | `job-runner.ts:150-209`. Perilaku lama; jangan dirombak dalam pilot selain gerbang bukti P1-5. |
| P2-6 | Residu S7 warisan tetap terbuka sebagai backlog library, bukan blocker pilot | NAT64 `/48` dsb. di `plan/security_0001_safefetch-rereview.md:93-100`. Pilot tidak menambah permukaan baru ke residu ini bila P1-3 dipatuhi. |
| P2-7 | Batas panjang teks Tumblr (4096) sebaiknya dicek di publisher sebelum transport, bukan mengandalkan penolakan provider | `social.adapter.ts:52-54`. Murah; masukkan ke kontrak publisher teks. |

---

## 8. Checklist acceptance keamanan untuk PM (tambahan atas skenario SA §8)

SA §8 (`sa_0001...md:258-266`) sudah mencakup isolasi org, matriks gate 402/403, replay state, kejujuran status, refresh, dan copy terlihat. Review ini menambahkan yang mengikat sebelum tutorial/pilot dinyatakan lolos:

1. **Konkuren state:** dua callback paralel berkode sama → tepat satu exchange mencapai transport fake; yang kedua 400. Replay sekuensial setelah sukses → 400.
2. **Lintas-user se-org:** state diterbitkan user A dipakai callback user B (org sama, sesi berbeda) → 403 (P1-1a).
3. **Matriks gate lengkap di kedua endpoint:** tanpa sesi 401; tanpa `channels:create` 403; tanpa subscription 402; POST cookie-auth tanpa `x-csrf-token` 403; super-admin tanpa subscription tetap 402 di callback.
4. **State kedaluwarsa** (TTL pendek di test) → 400 generik dan transport exchange hit = 0.
5. **URL:** `redirectUri` config di luar allowlist → 409 dan tidak ada authorize URL; `clientId` berisi `&` ter-encode; `internalId` berisi `/`,`?`,`%2f` → publish `ERROR` dan transport hit = 0.
6. **Egress:** ketiga URL literal persis (§2.1); konstruksi publisher produksi tanpa `fetchImpl` (grep); respons 3xx dan non-2xx → `ERROR` tanpa `PUBLISHED`; tidak ada `state/code/token/client_secret` pada tangkapan log test.
7. **Refresh:** skenario provider 401→refresh→sukses membuktikan urutan *persist mendahului* publish kedua (tunggal dalam fake provider); dua publish konkuren atas integration sama memicu tepat satu grant refresh; simulasi `PATCH` di tengah memicu CAS-0 → publisher abort/re-read dan tidak menimpa pasangan yang lebih baru; refresh gagal → `refreshNeeded=true`, post `ERROR`, notifikasi `post_failed`.
8. **At-rest:** setelah callback, nilai DB `token`/`refreshToken` berawalan `v2:`; respons GET integration tetap metadata-only.
9. **Runner:** publisher `{}` dan publisher tanpa `externalId` → post `ERROR`, tidak ada webhook `post.published`, tidak ada `releaseURL/releaseId` terisi; publisher valid → ketiganya (`state`, `releaseURL`, `releaseId`) terisi dalam satu langkah.
10. **Media pilot:** post dengan `posts.image` berisi URL publik maupun URL privat → `ERROR`, transport hit = 0 (bukan terbit teks-saja).

## Penutup

Desain SA memilih kandidat yang benar untuk fondasi OAuth2 (host tetap, `post()` menolak tanpa postId, tanpa env fallback) dan pola gate port cukup kuat untuk menggendongnya. Seluruh P1 di atas adalah pengetatan implementasi yang murah dan terukur — tidak satu pun menuntut perubahan schema atau membatalkan pilot. Syarat yang benar-benar membatasi masa depan ada dua dan keduanya eksplisit: **refresh lintas-proses butuh lock terdistribusi sebelum grant provider (§3.3)**, dan **media butuh review baru (§6)**. Selama keduanya dihormati sebagai gate, pilot teks boleh berjalan.
