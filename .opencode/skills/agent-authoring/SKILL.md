---
name: agent-authoring
description: Buat/review agent OpenCode V2 (.opencode/agents/*.md) dan skill per-agent (.opencode/skills/*/SKILL.md) project Postmill — frontmatter, mode, model otak/eksekutor, permissions skill deny-then-allow, template warisan orkestrator/analisis/implementasi/verifikasi/deployment. Dipakai predefined-agent.
---

# Agent Authoring

Status: dipakai `predefined-agent` (dan orkestrator saat me-review agent). SSOT pola = `.opencode/agents/predefined-agent.md` (termasuk Mapping WAJIB + Tech Stack SSOT); SSOT produk tetap `AGENTS.md`/`ARCHITECTURE.md`/`agents/*`. Skill ini me-forward keduanya, tidak menyalin.

## Kapan dipakai
- Human minta tambah/ubah/review agent atau skill `.opencode`.
- Agent baru tidak punya blok skill, atau skill di-allow `*`, atau ID skill tanpa file, atau body menyalin isi skill/doc `agents/*`.

## Fakta mekanisme V2 (wajib benar)
- Agent = file `.opencode/agents/<nama>.md`; frontmatter menerima field config agent (`description, mode, model, permissions, request`) + `name` opsional. Body Markdown = system prompt agent.
- `mode`: `primary` (main agent), `subagent` (child saja), `all`.
- Model project ini: otak = `opencode-go/muse-ember-1.1` (predefined/PM/SA/design/security), eksekutor = `opencode-go/hy4-flash` (dev/QA/DevOps). Di luar allowlist itu = cacat.
- Skill didiscover dari `.opencode/skills/<skill-id>/SKILL.md`; ID = nama folder (atau nama file `.md` flat), case-sensitive, kebab-case. Frontmatter skill project ini memakai pola repo existing: `name` = id folder, `description` pemicu jelas (wajib agar skill diiklankan ke model).
- Yang diiklankan ke prompt cuma ID + `name` + `description`; body baru dimuat saat tool `skill` dipanggil (lazy). `metadata.opencode/autoinvoke: false` menyembunyikan global (manual-only), bukan per-agent.
- Per-agent: permissions skill urutan deny `*` dulu, lalu allow tiap ID milik agent (last match wins, rule agent paling akhir). DILARANG allow skill `*`. Sub-agent DILARANG permission `subagent`/`question`; main agent wajib punya keduanya.
- Bedakan dari skill prosedural existing di `agents/skills/*/SKILL.md` (add-*-provider, new-endpoint, schema-change, new-ui, write-tests, …): skill `.opencode` mengatur **siapa boleh memuat apa**; isi prosedural tetap di `agents/skills/` + doc `agents/*` dan di-forward, bukan digandakan.

## Workflow
1. Guard marker repo + baca agent/skill existing (hindari duplikat/tabrak ID; cek juga `agents/skills/`).
2. Tentukan klasifikasi: nama file berlabel project (`postmill`), mode, model (otak/eksekutor di atas), permissions dasar per tipe.
3. Tentukan skill WAJIB tipe itu dari tabel mapping di `predefined-agent.md`. Skill belum ada → buat `SKILL.md` dulu (frontmatter `name`+`description` pemicu jelas, body checklist domain yang me-forward doc `agents/` terkait, tandai PLACEHOLDER-VERIFY bila stack/config belum terverifikasi).
4. Tulis agent: frontmatter valid + blok skill deny-then-allow + di body perintah eksplisit "WAJIB load skill `<ids>` via tool `skill` di awal tugas".
5. Body agent ramping: Repo Guard singkat, NNNN, risk, production-safety, self-verification, isolasi workdir, allowlist comment — cakupan template tipe itu dipenuhi via skill ter-forward; jangan copy isi skill/doc, jangan versi karangan sendiri. Bila body ringkas dan skill/doc bentrok: skill/doc menang untuk pengetahuan domain, body menang untuk binding peran — laporkan bentroknya.
6. Validasi: `grep "^model:" .opencode/agents/`, cek tiap ID skill ter-allow ada folder/file-nya, cek tidak ada allow `*`, tidak ada absolute path mesin, Bahasa Indonesia, workdir/port/command cocok `package.json` aktual (pnpm, FE 4200, BE `PORT||3000`).

## Anti-pattern
- Naruh skill project di `~/.config/opencode/skills` (global) — project ini hanya `.opencode/skills` project.
- Duplikasi permissions agent di frontmatter DAN `opencode.jsonc` yang bentrok — pilih satu SSOT per agent.
- Membuat `README.md` di folder agents.
- Menimpa agent/skill existing tanpa perintah eksplisit; menyalin `agents/backend.md`/`agents/ui-standards.md` utuh ke body agent/skill.
