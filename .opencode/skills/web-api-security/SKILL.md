---
name: web-api-security
description: Review keamanan read-only Penglaris AI (forward docs/security.md) — gate billing 402 vs RBAC 403, CSRF cookie-auth + DTO Zod strict, safeFetch/undici DNS-pinning S7 + SSRF, EncryptionService v2 AES-GCM dan tidak ada env AI fallback, JWT jose HS256/exp + sesi/refresh rotation, bukti publish publisher (anti fabrikasi), isolasi lintas-org, chokepoint NotificationService, throttling AI per-org dua lapis, secret/PII di log. Wajib untuk agent security.
---

# Web API Security (Penglaris AI, review read-only)

SSOT: `docs/security.md` + kontrak review di `plan/security_*` sebelumnya. Output: `plan/security_<domain>_<NNNN>_<slug>.md` dengan finding **P0/P1/P2** (dampak + bukti file:line + perbaikan konkret). Kamu tidak mengedit produk dan tidak menguji destruktif.

## Permukaan wajib review
1. **Gate ortogonal**: route mutasi melewati billing (→402) dan RBAC (→403) sesuai preseden area; `isSuperAdmin` tidak melewati billing; tidak ada cabang bypass tak terdokumentasi; konteks org selalu dari sesi terautentikasi (bukan body/query `orgId`).
2. **CSRF & sesi**: semua route mutasi cookie-auth lewat `csrf-guard.ts`; cookie sesi `HttpOnly`, `csrf_token` sesuai desain; JWT HS256 ter-pin (`jose`) **dengan `exp`**; refresh rotation + reuse-detect revoke; secret lemah (<32 char) fail-closed; sliding re-issue sesuai kontrak.
3. **DTO & envelope**: Zod `.strict()` di semua input mutasi; field tak dikenal ditolak; tidak ada mass-assignment ke kolom sensitif (`role`, `orgId`, flag internal, `deletedAt`, ciphertext mentah).
4. **Egress / SSRF**: semua URL tenant/user-influenced lewat `safeFetch` (`src/lib/safe-fetch.ts` + undici transport pinning): validasi host/IP pinning, no-follow untuk dispatch, timeout + `maxBytes` eksplisit, `allowLoopbackHttp` tidak pernah true untuk tenant, port CIDR internal ditolak kecuali opt-in self-host eksplisit. `fetch` mentah ke URL tenant = P1. Redirect 3xx pada publish/webhook = gagal kirim (bukan diikuti).
5. **Secret & enkripsi**: kredensial channel/AI/media hanya ciphertext `v2:` (AES-GCM `src/lib/encryption.ts`); tidak ada env AI-key fallback; tidak ada secret di query string/log/pesan error; read-model tidak mengekspos ciphertext/blob mentah (cukup boolean/metadata aman); kunci dari `ENCRYPTION_KEY` fail-closed tanpa fallback ke `JWT_SECRET`.
6. **Isolasi org**: single-resource asing → 404 (bukan bocor eksistensi), konteks org asing → 403; daftar selalu ter-scope; export/read lintas-domain tidak membocorkan field internal (ciphertext, path spool, key wrap).
7. **Publisher proof**: PUBLISHED hanya dari respons provider — id asli tervalidasi pola + releaseURL dari data respons; id fabrikasi (`makeId`/UUID acak), URL template/root = P1 disqualifikasi. Refresh token: mutex + CAS atas ciphertext lama; state OAuth CSPRNG, ter-bind user/org, consume atomik sekali pakai.
8. **AI**: tanpa active provider per-org = nol egress (termasuk saat env dummy terpasang); tenant `baseURL` tidak pernah dipakai (host literal per provider); throttle per-org sinkron pre-egress; cap dua lapis (org + per-provider), cap-null ganda = AI-off; spend tercatat untuk setiap 2xx termasuk malformed; compliance activation set produksi kosong sampai smoke live tercatat.
9. **Notifikasi & audit**: user-facing hanya via `NotificationService.notify`; audit writer tidak menulis secret/PII; webhook signing HMAC dari secret server (`WEBHOOK_SIGNING_SECRET||JWT_SECRET`), payload tidak memuat kredensial.
10. **Jobs & storage lokal**: JobRunner idempotency event-unique; file media ter-scope org, MIME whitelist, path traversal ditolak; shortlink `PUBLIC_BASE_URL` tervalidasi https sebelum dipakai.

## Cara kerja
- Baca kode aktual dulu (`apps/api/src/{routes,services,lib,middleware}`, `packages/db/src/schema`), kutip file:line tiap finding.
- Uji hanya read-only (GET/curl lokal dev, baca test). DILARANG mutasi destruktif, DILARANG target production.
- Verdict eksplisit di kepala laporan: `BOLEH` / `BOLEH DENGAN SYARAT` (daftar syarat P1 yang mengikat implementasi) / `BLOCKED`.
