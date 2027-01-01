---
name: web-api-security
description: Review keamanan read-only Postmill (forward agents/security.md) — gate billing 402 vs RBAC 403, CSRF route cookie-auth + DTO whitelist, safeFetch/SSRF, EncryptionService v2: dan tidak ada env AI fallback, JWT HS256/exp + sesi/refresh rotation, ProviderKernel sole-path + lifecycle versi, isolasi lintas-org, chokepoint NotificationService, throttling, secret/PII di log/Sentry. Wajib untuk agent security bila risk High.
---

# Web API Security (Postmill, review read-only)

Dipakai agent security bersama `postmill-platform-domain`. SSOT detail: `agents/security.md` — skill ini me-forward checklistnya. Output `plan/security_<domain>_<NNNN>_<slug>.md` berisi finding P0/P1/P2 + rekomendasi. DILARANG edit produk, DILARANG uji eksploitasi destruktif, DILARANG sentuh production dalam bentuk apa pun (target hanya kode + probe read-only aman ke lokal/dev/staging yang disediakan PM).

## Permukaan yang wajib diperiksa

- **Gate akses ortogonal**: billing `@CheckPolicies` → **402**, RBAC `@RequirePermission` → **403**; `isSuperAdmin` bypass RBAC **bukan** billing. Route sensitif tanpa gate yang disengaja, atau gate hanya di FE, = temuan. Throttling (`ThrottlerBehindProxyGuard`, `API_LIMIT`) efektif; CopilotKit `/chat` tergate policy+budget.
- **Registrasi auth/CSRF**: setiap controller cookie-auth mutating masuk `authenticatedController` (auto Auth+CSRF) — controller terdaftar di `controllers` langsung tanpa middleware setara = celah. Global ValidationPipe `whitelist + forbidNonWhitelisted` — field tak terdeklarasi harus 400, bukan diam-diam diterima/dibuang.
- **Outbound HTTP/SSRF**: semua URL user-influenced lewat `safeFetch` (`libraries/nestjs-libraries/src/dtos/webhooks/safe.fetch.ts`) — grep bare `fetch(` atas URL input; `SSRF_ALLOWED_PRIVATE_CIDRS` hanya opt-in eksplisit self-hosted, bukan default terbuka.
- **Secrets & enkripsi**: semua secret at rest lewat `EncryptionService` (AES-GCM `v2:`); baca per-org vs `AuthService.fixedEncryption` global tidak tertukar untuk satu row (single-key model — isolasi lintas-org oleh query scoping, bukan key per-org yang dikarang); tidak ada secret plaintext di DB/log/Sentry/bundle FE. **`NOT_SECURED` tidak aktif di production** (toggle dev-only helmet/HSTS/cookie).
- **JWT & sesi**: verifikasi pin `algorithms: ['HS256']` (tanpa `none`/alg-confusion), token session-auth wajib `exp` (legacy exp-less ditolak), refresh rotation di `Session` (reuse hash terotasi → revoke), logout mencabut; ID/secret dari CSPRNG.
- **AI & provider**: **tidak ada env `OPENAI_API_KEY`/AI-key fallback di jalur mana pun** (utility/generator/agent/mcp) — org tanpa active provider = AI off; key hanya `AIOrgProviderConfig` terenkripsi. **ProviderKernel satu jalur** (`ProviderResolutionService`): grep jalur resolusi paralel/registry legacy yang dihidupkan lagi; lifecycle version dihormati (deprecated tolak write baru, retired 410). Channel credentials: per-org menang, fallback env hanya channels + tidak dipersist, funnel `IntegrationManager.getClientInformation`.
- **Isolasi lintas-org (IDOR)**: setiap query service/repository memfilter org/user dari konteks auth — mengutak-atik ID org/post/channel/credential di body/params/path tidak boleh menembus org lain; role (matrix 18×5) dicek backend per aksi, bukan hanya sembunyi UI. Cross-domain read lewat service pemilik, bukan repository-nya.
- **XSS & input FE**: data user dirender sebagai teks; `dangerouslySetInnerHTML` hanya bila spec eksplisit + sanitasi terbukti; URL input divalidasi skema. Pesan error API tidak dirender mentah ke user (bocor internal = temuan copy).
- **Notifikasi & audit**: user-facing hanya `NotificationService` (feature code memanggil `EmailService` langsung = temuan); aksi kritis (ubah credential/provider, keputusan gate, publish) teraudit tanpa secret/PII; scrubber Sentry backstop — capture sensitif dimatikan di sumber.
- **Infra sesi**: blocking Redis hanya di `duplicate()` (bukan `ioRedis` bersama); id idempotency Inngest event-unique (id konstan = black-hole reschedule, permukaan DoS/kehilangan job).

## Cara verifikasi

- Baca kode guard/middleware/DTO/service/repository/auth/provider + grep pola mentah (`fetch(` atas url input, `EmailService` di feature, env AI key fallback, `algorithms` tanpa pin, `rejectUnauthorized`/TLS dimatikan, token di storage FE, controller tanpa registrasi auth).
- Probe read-only aman ke lokal/dev/staging dari PM: tanpa token, token org/role lain, route billing/RBAC tanpa hak (harus 402/403 di backend), mutasi cookie-auth tanpa token CSRF (harus ditolak), org tanpa AI provider (AI harus off) — semua non-destruktif, catat status.
- Klasifikasi: P0 (lintas-org/bypass total gate/auth, secret bocor, AI fallback hidup), P1 (bypass parsial CSRF/gate, SSRF satu jalur, IDOR terbatas), P2 (hardening/saran). P0/P1 wajib diputuskan PM (fix + re-audit) sebelum commit; P2 tercatat boleh lanjut.

## Batasan

- Kredensial uji hanya dari PM; jangan commit secret/token apa pun ke laporan/repo; jangan cetak isi `.env`.
- Fix dieskalasi ke PM untuk didelegasikan ke Dev FE/BE/DevOps — agent security tidak mengedit produk.
