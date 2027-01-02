---
name: postmill-platform-domain
description: Domain produk Penglaris AI (dulu Postmill) di stack Bun/Hono/Drizzle/Vite — scheduling postingan ke 45+ channel (kalender workflow, analytics read, team/org, media library), publisher per-channel dengan bukti respons nyata, kredensial per-org terenkripsi v2: tanpa env AI fallback, AI suggest live 5 provider BYOK + compliance inert, gate billing 402 vs RBAC 403, job runner in-process, NotificationService chokepoint, scope-cut permanen. Wajib untuk semua agent project; forward SSOT docs/README.md + docs/ARCHITECTURE.md + docs/*.
---

# Penglaris AI Platform Domain

SSOT produk: `docs/README.md` (index) + `docs/ARCHITECTURE.md` (layout, request lifecycle, identity/RBAC/sessions, publisher/AI/jobs/webhooks, status Cloudflare) + `docs/<domain>.md`. Skill ini ringkasan operasionalnya — bila bentrok, doc `docs/` menang untuk fakta, skill ini menang untuk checklist kerja agent. **Repo ini in production dengan banyak user**: perubahan data/schema wajib berpikir migration story, utamakan backward-compatible.

## Produk (yang benar-benar hidup sesudah scope-cut)
- **Kalender & posting**: buat posta (DRAFT ⇄ QUEUE, ERROR → QUEUE), jadwal `publishDate`, kalender window ≤92 hari, sets/tags, campaign; soft-delete `deletedAt`. Eksekusi publish oleh `JobRunner` in-process memanggil publisher channel.
- **Channel/publisher hidup**: Tumblr (teks+foto), Kick, Reddit self-post, Dev.to, Slack, Mastodon family, Misskey/Sharkey, Medium (publik eksplisit), Facebook two-step page, Hashnode, Bluesky — masing-masing dengan kontrak bukti di `plan/security_*`/`plan/sa_*` terkait. Publisher di luar daftar itu (dan yang pernah STOP: Twitch/Telegram/LINE/Wrapcast/dkk) **permanen cut** — jangan hidupkan tanpa spec+review baru. Tanpa publisher terkonfigurasi, post berakhir ERROR jujur, tidak pernah PUBLISHED palsu.
- **Kredensial channel**: per-org, terenkripsi `v2:` di DB; OAuth connect BYO config per-org (tidak ada env fallback untuk AI; env hanya indikator lama untuk sebagian channel dan tidak dipakai port sebagai kredensial runtime). Refresh token/mutex/CAS mengikuti kontrak per publisher.
- **Media**: library org (upload lokal `MEDIA_STORAGE_DIR`, MIME whitelist, checksum), stock search/import dari free stock providers lewat `safeFetch` pinned (bukan atribut ping legacy), design CRUD/template **read-side** saja (render/export cut).
- **AI**: katalog 31 provider (metadata adapter aktual). **Suggest live** untuk 5 provider pilot BYOK {apertus, kimi, zai, nvidia, demonroute} — throttle per-org + cap dua lapis, cap-null ganda = AI-off. **Compliance inert**: endpoint ada, himpunan aktivasi produksi kosong (`ai-compliance-service.ts`) — fail-closed selamanya sampai smoke live dicatat. Generator/agent/MCP/streaming + utility lain **cut permanen**.
- **Scope-cut permanen** (keputusan pemilik, jangan bangunkan): studio execution 38 provider + bespoke studios, designer render/batches pipeline, AI generator/agent/MCP/streaming + utility baru (hashtags/translate/repurpose/best-time), social-comments sync/reply mutations, analytics ingestion, comms OAuth handshake, VPN proxy egress, storage active switch, org-portability archive/delete-account, template-store marketplace, brand RAG/knowledge ingestion, autopost execution.
- **Iklan/akses**: gate billing **402** (`BILLING_ENABLED`) dan RBAC org **403** (katalog 18 roles × 5 level di seed) ortogonal; `isSuperAdmin` bypass RBAC bukan billing. Isolasi org: resource asing single-id → 404, konteks org asing → 403.
- **Notifikasi**: semua user-facing lewat `NotificationService.notify` (10 kategori); fitur tidak memanggil email/push langsung.
- **Webhook**: delivery aktif dari `WebhookDispatchService` dengan `safeFetch` (header `X-Penglaris-Signature` HMAC, payload flat legacy-shape); `POST /webhooks/send` open-relay tetap **tidak** dihidupkan.

## Invariant keras (jangan drift)
- Tidak ada env AI-key fallback di jalur mana pun (utility/generator/agent/mcp masa depan bila dibuka lagi wajib per-org aktif saja).
- `safeFetch` untuk semua egress tenant/user-influenced; rahasia hanya `v2:` AES-GCM; JWT HS256 + `exp` wajib untuk session-auth; tidak ada secret/PII di log/pesan error.
- Copy layar pengguna berbahasa kerja (SSOT `docs/ui-standards.md` via skill `postmill-ui-design`); dokumen internal (`plan/`, komentar) boleh teknis.
- Legacy (stack lama dan domain cut) hanya hidup di **git history** — peek via `git show <commit-sebelum-hapus>:<path>` saat memperbaiki; jangan salin legacy sebagai arsitektur baru tanpa kontrak baru.

## Peta domain ke kode
- BE: `apps/api/src/{routes,services,lib,middleware}` + `packages/db/src/schema/*`; FE: `apps/web/src/{app,api,hooks,pages,components}`; rute publik & tutorial human di `docs/manual-testing/full-flow-penglaris-bisnis.md`.
