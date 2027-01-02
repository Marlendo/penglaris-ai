---
name: postmill-platform-domain
description: Domain produk Postmill — platform scheduling social media + chat ke 45+ channel (kalender workflow, analytics, team, media library), ProviderKernel sole-path + version lifecycle, channel credentials per-org terenkripsi vs env fallback channels-only, tidak ada env AI fallback, Inngest jobs, NotificationService chokepoint, RBAC org 18x5 + billing gate, production-safety untuk system live. Wajib untuk semua agent project postmill; forward SSOT docs/README.md + docs/ARCHITECTURE.md + docs/*.
---

# Postmill Platform Domain

SSOT produk: root `docs/README.md` (entry point + golden rules) + `docs/ARCHITECTURE.md` (layout, request lifecycle, provider kernel, identity/RBAC/sessions) + doc `docs/*` per domain. Skill ini ringkasan operasionalnya — bila bentrok, `docs/README.md`/`docs/ARCHITECTURE.md`/doc `docs/` menang untuk fakta, skill ini menang untuk checklist kerja agent. **Repo ini in production dengan banyak user**: perubahan data/schema wajib berpikir migration story, utamakan backward-compatible.

## Identitas produk

- **Postmill**: platform open-source AI-native untuk **menjadwalkan postingan social media dan chat ke 45+ channel** — susun di kalender, masuk workflow, publish tepat waktu; plus persisted analytics, team management, media library.
- Angka load-bearing (jangan drift, sumber `docs/README.md`): **AI providers 31** (17 direct + 14 hub/gateway, BYOK, **no env fallback**); **channels 45+**; media tools **46**; background jobs **Inngest** (tidak ada poll loop/continueAsNew); notification categories **10** di-hardcode lockstep di 3 tempat (DTO, `DEFAULT_CATEGORY_TOGGLES`, panel FE).
- Prinsip yang tidak boleh dikorbankan: isolasi org (query scoping), secret terenkripsi at rest, kernel satu jalur, chokepoint notifikasi, gate billing/RBAC ortogonal.

## Identity, RBAC & sessions

- Split identity/profile: `User` = kolom identity/auth; profil user (name, bio, picture, timezone, bahasa, notif prefs) di `UserProfile` 1:1 lintas org.
- RBAC: `AppRole` org-scoped (NULL org = template sistem; `key` owner/admin/editor/member/viewer), katalog `Permission` **18 resource × 5 action = 90**. Gating `@RequirePermission(resource, action)` + `OrgRbacGuard` → **403**. Billing `@CheckPolicies` → **402**; `User.isSuperAdmin` bypass RBAC, **bukan** billing. Throttling efektif (`ThrottlerBehindProxyGuard`, `API_LIMIT` default 600/h).
- Sesi: model `Session` mendukung refresh-token rotation (reuse hash terotasi → revoke), JWT pin `HS256` + `exp` wajib di session-auth verify. Auth provider platform (`AuthProviderConfig`) dikelola app administrasi terpisah — repo ini hanya membaca (DB-first, env-bootstrap fallback); `LOCAL` selalu tersedia kecuali `DISABLE_REGISTRATION`.

## Provider domain (kernel)

- Semua domain (AI, Media, Storage, Short-link, Social, VPN, Content Packs, Email, Auth, Comms, Payments) lewat **ProviderKernel** (`libraries/providers/kernel`), satu package per provider, alamat `domain/providerId@version`. Lifecycle `preview → active → deprecated (tolak write baru) → retired (410 Gone)`. **Resolution hanya via `ProviderResolutionService`** — registry in-memory legacy + kill switch sudah dihapus. Katalog: `GET /providers/catalog?domain=` (authenticated; domain tak dikenal → 400); health admin super-admin.
- **Channel credentials:** `OrgProviderConfiguration` per-org (terenkripsi) **selalu menang**; fallback OAuth-app env platform bersifat live per-request, tidak pernah dipersist, dan **channels only** — AI/short-link/domain lain **tidak** dapat env fallback. Semua resolusi funnel lewat `IntegrationManager.getClientInformation`. Channel bisa opt-in VPN-region proxy egress (SOCKS5/HTTP-CONNECT only).
- **AI:** tidak ada `OPENAI_API_KEY` env fallback. Tanpa active provider untuk org ⇒ AI **off** di utility/generator/agent/mcp. Key AI di `AIOrgProviderConfig` terenkripsi.
- Free stock providers (Unsplash/Pexels/Pixabay/GIPHY/Jamendo/Iconify) sengaja di luar versioning.
- How-to per domain: `docs/ARCHITECTURE.md` → doc domain terkait (di-forward skill `nestjs-backend`).

## Scheduling, jobs & notifikasi

- Postingan kalender → workflow → publish tepat waktu; eksekusi terjadwal/background via **Inngest** (`docs/ARCHITECTURE.md`). Id idempotency Inngest wajib **event-unique** — id konstan menelan reschedule.
- Semua notifikasi user-facing (email + in-app/push) hanya lewat **`NotificationService`** chokepoint — feature code DILARANG panggil `EmailService` langsung (`docs/ARCHITECTURE.md`).

## Bahasa layar pengguna (rantai wajib)

Semua teks terlihat pengguna di FE wajib bahasa kerja profesional yang mudah dipahami user Postmill (SSOT `docs/ui-standards.md`): kosakata domain kerja (channel, kalender, jadwal, provider, tim, kampanye) boleh; DILARANG ID mentah (org/post/channel ID), token/secret (termasuk provider API key), path/endpoint internal, kode error, penjelasan engine internal, dan DILARANG me-render pesan error API mentah. Rantai: SA menyerahkan `Teks layar (bahasa pengguna)` → PM mengunci copy di spec/AC → Dev FE memasang (gate grep = 0 pelanggaran terlihat) → QA (E2E) memeriksa copy terlihat di screenshot / tutorial manual (PM tanpa QA) memeriksa oleh human = `PRODUCT_BUG`/`FAIL` bila internal bocor. Dokumen internal (`plan/`, `qa/`, komentar) tetap boleh teknis.

## Production safety — DUA LAPIS

Repo ini **production untuk banyak user**; bedakan tegas:

1. **Data production**: destruktif (DROP/DELETE/UPDATE/ALTER/TRUNCATE, migrasi merusak, `db push --accept-data-loss` ke shared/prod, reset) DILARANG tanpa human ketik persis `saya yakin`. Schema berubah via committed migration + expand-contract bila destruktif (`ALLOW_DESTRUCTIVE_SCHEMA=true`); apply hanya `prisma migrate deploy` (`-safe` untuk prod) oleh DevOps. Read-only (SELECT/COUNT/GET) aman kapan pun.
2. **Deploy repo ini sendiri**: hanya atas perintah eksplisit human di sesi itu (tidak pernah otomatis). Gate: tree ter-commit bersih, build lolos, tag image cocok `version.txt` bila rilis, smoke read-only pasca-deploy, info rollback. Artefak versioning sendiri (`apps/sdk`, `apps/extension`) jangan diselaraskan ke `version.txt`.

Target ambigu (local/dev/staging/production tak jelas) = STOP klarifikasi. Fail-closed bila tak bisa memastikan identitas/org/gate/target.

## Invariant yang wajib diwarisi semua spec/agent fitur

- Tidak ada env AI-key fallback; kernel satu jalur; outbound user-influenced hanya `safeFetch` (`SSRF_ALLOWED_PRIVATE_CIDRS` opt-in self-hosted); secret hanya `EncryptionService` (rute per-org vs `fixedEncryption` global tidak tertukar); tidak ada blocking Redis di `ioRedis` bersama; CSRF wajib di route cookie-auth mutating; DTO whitelist menolak field tak dikenal; tidak ada secret/PII di Sentry/log/error storage. Checklist review di skill `web-api-security` (forward `docs/security.md`).
- Subsystem lama yang sudah dihapus (model/enum legacy di `docs/README.md` § Removed) DILARANG dibangkitkan.
