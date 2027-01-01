import { and, eq, gte, sql } from 'drizzle-orm';
import type { LocalDbClient } from '@penglaris/db';
import { aiOrgProviderConfigs, aiSpendLogs, orgDefaultModels, organizations } from '@penglaris/db';
import { AI_CATALOG_BY_ID, type AiCatalogEntry } from '../lib/ai-provider-catalog';
import { decryptSecret, isEncrypted } from '../lib/encryption';
import { safeFetch, SafeFetchError, type SafeFetchDeps } from '../lib/safe-fetch';

/**
 * Pilot AI generation 4ax/4ay/4az/4ba:
 * {apertus, kimi, zai, nvidia, demonroute} × POST /ai/suggest
 * (security_0001_ai-suggest-pilot A1–A14 berlaku identik per provider).
 *
 * Satu-satunya permukaan publik method `suggest({orgId,userId,prefix})`. Semua
 * pagar (throttle per-org, resolusi baris aktif, caps dua lapis, egress terpin,
 * spend, telemetri) hidup DI DALAM method ini agar pemanggil internal mana pun
 * mewarisi pagar yang sama (A9/A10/A13).
 *
 * Single-process dinyatakan: limiter per-org in-process dan pre-check sum DB
 * hanya bermakna pada satu proses. Scale-out multi-instance = hard gate baru
 * (reservasi atomik terdistribusi + re-review security) sebelum diizinkan.
 */
interface AiSuggestProviderSpec {
  readonly identifier: 'apertus' | 'kimi' | 'zai' | 'nvidia' | 'demonroute';
  readonly chatUrl: string;
  readonly defaultModel: string;
  /** Katalog model statis adapter legacy (bukan dari config tenant). */
  readonly catalogModels: ReadonlySet<string>;
}

/**
 * Tabel spec server tunggal. Host & model berasal dari adapter legacy aktual:
 * - apertus: libraries/providers/apertus/src/v1/ai.adapter.ts:16-34 + metadata.ts:20-22
 * - kimi: libraries/providers/kimi/src/v1/ai.adapter.ts:12-54 + metadata.ts:20-24
 * - zai: libraries/providers/zai/src/v1/ai.adapter.ts:12-56 + metadata.ts:20-25
 * - nvidia: libraries/providers/nvidia/src/v1/ai.adapter.ts:10-63 + metadata.ts:20-25
 * - demonroute: libraries/providers/demonroute/src/v1/ai.adapter.ts:8-32 + metadata.ts:17-25
 * Lifecycle/version tervalidasi dari katalog port 4k (lib/ai-provider-catalog.ts:20-60).
 */
const SUGGEST_PROVIDER_SPECS: ReadonlyMap<string, AiSuggestProviderSpec> = new Map([
  ['apertus', {
    identifier: 'apertus',
    chatUrl: 'https://api.publicai.co/v1/chat/completions',
    defaultModel: 'swiss-ai/apertus-8b-instruct',
    catalogModels: new Set(['swiss-ai/apertus-8b-instruct', 'swiss-ai/apertus-70b-instruct']),
  }],
  ['kimi', {
    identifier: 'kimi',
    chatUrl: 'https://api.moonshot.ai/v1/chat/completions',
    defaultModel: 'kimi-k2-turbo-preview',
    catalogModels: new Set([
      'kimi-k2-0905-preview', 'kimi-k2-turbo-preview', 'kimi-k2-thinking',
      'kimi-latest', 'moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k',
    ]),
  }],
  ['zai', {
    identifier: 'zai',
    chatUrl: 'https://api.z.ai/api/paas/v4/chat/completions',
    defaultModel: 'glm-4.5-air', // metadata.ts:22 low-reasoning[0], non-reasoning di ai.adapter.ts:26-34
    catalogModels: new Set([
      'glm-4.6', 'glm-4.5', 'glm-4.5-air', 'glm-4.5-flash', 'glm-4.5v', 'glm-4-plus',
    ]),
  }],
  ['nvidia', {
    identifier: 'nvidia',
    chatUrl: 'https://integrate.api.nvidia.com/v1/chat/completions',
    defaultModel: 'nvidia/nemotron-nano-9b-v2', // metadata.ts:21 low-reasoning[0], katalog ai.adapter.ts:52-56
    catalogModels: new Set([
      'nvidia/nemotron-3-super-120b-a12b', 'nvidia/nemotron-3-nano-30b-a3b',
      'nvidia/llama-3.3-nemotron-super-49b-v1.5', 'nvidia/llama-3.1-nemotron-ultra-253b-v1',
      'nvidia/llama-3.1-nemotron-70b-instruct', 'nvidia/nemotron-nano-9b-v2',
    ]),
  }],
  ['demonroute', {
    identifier: 'demonroute',
    chatUrl: 'https://api.demonroute.com/v1/chat/completions',
    defaultModel: 'NousResearch/Hermes-3-Llama-3.1-8B', // metadata.ts:21 low-reasoning[0], katalog ai.adapter.ts:8-19
    catalogModels: new Set(['NousResearch/Hermes-3-Llama-3.1-8B']),
  }],
]);
// Invariant spec: defaultModel wajib anggota katalog statis provider itu.
for (const [key, spec] of SUGGEST_PROVIDER_SPECS) {
  if (spec.identifier !== key || !spec.catalogModels.has(spec.defaultModel)) {
    throw new Error(`Spec provider AI pilot tidak konsisten: ${key}`);
  }
}
const SUGGEST_VERSION = 'v1';
const MIN_PREFIX = 10; // ai-user.controller.ts:60-62,1002-1005
const CONTEXT_CHARS = 800; // ai-user.controller.ts:54,1010
const MAX_SUGGESTION_CHARS = 200; // ai-user.controller.ts:56,1037-1041
const MAX_TOKENS = 64;
const TIMEOUT_MS = 30_000;
const MAX_BYTES = 262_144;
const THROTTLE_LIMIT = 60; // ai-user.controller.ts:996; tracker per-org throttler.provider.ts:35-38
const THROTTLE_WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 5_000;

// System prompt & template persis legacy ai-user.controller.ts:1014-1034.
const SYSTEM_PROMPT =
  'You are an inline writing assistant. You complete a sentence the user is in the middle of typing, matching their voice, register and language exactly.';
function userPrompt(context: string): string {
  return `Continue this social media post from exactly where it stops.

Post so far:
"""
${context}
"""

Rules:
- Output ONLY the continuation, nothing else.
- Do not repeat any of the text above.
- No preamble, no quotes, no explanation.
- At most 12 words, and stay on the same thought.
- Do not add hashtags, emoji or a call to action unless the post already uses them.`;
}

/**
 * Tarif placeholder dari fallback legacy (ai-model.provider.ts:36-50,1048-1050;
 * apertus absen dari tabel harga). Input terikat: system+template+ekor 800
 * char ≈ ≤350 token (prompt.length/4) → perCallCeiling ≈ $0,0001 yang dibulatkan
 * ke atas. Buffer wajib ≥ 60 × perCallCeiling untuk menutup satu jendela throttle
 * penuh pada race pre-check→egress (A10, security report §4.2–4.3).
 * Tagihan aktual tetap di kredit BYOK org; caps adalah pacing aproksimasi.
 */
const PLACEHOLDER_INPUT_RATE_PER_1K = 0.00015;
const PLACEHOLDER_OUTPUT_RATE_PER_1K = 0.0006;
const PER_CALL_CEILING_USD = 0.0001;
const CAP_BUFFER_USD = THROTTLE_LIMIT * PER_CALL_CEILING_USD;
const MAX_TOKEN_COUNT = 1_000_000;

type TelemetryKind =
  | 'ai_off'
  | 'throttle'
  | 'caps_exceeded'
  | 'blocked'
  | 'timeout'
  | 'too_large'
  | 'upstream_error'
  | 'invalid_response'
  | 'internal'
  | 'spend_record_failed';

/** Satu baris log whitelist, tanpa prompt/completion/apiKey/body/err.message (A14). */
function logSuggestion(
  provider: AiSuggestProviderSpec['identifier'],
  kind: TelemetryKind,
  durationMs: number,
  upstreamStatus?: number,
): void {
  console.warn(JSON.stringify({
    provider,
    kind,
    ...(upstreamStatus !== undefined ? { upstreamStatus } : {}),
    durationMs,
  }));
}

/**
 * Bucket 60/menit per ORG (paritas legacy, bukan org+user). Satu instance
 * bersama di aplikasi; dihitung sinkron sebelum await/caps/egress (A9).
 */
class OrgSuggestRateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit = THROTTLE_LIMIT,
    private readonly windowMs = THROTTLE_WINDOW_MS,
    private readonly now: () => number = () => Date.now(),
  ) {}

  allow(orgId: string): boolean {
    const t = this.now();
    if (this.buckets.size > MAX_TRACKED_KEYS) {
      for (const [key, bucket] of this.buckets) {
        if (bucket.resetAt <= t) this.buckets.delete(key);
      }
      if (this.buckets.size > MAX_TRACKED_KEYS) this.buckets.clear();
    }
    const current = this.buckets.get(orgId);
    if (!current || current.resetAt <= t) {
      this.buckets.set(orgId, { count: 1, resetAt: t + this.windowMs });
      return true;
    }
    if (current.count >= this.limit) return false;
    current.count++;
    return true;
  }
}

function tokenCount(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0) return null;
  return Math.min(raw, MAX_TOKEN_COUNT);
}

export interface AiSuggestInput {
  orgId: string;
  userId: string;
  prefix: string;
}

export interface AiSuggestServiceDeps {
  db: LocalDbClient;
  encryptionKey?: string;
  catalogMap?: ReadonlyMap<string, AiCatalogEntry>;
  /** Test-only transport; produksi selalu memakai default terpin. */
  egress?: SafeFetchDeps;
  /** Test-only clock; produksi memakai Date.now(). */
  clock?: () => number;
}

export class AiSuggestService {
  private readonly db: LocalDbClient;
  private readonly encryptionKey?: string;
  private readonly catalogMap: ReadonlyMap<string, AiCatalogEntry>;
  private readonly egress: SafeFetchDeps;
  private readonly now: () => number;
  private readonly limiter: OrgSuggestRateLimiter;

  constructor(deps: AiSuggestServiceDeps) {
    this.db = deps.db;
    this.encryptionKey = deps.encryptionKey;
    this.catalogMap = deps.catalogMap ?? AI_CATALOG_BY_ID;
    this.egress = deps.egress ?? {};
    this.now = deps.clock ?? (() => Date.now());
    this.limiter = new OrgSuggestRateLimiter(THROTTLE_LIMIT, THROTTLE_WINDOW_MS, this.now);
  }

  /**
   * Satu-satunya jalur generasi pilot. Pasca-DTO tidak pernah melempar dan tidak
   * pernah mengembalikan selain `{suggestion: string}` (A8).
   */
  async suggest(input: AiSuggestInput): Promise<{ suggestion: string }> {
    const started = this.now();
    // Baseline apertus untuk pra-resolusi (paritas pilot); diganti begitu baris
    // aktif terpetakan ke spec provider pilihan.
    let telemetryProvider: AiSuggestProviderSpec['identifier'] = 'apertus';
    const emit = (kind: TelemetryKind, upstreamStatus?: number) =>
      logSuggestion(telemetryProvider, kind, Math.max(0, Math.round(this.now() - started)), upstreamStatus);
    let emitted = false;
    const once = (kind: TelemetryKind, upstreamStatus?: number) => {
      if (!emitted) {
        emitted = true;
        emit(kind, upstreamStatus);
      }
    };

    try {
      const trimmed = (input.prefix ?? '').trim();
      if (trimmed.length < MIN_PREFIX) return { suggestion: '' };

      // 1) Throttle per-org sinkron SEBELUM resolusi/caps/egress (A9).
      if (!this.limiter.allow(input.orgId)) {
        once('throttle');
        return { suggestion: '' };
      }

      // 2) Satu query baris aktif org → spec deterministik {apertus,kimi};
      //    di luar himpunan / versi / lifecycle / decrypt v2: / apiKey → AI-off
      //    persis A1. TANPA fallback antar-provider (P1-1/A1/A13).
      const active = this.db
        .select()
        .from(aiOrgProviderConfigs)
        .where(
          and(
            eq(aiOrgProviderConfigs.organizationId, input.orgId),
            eq(aiOrgProviderConfigs.isActive, true),
            eq(aiOrgProviderConfigs.enabled, true),
          ),
        )
        .get();
      const spec = active ? SUGGEST_PROVIDER_SPECS.get(active.identifier) : undefined;
      if (spec && active) telemetryProvider = spec.identifier;
      const catalogEntry = spec ? this.catalogMap.get(spec.identifier) : undefined;
      if (
        !active ||
        !spec ||
        active.version !== SUGGEST_VERSION ||
        !catalogEntry ||
        catalogEntry.lifecycle !== 'active' ||
        !active.credentials ||
        !isEncrypted(active.credentials)
      ) {
        once('ai_off');
        return { suggestion: '' };
      }
      let apiKey: string;
      try {
        const parsed: unknown = JSON.parse(await decryptSecret(active.credentials, this.encryptionKey));
        if (
          !parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
          typeof (parsed as Record<string, unknown>).apiKey !== 'string'
        ) {
          once('ai_off');
          return { suggestion: '' };
        }
        const candidate = ((parsed as Record<string, string>).apiKey ?? '').trim();
        if (!candidate || candidate.length > 4096) {
          once('ai_off');
          return { suggestion: '' };
        }
        apiKey = candidate;
      } catch {
        once('ai_off');
        return { suggestion: '' };
      }
      // Field URL kredensial lain, `extraConfig` dan blob settings TIDAK PERNAH dibaca di pilot (A3/A7).

      // 3) Caps dua lapis dari ai_spend_logs + organizations.aiBudget* (A10),
      //    sebelum egress. Cap-null ganda = AI-off (keputusan PM cabang (a)).
      const org = this.db
        .select({ aiBudgetDailyCap: organizations.aiBudgetDailyCap, aiBudgetMonthlyCap: organizations.aiBudgetMonthlyCap })
        .from(organizations)
        .where(eq(organizations.id, input.orgId))
        .get();
      if (!org) {
        once('ai_off');
        return { suggestion: '' };
      }
      const caps = [
        org.aiBudgetDailyCap, org.aiBudgetMonthlyCap,
        active.budgetDailyCap, active.budgetMonthlyCap,
      ];
      if (caps.every((cap) => cap === null || cap === undefined) || caps.some((cap) => cap != null && (!Number.isFinite(cap) || cap < 0))) {
        once('ai_off');
        return { suggestion: '' };
      }
      const nowDate = new Date(this.now());
      const dayStart = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()));
      const monthStart = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), 1));
      const sumSince = (since: Date, provider?: string): number => {
        const conditions = [eq(aiSpendLogs.organizationId, input.orgId), gte(aiSpendLogs.createdAt, since)];
        if (provider) conditions.push(eq(aiSpendLogs.provider, provider));
        const row = this.db
          .select({ total: sql<number>`coalesce(sum(${aiSpendLogs.costUsd}), 0)` })
          .from(aiSpendLogs)
          .where(and(...conditions))
          .get();
        const total = Number(row?.total ?? 0);
        return Number.isFinite(total) ? total : Number.MAX_SAFE_INTEGER;
      };
      const dailyOrgSum = sumSince(dayStart);
      const monthlyOrgSum = sumSince(monthStart);
      const dailyProviderSum = sumSince(dayStart, spec.identifier);
      const monthlyProviderSum = sumSince(monthStart, spec.identifier);
      const limits: Array<[number | null | undefined, number]> = [
        [org.aiBudgetDailyCap, dailyOrgSum],
        [org.aiBudgetMonthlyCap, monthlyOrgSum],
        [active.budgetDailyCap, dailyProviderSum],
        [active.budgetMonthlyCap, monthlyProviderSum],
      ];
      if (limits.some(([cap, sum]) => cap != null && sum + CAP_BUFFER_USD >= cap)) {
        once('caps_exceeded');
        return { suggestion: '' };
      }

      // 4) Model dari field whitelisted server (A7): defaults low-reasoning
      //    dengan providerId+version cocok provider terpilih → defaultModel
      //    config → konstanta katalog provider itu; blob diabaikan.
      const defaults = this.db
        .select()
        .from(orgDefaultModels)
        .where(
          and(
            eq(orgDefaultModels.organizationId, input.orgId),
            eq(orgDefaultModels.domain, 'ai'),
            eq(orgDefaultModels.category, 'low-reasoning'),
          ),
        )
        .get();
      let model = spec.defaultModel;
      if (
        defaults &&
        defaults.providerId === spec.identifier &&
        defaults.version === SUGGEST_VERSION &&
        typeof defaults.model === 'string' &&
        defaults.model.trim().length > 0 &&
        defaults.model.length <= 255
      ) {
        model = defaults.model.trim();
      } else if (typeof active.defaultModel === 'string' && active.defaultModel.trim().length > 0) {
        model = active.defaultModel.trim();
      }

      // 5) Satu egress literal, whitelist body, no-follow, timeout/maxBytes eksplisit (A3/A4/A6).
      const context = trimmed.slice(-CONTEXT_CHARS);
      let response: Response;
      try {
        response = await safeFetch(
          spec.chatUrl,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              messages: [
                { role: 'system', content: SYSTEM_PROMPT },
                { role: 'user', content: userPrompt(context) },
              ],
              max_tokens: MAX_TOKENS,
              stream: false,
            }),
            timeoutMs: TIMEOUT_MS,
            maxBytes: MAX_BYTES,
            followRedirects: false,
          },
          this.egress,
        );
      } catch (err) {
        const code = err instanceof SafeFetchError ? err.code : undefined;
        once(
          code === 'BLOCKED_URL' ? 'blocked'
            : code === 'TIMEOUT' ? 'timeout'
              : code === 'RESPONSE_TOO_LARGE' ? 'too_large'
                : 'upstream_error',
        );
        return { suggestion: '' };
      }
      if (response.status < 200 || response.status >= 300) {
        once('upstream_error', response.status);
        return { suggestion: '' };
      }

      // 6) Spend TEPAT SATU baris untuk SETIAP 2xx, termasuk tak berbentuk (A11).
      let suggestion = '';
      let usage: { prompt_tokens?: unknown; completion_tokens?: unknown } | undefined;
      let invalidResponse = false;
      try {
        const json: unknown = await response.json();
        if (json && typeof json === 'object' && !Array.isArray(json)) {
          const body = json as Record<string, unknown>;
          const choices = body.choices;
          const first = Array.isArray(choices) ? choices[0] : undefined;
          const message = first && typeof first === 'object' ? (first as Record<string, unknown>).message : undefined;
          const content = message && typeof message === 'object' ? (message as Record<string, unknown>).content : undefined;
          if (typeof content === 'string') suggestion = content.trim().slice(0, MAX_SUGGESTION_CHARS);
          else invalidResponse = true;
          const rawUsage = body.usage;
          if (rawUsage && typeof rawUsage === 'object' && !Array.isArray(rawUsage)) {
            usage = rawUsage as { prompt_tokens?: unknown; completion_tokens?: unknown };
          }
        } else {
          invalidResponse = true;
        }
      } catch {
        invalidResponse = true;
      }

      const inputTokens = tokenCount(usage?.prompt_tokens);
      const outputTokens = tokenCount(usage?.completion_tokens);
      const estimated =
        ((inputTokens ?? 0) / 1000) * PLACEHOLDER_INPUT_RATE_PER_1K +
        ((outputTokens ?? 0) / 1000) * PLACEHOLDER_OUTPUT_RATE_PER_1K;
      const costUsd =
        inputTokens === null && outputTokens === null
          ? PER_CALL_CEILING_USD
          : Number.isFinite(estimated) && estimated >= 0
            ? estimated
            : PER_CALL_CEILING_USD;
      try {
        this.db
          .insert(aiSpendLogs)
          .values({
            organizationId: input.orgId,
            userId: input.userId,
            provider: spec.identifier,
            model,
            scope: 'utility',
            inputTokens: inputTokens ?? 0,
            outputTokens: outputTokens ?? 0,
            costUsd,
            createdAt: nowDate,
          })
          .run();
      } catch {
        // Best-effort paritas legacy; insert gagal tidak menggagalkan saran (A11).
        once('spend_record_failed');
        return { suggestion };
      }
      if (invalidResponse) once('invalid_response');
      return { suggestion };
    } catch {
      // Catch-all pasca-DTO: kegagalan DB/infrastruktur fail-closed 200 kosong (A8).
      once('internal');
      return { suggestion: '' };
    }
  }
}
