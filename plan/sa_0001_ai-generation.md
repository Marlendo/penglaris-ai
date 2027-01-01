# SA 0001 — Domain AI Generation (Pilot Satu Provider × Satu Permukaan)

Mode: targeted (kontrak pilot AI generation per penugasan PM). Read-only: tanpa coding, tanpa edit kode produk, tanpa commit.
Sumber: spec `plan/pm_0001_penglaris-ai-full-refactor.md`, kode legacy aktual (`libraries/nestjs-libraries/src/ai/**`, `libraries/providers/**`, `apps/backend/src/api/routes/**`), dan port baru (`apps/api/**`, `packages/db/**`) — semua diverifikasi langsung dari file, bukan dari laporan fase.

## Ringkasan keputusan (untuk PM)

1. **Pilot yang direkomendasikan: provider `apertus` (direct, v1, active) × permukaan `POST /ai/suggest` legacy** — ghost-text completion sinkron scope `utility`. Alasan terukur di §3–§4: di antara 7 direct, apertus satu-satunya yang `tools:false, vision:false` eksplisit di adapter **dan** metadata, punya katalog model statis 2 model, dan jalurnya adalah kelas bersama `OpenAICompatibleAdapter` (15 dari 31 provider) sehingga executor port yang ditulis untuk pilot dapat dipakai ulang untuk kloter OAI-compatible berikutnya. `/ai/suggest` adalah permukaan utility terkecil yang benar-benar hidup: masukan maks 4000 char, yang dikirim hanya ekor 800 char, keluaran di-clip 200 char, tanpa penyimpanan, tanpa streaming.
2. **Koreksi atas asumsi awal**: legacy **tidak punya** endpoint completion generik ("prompt bebas dari caller"). Semua permukaan utility memasang system prompt + format di server (`AiUserController`); `generateText(scope, prompt, {system})` adalah API internal. Pilot karena itu **bukan** meneruskan `prompt`/`system`/`model`/`provider` dari caller — endpoint pilot meniru `/ai/suggest` dengan system prompt tetap dari server.
3. **Kebutuhan schema: TIDAK ADA.** Tabel yang dibutuhkan sudah ada di port: `ai_org_provider_configs` (kredensial + budget caps), `ai_spend_logs` (metering), `org_default_models` (preferensi model), `ai_brand_profiles` (bila brand passthrough diputuskan kemudian).
4. **Gate pilot mengikuti legacy persis, bukan pola settings**: route utility legacy **tanpa** `@RequirePermission` dan **tanpa** `@CheckPolicies` — pengendaliannya adalah sesi+org, throttle, dan AI budget caps internal (`checkBudget`/`recordSpend`). Ini pengetatan/longgar yang harus diratifikasi PM + security reviewer (§4.3, keputusan §7).
5. **Risiko P1 teratas (§5)**: (a) biaya tak terkendali bila caps/budget pre-check tidak dipasang dari hari pertama, (b) kebocoran kredensial/prompt lewat log/error bila respons upstream direfleksikan, (c) tenant `baseURL` dari kredensial org dipakai sebagai host egress (pilot melarang: host literal dari konstanta server).
6. **Security review sebelum implementasi: YA** (pilot egress berbayar pertama di port). Daftar acceptance usulan di §5.2.
7. **Drift terkonfirmasi untuk Phase 10**: metadata aktual = **7 direct / 19 hub / 5 action** (bukan "17 direct + 14 hubs" di `AGENTS.md:194`). `PROVIDERS_INVENTORY.md:14` sendiri sudah `ai=31`, jadi yang drift adalah ringkasan AGENTS.md dan angka `ai=30` di `agents/providers/overview.md:216`.

---

## 1. Jalur legacy aktual (file:line)

### 1.1 Permukaan-permukaan AI yang benar-benar hidup

`AiScope = 'utility' | 'generator' | 'agent' | 'mcp'` (`libraries/providers/kernel/src/domains/ai.ts:58`, dicerminkan di `libraries/nestjs-libraries/src/ai/defaults/default-categories.ts:37`).

| Permukaan | Entry point legacy | Scope | Sinkron/streaming | Penyimpanan hasil |
|---|---|---|---|---|
| **Utility teks terstruktur** (hashtags, repurpose, compliance, translate, variants, best-time, comment-reply) | `apps/backend/src/api/routes/ai-user.controller.ts` — `@Controller('/ai')` (:254); `POST /hashtags` (:490, `generateObject('utility',…)` :521-526), `/repurpose` (:714, :765-771), `/compliance` (:786, :807-813), `/translate` (:828, :855-861), `/variants` (:926, :955-961), `/best-time` (:639, `generateText('utility',…)` :692-699), `/comment-reply` (:541; sentiment/summary pakai scope `agent` :567-572/:602-607, reply `generateText('agent',…)` :626-634) | utility (+agent untuk comment) | Sinkron: `generateObject` = `doGenerate` + `responseFormat:{type:'json'}` lalu `JSON.parse` + zod parse (`libraries/nestjs-libraries/src/ai/ai-model.provider.ts:1310-1344`) | Tidak disimpan; hasil dikembalikan inline ke caller |
| **Utility ghost completion** | `POST /ai/suggest` (`ai-user.controller.ts:995-1050`): DTO `prefix` maks 4000 char (:58-62), hanya ekor 800 char yang dikirim (:54, :1010), system+instruksi tetap dari server (:1014-1034), keluaran di-trim + di-clip 200 char (:1037-1041), throttle 60/menit (:996), **semua kegagalan → 200 `{suggestion:""}`** termasuk `BudgetExceeded`/guardrail (:1042-1049, rasional di komentar :976-994) | utility | Sinkron sekali pakai | Tidak disimpan (selain efek samping `generateText`: semantic cache + spend log, §1.5) |
| **Utility media** | `POST /ai/media` (`ai-user.controller.ts:362-468`) → `AiMediaService` (image/video/audio/avatar/tts/stt/alt-text) | utility (via `_ai.resolveConfigForScope('utility',…)` / `imageModel('utility',…)`) | Campuran sinkron (url) / asinkron (jobId) | Artefak media disimpan service media — di luar scope pilot teks |
| **Generator konten** | `POST /posts/generator` (`apps/backend/src/api/routes/posts.controller.ts:280-333`): gate `@RequirePermission('posts','create')` + `@CheckPolicies([Create, Sections.POSTS_PER_MONTH])` (:281-282), body `GeneratorDto` (`research` min 10 char, `isPicture`, `format` enum, `tone` enum — `libraries/nestjs-libraries/src/dtos/generator/generator.dto.ts:3-18`). Mesinnya `AgentGraphService.start()` (`libraries/nestjs-libraries/src/agent/agent.graph.service.ts:412-474`): LangGraph multi-node (agent→research→category→topic→popular→hook→content→picture→upload→post-time, :429-457), model `langchainModel('generator', orgId)` (:162-164), teks berjalan (`streamEvents` :461-473) lalu controller menulis NDJSON per baris (`posts.controller.ts:307-332`). Gambar hasil generate di-upload ke storage lokal + `FileService` (:363-398) | generator | **Streaming NDJSON** | Konten di-stream ke wizard FE; penyimpanan post adalah langkah FE/`/generator/draft` terpisah (`posts.service.ts:1647` `generatePostsDraft` membuat draft posts dari body, bukan dari panggilan AI) |
| **Agent chat (Copilot)** | `POST /copilot/chat` (BuiltInAgent di atas `governedLanguageModel('agent', orgId)`, `apps/backend/src/api/routes/copilot.controller.ts:95-98,123-150`) dan `POST /copilot/agent` (Mastra agents, :152-206; wajib `posts:create` :156) — keduanya `@CheckPolicies([Create, Sections.MCP])` (:124, :153), dimatikan bila feature flag `agent` off (:130-132, :163-165), budget/guardrail via wrapper `governedLanguageModel` (`ai-model.provider.ts:1636-1708`, termasuk `doStream` :1671-1699) | agent | Streaming (transport CopilotKit/AG-UI) | Thread/memory Mastra (`recall`/`listThreads` :225-270) |
| **MCP** | Server di `libraries/nestjs-libraries/src/chat/start.mcp.ts`: `MCPServer` dengan tools+agents (:388-395), OAuth-protected resource (:400-413), scope `mcp:read` wajib + `mcp:posts:write` untuk write (:436-439, :464), mode `access:{mode:'mcp'}` (:547). Model yang dipakai tool = model agent org lewat jalur Mastra yang sama; scope AI `mcp` ada di union + `SURFACE_DEFAULTS.mcp` (`ai-model.provider.ts:56`) dan dipetakan ke kategori `high-reasoning` (`default-categories.ts:40-45`) | mcp (model) + MCP (transpor tool) | Streaming (protokol MCP) | Via tools (posts.create dll sesuai scope) |
| **RAG/brand-memory** | `POST /ai/brand-memory/search|index` (`ai-user.controller.ts:876-924`), `RagService` embedding scope utility | utility | Sinkron | Vector store per org |

**Kesimpulan permukaan sekecil apa yang hidup**: tidak ada endpoint completion generik. Yang terkecil dan hidup persis adalah `/ai/suggest` (satu `generateText('utility',…)` sinkron, tanpa skema JSON, tanpa penyimpanan). Keluarga `generateObject` utility hanya satu langkah lebih besar, tetapi membawa mode JSON terstruktur (§6 fase lanjutan).

### 1.2 Resolusi ProviderKernel dan lifecycle — nuansa read vs write

- Jalur tunggal: domain service → `ProviderResolutionService.resolveAI(providerId, {version, credentials, orgId})` (`libraries/nestjs-libraries/src/providers/provider-resolution.service.ts:312-318`) → `_resolveKernel` (:221-266): version kosong-string ditolak (:227-232), version tanpa pin = `latestActive` (:236-239), modul diambil lewat `kernel.resolveForRead` (:247-251), capability di-cache per `domain/providerId@version:orgId:fingerprint` (:189-214).
- `AIModelProvider` memanggilnya lewat `_resolveAI` yang menelan error "tidak terdaftar" menjadi `undefined` (`ai-model.provider.ts:186-201`).
- **Lifecycle**: `preview → active → deprecated → retired` (`agents/providers/overview.md:38-45`; `kernel.ts`).
  - Jalur **read** (inferensi): `resolveForRead` menolak hanya `retired` (`ProviderVersionRetiredError`) — `libraries/providers/kernel/src/kernel.ts:144-157`. **Deprecated tetap bisa dipakai untuk inferensi** oleh config yang sudah terpin.
  - Jalur **write** (pin config baru): `resolveForWrite` menolak `deprecated` kecuali update-di-tempat (`allowDeprecated`) dan menolak `preview` kecuali opt-in (`kernel.ts:159-194`; penentuan in-place di `provider-resolution.service.ts:439-465`).
  - Jadi jawaban atas "apakah deprecated menolak write?" = **ya untuk pin baru, tidak untuk inferensi/update in-place**. Port 4k sudah meniru sisi write ini (`assertProviderWritable`, `apps/api/src/lib/provider-lifecycle.ts:12-19`: retired→410, deprecated→400).

### 1.3 Cara model dipilih per permukaan (legacy)

Urutan resolusi `_resolveConfig` (`ai-model.provider.ts:229-320`):

1. **Kategori default per-org lebih dulu**: `SCOPE_TO_CATEGORY` (`utility→low-reasoning`, `generator/agent/mcp→high-reasoning`, `default-categories.ts:40-45`; opsi reasoning memaksa `high-reasoning`, `ai-model.provider.ts:238`) → `DefaultsResolutionService.resolve('ai', category, orgId)`; bila provider+model+kredensial lengkap, dipakai (:240-267). Model bisa di-reroute `ModelRouterService` bila terkonfigurasi (`_routeModel` :170-178, :256).
2. **Provider aktif org**: `OrgAiSettingsService.getActiveProvider(orgId)` → `defaultModel`/`reasoningModel` config, lalu `SURFACE_DEFAULTS[scope]` (:271-319; tabel `gpt-4.1`/`gpt-5.2`, temperature generator 0.7, :52-57).
3. Syarat keras: field kredensial `required` adapter wajib terisi (`_hasRequiredCredentials` :221-227, :263, :312-317).

Catatan risiko bawaan legacy: fallback `SURFACE_DEFAULTS` adalah ID model OpenAI — untuk provider non-OpenAI tanpa `defaultModel` eksplisit, legacy akan memakai ID model asing. Pilot (§4) sengaja tidak mewarisi fallback itu.

### 1.4 Kontrak adapter AI legacy

`AiCapability` wajib: `listModels`, `validateCredentials`, `createLanguageModel`, `createLangchainModel` (`libraries/providers/kernel/src/domains/ai.ts:73-109`; matriks conformance `agents/providers/overview.md:185`). `create()` murni tanpa network; `SafeFetchPort` di-inject dari runtime context (`agents/providers/ai.md:32-45`).

Dua jalur implementasi:

- **Fast path `OpenAICompatibleAdapter`** (`libraries/providers/kernel/src/domains/ai-helpers.ts:217+`): 15 provider adalah instansiasi tipisnya (`agents/providers/ai.md:49`). `createLanguageModel` = `createOpenAI({apiKey, baseURL, fetch})` (`ai-helpers.ts:311-329,389-391`); kredensial = `apiKey` wajib + `baseURL` opsional (wajib hanya untuk `requireBaseURL`) (:262-271); `listModels` live-first `GET {baseURL}/models` Bearer, tak pernah throw (:331-343, :104-131); `validateCredentials` membedakan SSRF (propagasi→400), transport (pesan generik), 401/403 (`Invalid API key` + detail terpotong maks 200 char dari JSON error) (:345-387).
- **Bespoke SDK**: adapter membangun model dari paket `@ai-sdk/*` sendiri (mis. Anthropic `createAnthropic`, `libraries/providers/apertus` bukan — `libraries/providers/anthropic/src/v1/ai.adapter.ts:1,106`).

### 1.5 Metering/biaya/kuota, guardrail, cache, timeout/retry (legacy)

- **Budget check sebelum, spend record sesudah** di setiap choke point: `generateText` (`ai-model.provider.ts:1200-1240`), `generateTextWithModel` (:1387-1438), wrapper `languageModel`/`doGenerate`/`doStream` (:700-790; stream dicatat tepat sekali via `consumeStream`/part `finish` :748-781), langchain (:879-929). `BudgetService.checkBudget(scope, orgId, provider)` membaca cap org (`Organization.aiBudget*`) lalu cap per-provider dari config (`libraries/nestjs-libraries/src/ai/governance/budget.service.ts:354-421`; kill-switch `AI_PROVIDER_BUDGET_ENFORCE` :27-29,359-362); `recordSpend` menulis `AISpendLog` (:465-476).
- **Estimasi biaya**: tabel harga per provider (`PROVIDER_PRICING`, `ai-model.provider.ts:36-50`) + fallback rate OpenAI untuk provider tak dikenal (:1048-1051). Provider di luar tabel (termasuk apertus) kena fallback ini.
- **Guardrails**: `checkInput` sebelum generate, `checkOutput` sesudah (`_prepareGeneration` :1142; `generateText` :1227) — sekumpulan chain per-org yang bisa menolak/meredaksi.
- **Semantic cache**: opt-in, off secara default, key per-org+scope (`libraries/nestjs-libraries/src/ai/governance/semantic-cache.service.ts:14-24`); dipakai `generateText` (:1188-1194, :1249-1251).
- **Context window**: estimasi token kasar `prompt.length/4` vs cap per model, prompt dipotong 90% bila lewat (`_enforceContextWindow` :1033-1046) — bukan penolakan, melainkan truncating senyap.
- **Retry/fallback/circuit-breaker**: `_resolveWithRetry` mengulang **resolusi config** maks 3× backoff eksponensial (:322-340); `_withFallback` mencoba provider aktif, lalu `fallbackProvider` global bila gagal (:364-466), dengan circuit breaker per provider (:378-403). **Tidak ada retry HTTP per-panggilan di kode aplikasi** — retry (bila ada) adalah bawaan SDK.
- **Timeout**: tidak ada timeout eksplisit di `AIModelProvider` (hanya `abortSignal` dari caller, mis. :1224); jalur org-supplied baseURL memakai safeFetch dengan ceiling 300 dtk (`ai-helpers.ts:292-309`); endpoint kanonik memakai fetch default SDK.
- **Error upstream**: kegagalan SDK/provider dikonversi ke `ProviderUpstreamError` dengan `kind` auth/quota/rate_limit/invalid_request/timeout/unavailable/unknown (`libraries/providers/kernel/src/upstream-error.ts:21-28,118-142`) dan dipetakan ke **502** oleh filter global — sengaja agar status provider (401/429/402) tidak dimainkan ulang sebagai status kita (`upstream-error.ts:10-19`; konversi di `ai-model.provider.ts:75-98`).

### 1.6 Invarian AI-off dan titik penegakannya (legacy)

Tanpa provider aktif per-org ⇒ AI mati di semua permukaan, ditegakkan di server (bukan UI):

1. `_resolveConfig`: tanpa `getActiveProvider(orgId)` → throw `AI_NOT_CONFIGURED_MESSAGE` (`ai-model.provider.ts:275-282`) — komentar eksplisit bahwa fallback env `OPENAI_API_KEY` dihapus (:275-279).
2. `generateTextWithModel`/`generateObjectWithModel`: kredensial provider tak ada → pesan yang sama (:1364-1367, :1487-1490).
3. Copilot: `_assertAgentConfigured` menolak 422 sebelum model dibuat (`copilot.controller.ts:100-105`).
4. Generator: `start()` me-resolve config dulu; null (AI off) gagal di panggilan model pertama (`agent.graph.service.ts:412-415`).
5. `/ai/suggest`: AI-off tertelan menjadi suggestion kosong (`ai-user.controller.ts:1042-1049`) — perilaku UX yang disengaja, bukan celah.
6. Kredensial hilang sebagian (field required kosong) ditolak `_hasRequiredCredentials` (:312-317).

---

## 2. Kondisi port: yang sudah ada vs celah persis

### 2.1 Yang sudah ada (terverifikasi dari kode port)

| Bagian | Bukti port | Catatan |
|---|---|---|
| Katalog 31 provider AI read-only | `apps/api/src/lib/ai-provider-catalog.ts:20-60` (`RAW` 31 entri + `version:'v1'`, `lifecycle:'active'` untuk semua) | Katalog **tidak punya field host/baseURL** — penting untuk §4.4 |
| Config BYOK per-org terenkripsi, metadata-only | `apps/api/src/routes/ai-settings.ts:47-73` (GET/PUT/POST set-active/DELETE, Zod strict :17-31); service `apps/api/src/services/ai-settings-service.ts` — kredensial dienkripsi `encryptSecret` saat upsert (:155-162), tak pernah dikirim ke HTTP (`toMetadata` :25-45), unique `(org, identifier, version)` dan singleton `isActive` per org (:199-201, :224-230) | |
| Resolusi kredensial internal | `resolveCredentials(orgId, identifier)` (`ai-settings-service.ts:63-84`): query scoped org + `enabled`, wajib format `v2:` terenkripsi, decrypt→JSON; gagal decrypt → `null`. **Tidak ada pembacaan env AI apa pun di file ini** | Belum ada pemakai generasi; metode ini siap dipakai executor |
| Status AI per-org (penentu AI-off port) | `isAiEnabled` (`ai-settings-service.ts:86-113`): config aktif+enabled + entri katalog `lifecycle==='active'` + kredensial `v2:` yang terdekripsi non-kosong; `GET /ai/status` route (`ai-settings.ts:83-86`) | Test invarian sudah ada: env dummy `OPENAI_API_KEY`/`ANTHROPIC_API_KEY`/`AI_API_KEY` tidak mengaktifkan AI (`apps/api/src/phase4k.test.ts:168-192`) |
| Lifecycle write-guard | `assertProviderWritable` (`apps/api/src/lib/provider-lifecycle.ts:12-19`) dipakai upsert/set-active/defaults | Sisi read/inferensi belum dipakai (belum ada inferensi) |
| Model defaults per slot (4x) | `apps/api/src/routes/ai-model-defaults.ts` + `apps/api/src/services/ai-model-defaults-service.ts` — 4 kategori `low-reasoning/high-reasoning/vision/workflow` (:8-13), validasi provider ke katalog 31 (:101-109), **tanpa** `listModels`/auto-pick/outbound (:44-45, :70-74) | Preferensi lokal saja; belum dibaca executor mana pun |
| Spend log read | `spendLogs(orgId, limit)` (`ai-settings-service.ts:289-308`) | **Tidak ada penulisnya** — tabel ada, baris baru tidak pernah dibuat port |
| Egress SSRF-safe | `apps/api/src/lib/safe-fetch.ts`: DNS-pinning undici (:20-34), `followRedirects:false` opt-in untuk POST (:78-84), header kredensial dilucuti lintas origin (:44-56), timeout default 30 dtk + cap caller 300 dtk (:38-40), cap respons default 10 MiB (:41-42) | Siap dipakai executor; pola executor per-provider sudah hidup (publisher/stock/webhook) |
| Pola route+gates port | `authGuard` + `bindContextOrg` (`resolveOrgContext`) + `requirePermission(resource, action)` → 403 (`apps/api/src/middleware/rbac.ts:19-80`); `billingGuard` → 402 ortogonal, super-admin tidak bypass (`apps/api/src/middleware/billing.ts:13-56`); mounting route di `apps/api/src/app.ts:120-121` | Pola yang sama untuk route pilot baru |

### 2.2 Celah persis (tidak ada executor)

1. **Tidak ada endpoint generasi AI apa pun**: `POST /ai/generate` teruji 404 (`apps/api/src/phase4s.test.ts:306`); pencarian `generateText|chat/completions|listModels` di `apps/api/src` hanya menemukan komentar penundaan (`ai-model-defaults-service.ts:44,73`; `ai-model-defaults.ts:42`) dan `404` eksplisit untuk `/settings/content/media-defaults/listModels` (`apps/api/src/phase4y.test.ts:233`).
2. **Tidak ada pemakai outbound AI**: port tidak bergantung pada `@ai-sdk/*` sama sekali (`apps/api/package.json:12-19` hanya hono/jose/undici/zod + workspace) — executor pilot akan berupa HTTP polos di atas `safeFetch` port, **bukan** porting adapter legacy apa adanya.
3. **`resolveCredentials` belum terhubung ke eksekusi** dan mengambil berdasar `identifier` dari pemanggil internal (bukan dari input user) — untuk pilot, identifier wajib dipin server (hanya `apertus`), bukan parameter.
4. **Budget caps sudah tersimpan tapi tidak ditegakkan**: kolom `budget_monthly_cap/budget_daily_cap/budget_alert_threshold_pct` (`packages/db/src/schema/media.ts:202-204`) dan tabel `ai_spend_logs` (:220-256) ada; tidak ada kode port yang membaca caps untuk menolak, maupun menulis spend.
5. **Katalog tanpa host**: entri katalog port hanya `providerId/name/kind/version/lifecycle` (`ai-provider-catalog.ts:12-18`) — host literal provider harus menjadi konstanta sisi server pada modul executor pilot (bukan kolom DB, bukan input).

### 2.3 Verifikasi katalog 31 dari metadata aktual (drift untuk Phase 10)

Dihitung langsung dari `"kind"` di tiap `libraries/providers/<id>/src/v1/metadata.ts` untuk 31 identifier katalog port: **7 direct, 19 hub, 5 action** — persis klaim port (`ai-provider-catalog.ts:6-7`) dan `pm_0001…md:180`.

- **Direct (7)**: anthropic, apertus, kimi, minimax, nvidia, qwen, zai.
- **Hub (19)**: azure, bedrock, cohere, deepinfra, deepseek, demonroute, fireworks, gateway, google, groq, mistral, openai, openai-compatible, openrouter, perplexity, siliconflow, togetherai, vertex, xai.
- **Action (5)**: bitdeer, gmihub, lightning, meta-llama, vultr — kelimanya `hasModelList:false` dan tanpa `modelCategories` di metadata (pola "no model list" = *action*, `agents/providers/overview.md:83`).
- **Drift yang harus dibetulkan bertahap (Phase 10)**: `AGENTS.md:194` "17 direct + 14 hubs/gateways" (tidak ada kategori action;), `agents/providers/overview.md:216` "ai=30" (inventory aktual `ai=31`, `libraries/providers/PROVIDERS_INVENTORY.md:14`). Analisis ini tidak mengubah keduanya — dicatat sebagai temuan.

Distribusi implementasi (dari `ai.adapter.ts` aktual tiap package): **15 jalur OAI-compatible** (`OpenAICompatibleAdapter`: apertus, kimi, minimax, nvidia, qwen, zai, deepinfra, demonroute, siliconflow, openai-compatible, bitdeer, gmihub, lightning, meta-llama, vultr — cocok daftar `agents/providers/ai.md:49`) dan **16 bespoke SDK** (sisanya memakai `@ai-sdk/<provider>` sendiri, openrouter memakai langchain-only). Pembagian ini adalah sumbu pecahan fase di §6.

---

## 3. Kandidat provider direct untuk pilot

Kriteria PM: protokol HTTP polos tanpa SDK berat, respons teks non-streaming, pola error terbaca, tanpa tool-calling wajib. Penilaian dari kode adapter/metadata aktual:

| Provider | Jalur | `tools` | `vision` | Katalog model statis | Bukti |
|---|---|---|---|---|---|
| **apertus** | OAI-compatible, host `https://api.publicai.co/v1` | **`false`** eksplisit — "does not support OpenAI-style tool calling" | `false` | 2 model (`swiss-ai/apertus-8b-instruct`, `-70b-instruct`) | `libraries/providers/apertus/src/v1/ai.adapter.ts:9-38`; metadata `kind:direct`, kategori hanya low-reasoning+workflow, hint low-reasoning = 8B (`metadata.ts:8-27`); spec mengunci capabilities (`__tests__/apertus.adapter.spec.ts:57-66`) |
| anthropic | Bespoke `@ai-sdk/anthropic` | true | true | 3 model statis | `ai.adapter.ts:1,24-26,38,106` — SDK berat + wire format Messages sendiri (header `anthropic-version` :59-61); paling jauh dari kriteria "HTTP polos" |
| kimi | OAI-compatible `https://api.moonshot.ai/v1` | true (semua model) | true | 7 model, 1 reasoning | `ai.adapter.ts:16,28,57-61` — bisa dipakai tanpa tools, tetapi permukaan capabilities lebih lebar dari kebutuhan pilot |
| minimax | OAI-compatible `https://api.minimax.io/v1`, `ipFamily:4` | true (default) | (default true di base) | **Tidak ada** (`undefined` → model id `default` dari base, `ai-helpers.ts:280-282`) + kunci platform CN wajib baseURL tenant | `libraries/providers/minimax/src/v1/ai.adapter.ts:4-17` — dua masalah pilot: model harus dari live `listModels`, dan kunci CN menuntut tenant baseURL yang pilot larang |
| nvidia | OAI-compatible `https://integrate.api.nvidia.com/v1` | true | false | 6 model, mayoritas reasoning | `ai.adapter.ts:9,58-62` — model reasoning menambah risiko konten kosong/field ekstra di ekstraksi teks polos |
| qwen | OAI-compatible `https://dashscope.aliyuncs.com/compatible-mode/v1` | true (default) | true | **Tidak ada** (sama seperti minimax) | `libraries/providers/qwen/src/v1/ai.adapter.ts:4` |
| zai | OAI-compatible `https://api.z.ai/api/paas/v4` | true | true | 6 model, sebagian reasoning | `ai.adapter.ts:16-27,52-56` |

**Rekomendasi: apertus.** Satu-satunya direct yang secara kode *melarang* tool-calling dan vision — permukaan agentic tidak bisa "tidak sengaja" ikut terbawa. Model hint low-reasoningnya (8B) adalah model termurah/tercepat di katalognya, cocok untuk ghost completion. Trade-off jujur: apertus adalah provider yang kurang dikenal dibanding kimi/zai, sehingga **live smoke dengan kunci nyata** bergantung pada ketersediaan kunci org penguji; seluruh verifikasi otomatis pilot memakai upstream palsu terinjeksi (pola port `safe-fetch.ts:26-27`), jadi ini tidak menghalangi merge. Bila PM memprioritaskan kunci live yang umum dimiliki, runner-up adalah **kimi** dengan alasan yang sama (OAI-compatible, katalog statis) dikurangi satu poin: capabilities-nya `tools:true, vision:true`.

---

## 4. Rancangan pilot (kontrak level-pattern port)

### 4.1 Permukaan: port `POST /ai/suggest` (bukan endpoint completion generik baru)

Legacy tidak punya completion generik (§1.1); permukaan terdekat yang jujur dan hidup adalah ghost completion. Pilot memportnya dengan semantik legacy persis, dengan **dua penyederhanaan yang dinyatakan eksplisit**:

- **Tanpa brand/platform passthrough di v1**: DTO legacy membawa `platform?`/`brandId?` untuk brand voice (`ai-user.controller.ts:64-74`, diteruskan ke `_loadBrandVoice` `ai-model.provider.ts:964-999`). Pilot v1 menerima DTO lebih kecil (`{prefix}` saja, §4.2) dan menambahkan brand voice sebagai fase bersamaan dengan port composer FE — dicatat sebagai deviasi sadar, bukan diam-diam.
- **Tanpa semantic cache dan guardrail engine**: keduanya fitur governance legacy (§1.5) yang tidak punya padanan port; pilot menggantinya dengan batas keras input/output + budget caps (§4.5–4.6) dan mencatat sisanya sebagai risiko yang diterima (§5).

Yang **dipertahankan persis**: hanya ekor 800 char yang dikirim; system prompt + instruksi bentuk-prompt dari konstanta server legacy (`ai-user.controller.ts:1014-1034`); prefix <10 char → `{suggestion:""}` tanpa outbound (:1003-1005); keluaran trim+clip 200 char (:56, :1037-1041); semua kegagalan → 200 kosong (:1042-1049). Dua pengetatan server-side yang disengaja: (a) `max_tokens` eksplisit pada request upstream (legacy hanya mengandalkan instruksi prompt "at most 12 words" :1025), (b) pre-check budget caps sebelum outbound (legacy: `checkBudget` di dalam `generateText`, `BudgetExceeded` tertelan oleh catch suggest — efek akhirnya sama untuk suggest, tetapi pilot memeriksanya sebelum kredensial dipakai).

### 4.2 Endpoint + DTO

- **Route**: `POST /ai/suggest`, file baru mengikuti pola route port (mis. `apps/api/src/routes/ai-suggest.ts`, dipasang di `apps/api/src/app.ts` di samping `createAiSettingsRoute` :120-121), service baru (mis. `apps/api/src/services/ai-suggest-service.ts`) dengan upstream `safeFetch` terinjeksi untuk test.
- **DTO Zod strict** (menolak field tak dikenal → 400, pola 4k `ai-settings.ts:17-31`):
  - `prefix`: `z.string().min(1).max(4000)` (legacy `@MaxLength(4000)` `ai-user.controller.ts:60-62`; panjang <10 ditangani service → kosong, mengikuti :1003-1005).
  - **Tidak ada** field `provider`/`providerId`/`model`/`system`/`prompt`/`temperature`/`maxTokens`/`tools`/`stream` — semuanya diresolusi server. Field asing apa pun → 400 (strict).
- **Respons**: envelope `success()` port (`apps/api/src/routes/ai-settings.ts:51-57` pola) dengan data `{ suggestion: string }`. Tidak ada field lain (tidak ada usage, provider, model, kind error) — whitelist total.

### 4.3 Gate (persis dari controller legacy, dinyatakan apa adanya)

| Gate | Legacy `/ai/suggest` | Pilot (rekomendasi SA) |
|---|---|---|
| Sesi + org | `AiUserController` anggota `authenticatedController` (`apps/backend/src/api/api.module.ts:120,147`) → `AuthMiddleware` | `authGuard` + `bindContextOrg`/`resolveOrgContext` — pola 4k (`ai-settings.ts:42-46`) |
| RBAC `@RequirePermission` | **Tidak ada** (route pengecualian terdaftar di `rbac-coverage.spec.ts:200-210`) | **Tidak dipasang di pilot** — mengikuti legacy. ⚠️ Keputusan PM: alternatif port-consistent adalah `posts:create` (pola generator) — itu *pengetatan* terhadap legacy (member tanpa posts:create kehilangan ghost text). SA merekomendasikan mengikuti legacy untuk pilot dan menandai sebagai keputusan §7 |
| Billing `@CheckPolicies` | **Tidak ada** — biaya dikendalikan AI budget caps internal org/provider (§1.5), bukan langganan platform | **Tidak dipasang `billingGuard`**; penggantinya pre-check caps (§4.5). ⚠️ Keputusan PM (§7): memasang `billingGuard` (402) berarti menyelaraskan dengan pola port lain tetapi menyimpang dari legacy |
| CSRF | Otomatis untuk controller cookie-auth (`api.module.ts:243-244`) | Diwarisi dari mekanisme global port untuk POST cookie-auth (pola `ai-model-defaults.ts:41` "CSRF mutasi otomatis") — wajib diverifikasi pada implementasi |
| Throttle | `@Throttle 60/menit` (`ai-user.controller.ts:996`) | Limiter in-memory per org+user 60/menit di service pilot (precedent pola limiter port: `apps/api/src/lib/public-rate-limit.ts:46`; port belum punya throttle global untuk route terautentikasi) — dapat diinjeksi clock-nya untuk test |
| AI budget caps | `checkBudget` sebelum generate (`ai-model.provider.ts:1200-1203`) | Pre-check dari `ai_spend_logs` vs caps config aktif (§4.5) |

### 4.4 Resolusi kredensial + model (semua server-side)

Urutan pilot (satu-satunya jalur; identifier tidak pernah datang dari caller):

1. Ambil config **aktif** org: `organizationId = org konteks`, `isActive=true`, `enabled=true`, `identifier='apertus'` dari `ai_org_provider_configs` (tabel `packages/db/src/schema/media.ts:187-218`). Tidak ada → AI-off → `{suggestion:""}` tanpa outbound, tanpa spend row.
2. Validasi katalog: entri `apertus` ada dan `lifecycle==='active'` (meniru `isAiEnabled` port `ai-settings-service.ts:104-105`; pengetatan dibanding legacy read-path yang masih mengizinkan deprecated untuk inferensi §1.2 — dicatat).
3. Dekripsi kredensial `v2:` dengan pola `resolveCredentials` yang sudah ada (:76-84): bukan `v2:` / gagal decrypt / bukan objek → AI-off. Field `apiKey` wajib string non-kosong setelah trim (cermin `_hasRequiredCredentials` `ai-model.provider.ts:221-227`). **Field `baseURL` pada kredensial diabaikan total oleh pilot** (pengetatan §4.5).
4. Model: (a) `org_default_models` kategori `low-reasoning` bila barisnya menunjuk `apertus` dan `model` terisi (skema `packages/db/src/schema/channels.ts:230-254`; pemetaan scope→kategori `utility→low-reasoning` di `default-categories.ts:40-41`); (b) bila tidak, `defaultModel` config apertus; (c) bila tidak, konstanta server `swiss-ai/apertus-8b-instruct` (hint low-reasoning metadata `libraries/providers/apertus/src/v1/metadata.ts:20-22`). **Bukan** `SURFACE_DEFAULTS` legacy (`gpt-4.1` — ID asing untuk apertus, jebakan §1.3).
5. Bila provider aktif org **bukan** apertus → pilot tidak mengeksekusi provider lain (tidak ada resolusi provider alternatif, tidak ada fallback). Respons kosong. Ini membatasi pilot pada org yang memang mengaktifkan apertus — konsisten dengan maksud pilot satu provider.

### 4.5 Egress (satu-satunya panggilan keluar pilot)

- **URL literal server**: konstanta `https://api.publicai.co/v1/chat/completions` (host+path dari adapter legacy `libraries/providers/apertus/src/v1/ai.adapter.ts:34` — `https://api.publicai.co/v1` — ditambah path chat completions gaya OAI yang dipakai `createOpenAI` di jalur legacy `ai-helpers.ts:321-325`). Tidak ada komponen URL dari DB, kredensial, atau request. Katalog port tidak diubah untuk ini (konstanta di modul executor).
- **Transport**: `safeFetch` port (`apps/api/src/lib/safe-fetch.ts`) dengan opsi eksplisit: `timeoutMs: 30_000` (selaras default outbound port :38; jauh di bawah cap caller 300 dtk :40 dan jauh lebih ketat dari 300 dtk jalur baseURL-tenant legacy `ai-helpers.ts:305`), `maxBytes: 262_144` (256 KiB — respons suggestion kecil; default port 10 MiB :42 terlalu longgar untuk pilot), `followRedirects: false` (POST tanpa follow :78-84).
- **Request whitelist**: `POST`, header `Authorization: Bearer <apiKey>` (dari memori proses saja) + `Content-Type: application/json`; body JSON hanya `{ model, messages: [{role:"system",content:<konstanta legacy>},{role:"user",content:<template legacy berisi ekor 800 char>}], max_tokens: 64, stream: false }`. Tanpa `tools`/`functions`/`response_format`/`temperature` (utility legacy pun tidak mengirim temperature; `createLanguageModel` hanya meneruskan temperature permukaan generator `ai-model.provider.ts:1220-1222`).
- **Satu percobaan.** Tanpa retry, tanpa fallback provider, tanpa circuit-breaker di pilot (ketiganya ada di legacy §1.5 dan secara eksplisit ditunda — §4.7).
- **Respons whitelist**: parse JSON terikat `maxBytes`; ambil hanya `choices[0].message.content` bila string; token usage hanya `usage.prompt_tokens`/`usage.completion_tokens` bila integer ≥0 (di-cap wajar, mis. ≤1_000_000). Body upstream lain dibuang. Non-2xx / JSON tak valid / timeout / konten kosong → perlakukan sebagai kegagalan: log internal hanya `{provider:'apertus', kind, upstreamStatus}` dengan `kind` mengikuti taksonomi legacy (`upstream-error.ts:118-142`), **tidak** merefleksikan body/prompt/kunci; respons eksternal tetap `{suggestion:""}` (semantik suggest). Khususnya status upstream **tidak pernah** dimainkan ulang sebagai status HTTP kita (pelajaran legacy `upstream-error.ts:10-19`).

### 4.6 Metering dan batas (menggantikan budget governance legacy, versi minimal)

- **Pre-check**: jumlahkan `ai_spend_logs.cost_usd` org ini (dan baris provider `apertus`) untuk bulan berjalan/hari berjalan; bandingkan dengan `budgetMonthlyCap`/`budgetDailyCap` pada config aktif (nullable = tanpa cap, pola `budget.service.ts:393-418`). Melewati cap (dengan buffer kecil seperti legacy `RESERVATION_BUFFER` :36) → `{suggestion:""}` tanpa outbound.
- **Record**: setelah sukses upstream, sisipkan satu baris `ai_spend_logs` (`packages/db/src/schema/media.ts:220-256`): `organizationId`, `userId` sesi, `provider:'apertus'`, `model` terpakai, `scope:'utility'`, token dari usage (0 bila tak ada), `costUsd` estimasi. Kegagalan pencatatan tidak menggagalkan respons (cermin legacy `_recordUsage` best-effort `ai-model.provider.ts:1121-1125`).
- **Estimasi biaya**: legacy memakai tabel harga + fallback rate OpenAI untuk provider tak dikenal (`ai-model.provider.ts:36-50,1048-1051`) — apertus tidak ada di tabel. Pilot memakai konstanta estimasi yang sama jalurnya dan menandainya **placeholder keputusan PM** (§7): yang penting untuk caps adalah ada angka monoton, bukan akurasi tagihan (org membayar provider langsung/BYOK). Alternatif jujur yang boleh dipilih PM: catat token saja dengan `costUsd=0` dan caps berbasis token — tetapi itu mengubah semantik caps yang sudah tersimpan sebagai USD.
- **Audit**: tidak ada penulisan audit terpisah untuk generasi — di legacy pun tidak ada (audit log adalah untuk perubahan governance/settings admin, `ai-settings.controller.ts:129-133`); jejak generasi adalah baris spend. Tabel `ai_settings_audits` port (`media.ts:306-320`) tidak disentuh pilot.

### 4.7 Yang DILARANG di pilot (eksplisit)

1. Streaming (`stream:true`, SSE/NDJSON, `doStream`) — milestone terpisah §6.
2. Tool-calling/function-calling apa pun (parameter `tools` dilarang pada request; provider pilot memang `tools:false`).
3. Multi-provider fallback diam-diam (termasuk `fallbackProvider` legacy) dan retry HTTP otomatis.
4. **Env fallback apa pun** (tidak membaca `OPENAI_API_KEY`/`ANTHROPIC_API_KEY`/env AI lain — invarian 4k, teruji `phase4k.test.ts:168-192`).
5. Tenant `baseURL` dari kredensial org sebagai host egress (legacy mengizinkan lewat SSRF-safe fetch `ai-helpers.ts:292-309`; pilot melarang agar permukaan SSRF pilot = nol. Provider yang *membutuhkannya* — `openai-compatible` — ditunda sebagai desain terpisah §6).
6. Caller memilih provider/model/system/temperature (DTO §4.2 membuatnya mustahil).
7. Penyimpanan hasil otomatis ke media library/post/draft — permukaan suggest memang tidak menyimpan apa pun di legacy (§1.1); pilot mempertahankan itu. (Permukaan yang intinya menyimpan hasil adalah generator — domain fase lanjutan, bukan pilot.)
8. Permukaan agent/MCP/copilot dan eksekusi studio media — di luar pilot.
9. Semantic cache dan guardrail engine — tidak dipasang diam-diam; ketiadaannya dinyatakan (§5).
10. Merefleksikan body error upstream, prompt, atau kredensial ke respons/log/penyimpanan error.

### 4.8 Teks layar (bahasa pengguna)

Pilot adalah endpoint BE tanpa halaman FE baru; satu-satunya teks terlihat pengguna adalah kelanjutan kalimat itu sendiri (konten pengguna) dan — bila kosong — tidak ada teks. Tabel ini mengunci perilaku tersebut untuk fase FE ghost-completion berikutnya:

| Elemen layar | Teks final |
|---|---|
| Ghost completion tersedia | Kelanjutan kalimat ditampilkan sebagai teks saran redup di composer (konten dari model; bukan label sistem) |
| AI belum dikonfigurasi org / budget habis / provider gagal | **Tidak ada teks apa pun** (suggestion kosong — `ai-user.controller.ts:1042-1049`); tidak ada toast/modal |
| Status AI di Pengaturan AI (sudah ada, 4k/5) | "Fitur AI tidak memakai kunci bawaan server" (`apps/web/src/pages/AiSettingsPage.tsx:506`) — tidak diubah pilot |

Dilarang tampil: ID provider mentah sebagai pesan error, status HTTP upstream, nama model internal, atau penjelasan engine. Tidak ada utang copy baru pada pilot.

---

## 5. Risiko, gerbang, dan acceptance untuk security review

### 5.1 Risiko teratas

| # | Risiko | Penjelasan dari bukti | Mitigasi pilot |
|---|---|---|---|
| P1-1 | Biaya tak terkendali | Satu keystroke memicu panggilan berbayar; legacy menahan dengan throttle 60/mnt (`ai-user.controller.ts:996`) + budget caps + cache. Port belum punya ketiganya | Throttle 60/mnt per org+user (§4.3), pre-check caps + spend record (§4.6), `max_tokens:64`, ekor 800 char. Tanpa cache (diterima sadar: ghost completion memang hampir selalu unik per keystroke) |
| P1-2 | Kebocoran kredensial/prompt lewat error/log | API key hanya boleh hidup di header request; body upstream bisa memantulkan prompt. Legacy sendiri memotong detail error 401 maks 200 char (`ai-helpers.ts:384`) — pilot lebih ketat: nol refleksi | §4.5 whitelist respons + log hanya kind/status; test acceptance §5.2 memeriksa prompt & key tidak muncul di respons/log |
| P1-3 | SSRF lewat host dari data org | Legacy mengizinkan kredensial `baseURL` tenant (dengan safeFetch + validasi simpan). Katalog port pun belum punya host. Bila pilot memakai `baseURL` kredensial, org bisa mengarahkan egress ke host arbitrer dengan kredensialnya sendiri | Host literal konstanta server (§4.5); kredensial `baseURL` diabaikan; provider tenant-URL ditunda (§6) |
| P1-4 | Status upstream dimainkan ulang | Provider 401 → logout paksa FE; 429 → toast rate-limit kita; 402 → modal billing kita (persis kegagalan yang didokumentasikan legacy, `upstream-error.ts:10-19`) | Semua kegagalan upstream → 200 `{suggestion:""}`; kind hanya untuk log internal |
| P2-1 | Prompt injection oleh teks user sendiri | User org sendiri yang menulis prefix; dampaknya terbatas pada saran untuk dirinya. System prompt tetap dan konten user selalu di role `user` terpisah | Diterima untuk pilot; tidak ada tool yang bisa dipanggil model, tidak ada aksi sampingan |
| P2-2 | Tanpa guardrail engine | Legacy punya checkInput/checkOutput per org (§1.5); pilot tidak memportnya. Dampak pilot: PII di prefix terkirim ke provider (org sendiri yang mengirim), keluaran tidak disaring | Risiko diterima sadar untuk pilot teks-saran; wajib disebut di acceptance: tidak ada klaim guardrail. Fase permukaan konten publik (hashtags dll) harus memutuskan lagi |
| P2-3 | Respons tak terstruktur dari provider | Provider OAI-compatible bisa mengembalikan `content` bukan string (parts), usage absen, atau JSON inkompatibel | Parser whitelist menolak selain string (§4.5); kegagalan = kosong |
| P2-4 | Rate-limit provider / ketersediaan | Tidak ada retry di pilot; kegagalan sesaat = saran kosong (perilaku suggest legacy memang begitu) | Diterima; circuit-breaker/retry adalah desain fase berikutnya |

### 5.2 Daftar acceptance usulan untuk security reviewer (sebelum implementasi)

Reviewer diminta memeriksa/menolak bila satu pun gagal:

1. **AI-off total**: org tanpa config aktif (dan varian: config nonaktif, kredensial bukan `v2:`, decrypt gagal, katalog lifecycle bukan active) → `{suggestion:""}` **dan nol panggilan outbound** (fetch spy) **dan nol baris spend**.
2. **Env dummy**: dengan `OPENAI_API_KEY` dkk terisi sampah (meniru `phase4k.test.ts:168-192`) hasil sama seperti (1).
3. **Isolasi org**: kredensial org A tidak pernah dipakai untuk org B; config B tidak menimpa A (pola IDOR `phase4k.test.ts:199-203`).
4. **Host terkunci**: egress hanya ke `https://api.publicai.co/v1/chat/completions`; kredensial berisi `baseURL` jahat (mis. `http://127.0.0.1/…` atau host lain) tetap tidak dipakai; 3xx dari upstream tidak diikuti dan header `Authorization` tidak bocor ke mana pun (`followRedirects:false`).
5. **DTO strict**: field asing (`provider`, `model`, `system`, `tools`, `stream`) → 400; `prefix` >4000 char → 400.
6. **Batas**: prefix <10 char → kosong tanpa outbound; ekor yang dikirim ≤800 char (diperiksa dari body yang ditangkap fetch spy); suggestion ter-clip ≤200 char; `max_tokens` pada request = 64; `stream:false`; tanpa `tools`.
7. **Timeout & ukuran**: upstream lambat → batal pada 30 dtk (fetch spy dengan signal); respons >256 KiB → gagal aman → kosong.
8. **Error mapping**: upstream 401/402/429/500/timeout → respons tetap 200 kosong; tidak ada status/body upstream di respons; log tidak mengandung prompt, prefix, body, atau apiKey (grep atas output log test).
9. **Budget**: dengan cap harian terpenuhi dari spend sebelumnya → kosong tanpa outbound; sukses → tepat satu baris `ai_spend_logs` scoped org+user, scope `utility`, provider `apertus`; org lain tidak melihat baris itu lewat spend read 4k.
10. **Throttle**: panggilan ke-61 dalam semenit (org+user sama) ditolak/dikosongkan tanpa outbound; org/user lain tidak ikut terjerat.
11. **Gate**: tanpa sesi → 401; org konteks orang lain tidak bisa dipalsukan via header/body (org selalu dari konteks sesi — pola `resolveOrgContext`); keputusan RBAC/billing §7 sudah diratifikasi tertulis sebelum merge.
12. **Tidak ada permukaan lain**: route hanya `POST /ai/suggest`; `POST /ai/generate` tetap 404 (test lama `phase4s.test.ts:306` tetap hijau); tidak ada file executor yang memanggil `fetch` global langsung (hanya `safeFetch`).

### 5.3 Dictionary/Flow yang relevan

- `qa/dictionary/**`, `qa/flows/**`: **missing** — direktori `qa/` tidak ada di tree refactor ini, jadi tidak ada dictionary/flow yang bisa diwarisi; PM perlu membuat fixture baru (status: `missing`).
- Fixture invarian yang relevan dan sudah hidup di port (untuk disalin ke prompt verifikasi): env-dummy AI-off (`apps/api/src/phase4k.test.ts:168-192`), IDOR config AI (`phase4k.test.ts:199-203`), spend-read scoped org (`phase4k.test.ts:237`), kontras 404 generasi (`apps/api/src/phase4s.test.ts:306`), harness injeksi transport tanpa network (`apps/api/src/lib/safe-fetch.ts:26-27`).

---

## 6. Pecahan lanjutan sesudah pilot (berdasarkan bukti, bukan daftar 31 nama)

### 6.1 Klaster provider (sumbu executor)

| Klaster | Isi | Pekerjaan khas |
|---|---|---|
| **A. Pilot + direct OAI-compatible teks** | apertus (pilot), lalu kimi, zai, nvidia, minimax, qwen | Executor sama, tambah konstanta host+model per provider. Bedakan per provider: minimax butuh keputusan `ipFamily:4` (`ai.adapter.ts:16`) dan kunci CN (baseURL tenant — konflik dengan larangan pilot; perlu desain keputusan §7); qwen endpoint DashScope; kimi/zai punya model reasoning (ekstraksi `content` vs field reasoning per provider harus diverifikasi per provider, bukan diasumsikan) |
| **B. Hub OAI-compatible** | deepinfra, siliconflow, demonroute | Host+model sama polanya; model ID hub bisa berprefix `provider/model` — resolusi model dari defaults org menjadi lebih penting daripada konstanta server |
| **C. Tenant-URL** | openai-compatible (`requireBaseURL:true`, host kosong di adapter) | **Desain keamanan tersendiri**: validasi simpan ala `_assertBaseURLSafe` legacy (`agents/providers/ai.md:149`) yang diportkan + safeFetch untuk inferensi + melarang header kredensial bocor lintas origin. Jangan digabung ke klaster A/B |
| **D. Bespoke SDK** | anthropic, openai, google, azure, bedrock, vertex, cohere, mistral, groq, deepseek, togetherai, fireworks, perplexity, xai, gateway, openrouter | Keputusan arsitektur PM dulu: (i) hand-roll wire protocol per keluarga (Messages API anthropic, generateContent google, Responses openai) atau (ii) adopsi paket `@ai-sdk/*` di port (port saat ini nol dependensi AI, `apps/api/package.json:12-19`). Azure/Bedrock/Vertex menyangkut auth cloud (bukan apiKey sederhana) — kandidat ditunda/paling akhir |
| **E. Action** | bitdeer, gmihub, lightning, meta-llama, vultr (`hasModelList:false`) | Jalur OAI-compatible sama, tetapi model tidak bisa di-enumerasi — resolusi model sepenuhnya dari config org/defaults; verifikasi per provider sebelum dijanjikan |

### 6.2 Urutan permukaan

1. **Pilot**: `POST /ai/suggest` × apertus (§4).
2. **Utility template tetap** (hashtags, translate, variants, compliance, repurpose, best-time, comment-reply): syaratnya adalah dukungan **JSON mode** per provider (`responseFormat:{type:'json'}` legacy `ai-model.provider.ts:1312` + parse zod :1330-1344) — untuk apertus belum terbukti (capabilities-nya minimal); urutan provider untuk permukaan ini mengikuti hasil bukti per provider, bukan daftar.
3. **Generator** (`/posts/generator`): mesin LangGraph multi-node + NDJSON streaming + gambar — butuh SA sendiri; gate-nya berbeda (`posts:create` + billing 402) dan hasil akhirnya bisa menjadi post, jadi bukan "penyimpanan otomatis" melainkan alur wizard.
4. **Streaming sebagai milestone terpisah**, dengan syarat eksplisit: (a) pola transport streaming port (SSE/NDJSON) dipilih, (b) metering tepat-sekali saat stream selesai (warisan masalah legacy `ai-model.provider.ts:748-781`), (c) pembatalan saat klien putus, (d) abort upstream tidak meninggalkan baris spend ganda. Controller generator legacy adalah preseden NDJSON (`posts.controller.ts:307-332`).
5. **Agent chat / Copilot** (`/copilot/chat`, `/copilot/agent`): bergantung pada keputusan runtime agent (`mastra_*` per inventory PM) — domain tersendiri, bukan lanjutan executor teks.
6. **MCP**: bergantung pada auth OAuth MCP (`start.mcp.ts`) — domain tersendiri.
7. **Eksekusi studio media (34)**: domain turunan lewat `AiMediaService`/media providers, bukan permukaan teks; katalog port 4ag setelah pilot publisher saya sudah menyatakan generate 404 read-only — SA eksekusi studio perlu peta jalur media legacy sendiri (di luar analisis ini).

---

## 7. Keputusan yang butuh PM/human (SA tidak memutuskan sendiri)

1. **Gate pilot: RBAC/billing.** Rekomendasi SA: mengikuti legacy (tanpa keduanya, §4.3). Alternatif: `posts:create` + `billingGuard`. Konsekuensi masing-masing dinyatakan di §4.3 — perlu ratifikasi tertulis (juga syarat acceptance §5.2-11).
2. **Estimasi biaya pilot** (§4.6): konstanta fallback legacy vs caps berbasis token vs tarif apertus aktual. SA merekomendasikan memakai jalur fallback legacy dengan komentar placeholder, USD tetap satuan caps yang tersimpan.
3. **Brand voice passthrough** (`platform`/`brandId`): ditunda dari pilot v1 (§4.1) — PM mengonfirmasi penundaan atau memasukkannya ke pilot (biaya: baca `ai_brand_profiles` scoped org + suffix system, kecil tetapi menambah permukaan).
4. **Live smoke**: ketersediaan kunci apertus nyata untuk smoke manual manusia (verifikasi otomatis tidak butuh kunci). Bila tidak tersedia, pilihan: terima smoke palsu-terinjeksi saja untuk pilot, atau tukar provider ke kimi (§3).
5. **Strategi dependensi fase bespoke** (§6.1-D): hand-rolled per keluarga protocol vs adopsi `@ai-sdk/*` — keputusan sebelum klaster D dibuka.
6. **Drift SSOT** (§2.3): koreksi `AGENTS.md:194` dan `agents/providers/overview.md:216` pada Phase 10 (SA hanya mencatat).

## 8. Catatan cakupan

Permukaan media AI (`/ai/media`, AiMediaService, mutasi gambar/video/suara) dan AI designer hanya disinggung sebagai pemisah domain (§6.2-7) — breakdown-nya milik analisis media/studio, bukan analisis generasi teks ini. Tidak ada perubahan schema yang diusulkan; tidak ada kode yang ditulis dalam analisis ini.
