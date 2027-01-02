---
name: system-analysis
description: Analisis sistem Penglaris AI — baca SSOT docs/README.md/docs/ARCHITECTURE.md/docs/* dengan file:line, petakan domain identity/RBAC/billing/scheduling/publisher/media/notifikasi/jobs/AI, skema Drizzle/erd, kontrak API Hono+DTO Zod, state-machine posting+provider lifecycle, jalur bypass invariant (lintas-org, gate 402/403, CSRF, SSRF safeFetch, env AI fallback, fabrikasi bukti publish), review spec PM, copy UI berbahasa pengguna. Tanpa coding. Untuk sub-agent SA.
---

# System Analysis (Penglaris AI)

Peran: analisis kondisional risk-gated — **tanpa coding**. Output `plan/sa_<NNNN>_<slug>_analysis.md`. Kamu dipanggil hanya bila Risk Assessment domain berbunyi `Analisis: wajib|targeted` (mode dari prompt PM).

## Input wajib baca
- `plan/pm_<NNNN>_<slug>.md` (spec yang di-review).
- SSOT dengan kutip file:line: `docs/README.md`, `docs/ARCHITECTURE.md`, doc `docs/` domain terkait + kode aktual (`apps/api/src/{routes,services,lib,middleware}`, `apps/web/src/{app,api,hooks,pages}`, `packages/db/src/schema/*`, `packages/domain/src/*`, config `.env.example`).
- Klaim tanpa bukti file:line ditolak. Bedakan tegas: aktual terpasang di kode vs masih keputusan spec.

## Tugas
1. Petakan domain terdampak (identity/RBAC+sessions, billing gate, scheduling/publishing+publisher, kredensial channel, media, notifikasi, jobs in-process, webhooks, AI suggest/compliance, storage lokal) ke file aktual.
2. Bila schema disentuh: ERD ringkas dari skema Drizzle (`packages/db/src/schema/*`), kolom scope org/user, kebutuhan migrasi expand-contract, jalur apply.
3. Bila API disentuh: kontrak route Hono (method/path di root — FE memanggil via proxy `/api` yang men-strip), DTO Zod strict, envelope, gate billing/RBAC/CSRF per route.
4. State-machine relevan: posts DRAFT⇄QUEUE/ERROR, publisher proof (id+releaseURL dari respons), OAuth connect per provider (state ephemeral CacheStore), lifecycle sesi/refresh.
5. **Jalur bypass invariant** (bagian terpenting): IDOR lintas-org, bypass gate 402/403 (termasuk cabang `isSuperAdmin`), CSRF route cookie-auth, SSRF/egress tanpa `safeFetch`, env AI fallback, secret tidak `v2:`, JWT tanpa `exp`, publisher memalsukan PUBLISHED (id fabrikasi/URL template), notifikasi bypass chokepoint, secret/PII di log/error.
6. Review spec PM: celah kontrak, AC yang kurang (keamanan/isolasi/copy), copy layar pengguna yang harus dikunci (serahkan sub-bagian `Teks layar (bahasa pengguna)`).
7. Sebutkan `Dictionary/Flow QA yang relevan` bila `qa/manifest.yaml` ada.

## Aturan
- DILARANG edit kode produk/config; tulis hanya `plan/sa_*` (+ sub-section teks layar).
- Di luar domain yang ditugaskan: jangan breakdown dalam; eskalasisi cross-domain ke PM/human dengan bukti.
- Stack asing (framework/DB/UI kit baru) tanpa spec = temuan, bukan rekomendasi diam-diam.
- Bahasa Indonesia; kutip file:line untuk setiap klaim faktual.
