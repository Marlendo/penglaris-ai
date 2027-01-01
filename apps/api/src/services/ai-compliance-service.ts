import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { aiOrgProviderConfigs, aiSpendLogs, orgDefaultModels, organizations } from '@penglaris/db';
import { AI_CATALOG_BY_ID, type AiCatalogEntry } from '../lib/ai-provider-catalog';
import { decryptSecret, isEncrypted } from '../lib/encryption';
import { safeFetch, SafeFetchError, type SafeFetchDeps } from '../lib/safe-fetch';

/**
 * Pilot template 4bc: `checkCompliance` × POST /ai/compliance
 * (security_0001_ai-compliance-pilot B1–B14; SA sa_0001_ai-utility-template §4–5).
 *
 * Ratifikasi tertulis gate (B12/§7): hanya auth+org+CSRF global — TANPA
 * @RequirePermission/RBAC, TANPA billingGuard. Pagar biayanya throttle per-org,
 * caps dua lapis dengan null-ganda AI-off, dan spend teratribusi `userId`.
 * Skenario member zero-grant diterima sadar di bawah pagar itu (§7.2);
 * super-admin tanpa cabang bypass apa pun di jalur ini (grep B14).
 *
 * MEKANISME AKTIVASI B14 = (a) himpunan aktivasi server-side:
 * `COMPLIANCE_LIVE_PROVIDERS` KOSONG di wiring produksi. Provider yang lolos
 * query himpunan {kimi,zai,nvidia,demonroute} tetapi belum masuk himpunan ini
 * → AI-off 502 (B1), walaupun org mengaktifkannya untuk /ai/suggest. Himpunan
 * hanya boleh diisi setelah smoke live `response_format` per provider dicatat
 * PM (kategori hasil saja; transport fake tidak membuktikan penerimaan upstream).
 * Injeksi `liveProviders` adalah TEST-ONLY lewat deps service; wiring produksi
 * di app.ts TIDAK menginjeksikannya.
 *
 * Single-process dinyatakan (B8/§4.3): limiter per-org in-process dan
 * pre-check sum DB hanya bermakna pada satu proses. Scale-out multi-instance
 * = hard gate baru (reservasi atomik terdistribusi + re-review security).
 */
type ComplianceProviderId = 'kimi' | 'zai' | 'nvidia' | 'demonroute';

interface AiComplianceProviderSpec {
  readonly identifier: ComplianceProviderId;
  readonly chatUrl: string;
  readonly defaultModel: string;
  /** Katalog model statis adapter legacy (salinan nilai suggest, BUKAN impor tabelnya). */
  readonly catalogModels: ReadonlySet<string>;
}

/**
 * Tabel spec compliance sendiri — tidak mengimpor/melookup tabel spec suggest
 * (P1-1/B14). Apertus sengaja ABSEN (STOP permukaan ini).
 * Nilai disalin dari spec suggest yang sudah terbukti dari adapter legacy:
 * - kimi: libraries/providers/kimi/src/v1/ai.adapter.ts:12-54 + metadata.ts:20-24
 * - zai: libraries/providers/zai/src/v1/ai.adapter.ts:12-56 + metadata.ts:20-25
 * - nvidia: libraries/providers/nvidia/src/v1/ai.adapter.ts:10-63 + metadata.ts:20-25
 * - demonroute: libraries/providers/demonroute/src/v1/ai.adapter.ts:8-32 + metadata.ts:17-25
 */
const COMPLIANCE_PROVIDER_SPECS: ReadonlyMap<ComplianceProviderId, AiComplianceProviderSpec> = new Map([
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
    defaultModel: 'glm-4.5-air',
    catalogModels: new Set([
      'glm-4.6', 'glm-4.5', 'glm-4.5-air', 'glm-4.5-flash', 'glm-4.5v', 'glm-4-plus',
    ]),
  }],
  ['nvidia', {
    identifier: 'nvidia',
    chatUrl: 'https://integrate.api.nvidia.com/v1/chat/completions',
    defaultModel: 'nvidia/nemotron-nano-9b-v2',
    catalogModels: new Set([
      'nvidia/nemotron-3-super-120b-a12b', 'nvidia/nemotron-3-nano-30b-a3b',
      'nvidia/llama-3.3-nemotron-super-49b-v1.5', 'nvidia/llama-3.1-nemotron-ultra-253b-v1',
      'nvidia/llama-3.1-nemotron-70b-instruct', 'nvidia/nemotron-nano-9b-v2',
    ]),
  }],
  ['demonroute', {
    identifier: 'demonroute',
    chatUrl: 'https://api.demonroute.com/v1/chat/completions',
    defaultModel: 'NousResearch/Hermes-3-Llama-3.1-8B',
    catalogModels: new Set(['NousResearch/Hermes-3-Llama-3.1-8B']),
  }],
]);
const COMPLIANCE_IDENTIFIERS = [...COMPLIANCE_PROVIDER_SPECS.keys()];
for (const [key, spec] of COMPLIANCE_PROVIDER_SPECS) {
  if (spec.identifier !== key || !spec.catalogModels.has(spec.defaultModel)) {
    throw new Error(`Spec provider AI compliance tidak konsisten: ${key}`);
  }
}

/** Himpunan aktivasi B14 — KOSONG di produksi sampai smoke live tercatat PM. */
const COMPLIANCE_LIVE_PROVIDERS: ReadonlySet<ComplianceProviderId> = new Set();

const COMPLIANCE_VERSION = 'v1';
const TIMEOUT_MS = 30_000;
const MAX_BYTES = 262_144;
const MAX_TOKENS = 1024; // SA §4.3
const THROTTLE_LIMIT = 30; // ai-user.controller.ts:787; bucket per-org
const THROTTLE_WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 5_000;
const UNAVAILABLE_MESSAGE = 'Asisten AI sedang tidak tersedia. Coba lagi nanti.';
const THROTTLE_MESSAGE = 'Terlalu banyak pemeriksaan dalam semenit. Coba lagi sebentar lagi.';

/**
 * System persis legacy ai-user.controller.ts:810-812 + appendage JSON
 * ai-model.provider.ts:1289-1292 (digabung dengan '\n\n' seperti :1293).
 */
const SYSTEM_PROMPT =
  'You are a content compliance checker. Analyze social media content for policy violations, brand safety concerns, and regulatory issues.' +
  '\n\n' +
  'Return only valid JSON that matches the requested schema. Do not include markdown, prose, or code fences.';

/** PROMPT_CONSTANTS.checkCompliance(content) tanpa platform (prompt-constants.const.ts:84-99). */
function compliancePrompt(content: string): string {
  return `
    You are a content compliance checker. Review the following social media post content for potential issues:
    - Platform Terms of Service violations
    - Brand safety concerns (hate speech, profanity, sensitive topics)
    - Regulatory compliance (FTC disclosure, copyright, trademark)
    - Community guideline violations
    - Competitor mentions or trademark issues

    Content to review: "${content}"
    ${''}

    Return a JSON object with:
    - "passed": boolean (true if no violations found)
    - "violations": array of objects with "type" (string), "severity" ("high"|"medium"|"low"), "description" (string)
    - "suggestions": array of strings with remediation suggestions
  `;
}

/**
 * Ceiling KHUSUS template (B8/SA §4.5), BUKAN konstanta suggest:
 * system+template ≈ ≤250 token + content 4000 char ≈ ≤1000 token (prompt.length/4)
 * → ≤1250 token input; output ≤ max_tokens 1024. Tarif placeholder legacy yang
 * sama dengan suggest (ai-model.provider.ts:36-50): 0.00015 / 0.0006 per 1K
 * → ceiling ≈ $0.0008/panggilan. Buffer = 30 × ceiling (satu jendela throttle).
 * Tagihan aktual tetap di kredit BYOK org; caps adalah pacing aproksimasi.
 */
const PLACEHOLDER_INPUT_RATE_PER_1K = 0.00015;
const PLACEHOLDER_OUTPUT_RATE_PER_1K = 0.0006;
const MAX_INPUT_TOKENS = 1250;
const PER_CALL_CEILING_USD =
  (MAX_INPUT_TOKENS * PLACEHOLDER_INPUT_RATE_PER_1K + MAX_TOKENS * PLACEHOLDER_OUTPUT_RATE_PER_1K) / 1000;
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
  | 'invalid_output'
  | 'internal'
  | 'spend_record_failed';

/** Satu baris log whitelist; tanpa content/system/apiKey/body/output/err.message (B10). */
function logCompliance(
  provider: ComplianceProviderId | undefined,
  kind: TelemetryKind,
  durationMs: number,
  upstreamStatus?: number,
): void {
  console.warn(JSON.stringify({
    ...(provider ? { provider } : {}),
    kind,
    ...(upstreamStatus !== undefined ? { upstreamStatus } : {}),
    durationMs,
  }));
}

/** Bucket 30/menit per ORG (bukan org+user), sinkron sebelum await/caps/egress (B7). */
class OrgComplianceRateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(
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
      this.buckets.set(orgId, { count: 1, resetAt: t + THROTTLE_WINDOW_MS });
      return true;
    }
    if (current.count >= THROTTLE_LIMIT) return false;
    current.count++;
    return true;
  }
}

function tokenCount(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0) return null;
  return Math.min(raw, MAX_TOKEN_COUNT);
}

/** Trim whitespace ASCII tepi saja — BOM/"" fence tidak di-strip (B6). */
function trimEdges(raw: string): string {
  return raw.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
}

interface ComplianceViolation {
  type: string;
  severity: 'high' | 'medium' | 'low';
  description: string;
}

export interface ComplianceResult {
  passed: boolean;
  violations: ComplianceViolation[];
  suggestions: string[];
}

const SEVERITIES = new Set(['high', 'medium', 'low']);
const RESULT_KEYS = new Set(['passed', 'violations', 'suggestions']);
const VIOLATION_KEYS = new Set(['type', 'severity', 'description']);

/** Validasi strict server (B6); tidak pernah memfabrikasi `passed` (B12). */
function validateOutput(raw: string): ComplianceResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimEdges(raw));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  if (Object.keys(obj).length !== RESULT_KEYS.size || !Object.keys(obj).every((k) => RESULT_KEYS.has(k))) {
    return null;
  }
  if (typeof obj.passed !== 'boolean') return null;
  if (!Array.isArray(obj.violations) || obj.violations.length > 20) return null;
  if (!Array.isArray(obj.suggestions) || obj.suggestions.length > 20) return null;

  const violations: ComplianceViolation[] = [];
  for (const item of obj.violations) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const v = item as Record<string, unknown>;
    if (Object.keys(v).length !== VIOLATION_KEYS.size || !Object.keys(v).every((k) => VIOLATION_KEYS.has(k))) {
      return null;
    }
    if (typeof v.type !== 'string' || v.type.length < 1 || v.type.length > 64) return null;
    if (typeof v.severity !== 'string' || !SEVERITIES.has(v.severity)) return null;
    if (typeof v.description !== 'string' || v.description.length < 1 || v.description.length > 500) return null;
    violations.push({
      type: v.type,
      severity: v.severity as ComplianceViolation['severity'],
      description: v.description,
    });
  }
  for (const item of obj.suggestions) {
    if (typeof item !== 'string' || item.length > 500) return null;
  }
  return {
    passed: obj.passed,
    violations,
    suggestions: obj.suggestions as string[],
  };
}

export interface AiComplianceInput {
  orgId: string;
  userId: string;
  content: string;
}

export interface AiComplianceServiceDeps {
  db: LocalDbClient;
  encryptionKey?: string;
  catalogMap?: ReadonlyMap<string, AiCatalogEntry>;
  /** Test-only transport; produksi selalu memakai default terpin. */
  egress?: SafeFetchDeps;
  /** Test-only clock; produksi memakai Date.now(). */
  clock?: () => number;
  /** TEST-ONLY himpunan aktivasi B14; produksi memakai COMPLIANCE_LIVE_PROVIDERS (kosong). */
  liveProviders?: ReadonlySet<ComplianceProviderId>;
}

export class AiComplianceService {
  private readonly db: LocalDbClient;
  private readonly encryptionKey?: string;
  private readonly catalogMap: ReadonlyMap<string, AiCatalogEntry>;
  private readonly egress: SafeFetchDeps;
  private readonly now: () => number;
  private readonly limiter: OrgComplianceRateLimiter;
  private readonly liveProviders: ReadonlySet<ComplianceProviderId>;

  constructor(deps: AiComplianceServiceDeps) {
    this.db = deps.db;
    this.encryptionKey = deps.encryptionKey;
    this.catalogMap = deps.catalogMap ?? AI_CATALOG_BY_ID;
    this.egress = deps.egress ?? {};
    this.now = deps.clock ?? (() => Date.now());
    this.limiter = new OrgComplianceRateLimiter(this.now);
    this.liveProviders = deps.liveProviders ?? COMPLIANCE_LIVE_PROVIDERS;
  }

  /** Satu-satunya method publik: tanpa parameter provider/model/system/host/tools (B14). */
  async checkCompliance(input: AiComplianceInput): Promise<ComplianceResult> {
    const started = this.now();
    let telemetryProvider: ComplianceProviderId | undefined;
    let emitted = false;
    const emit = (kind: TelemetryKind, upstreamStatus?: number) => {
      if (!emitted) {
        emitted = true;
        logCompliance(telemetryProvider, kind, Math.max(0, Math.round(this.now() - started)), upstreamStatus);
      }
    };
    const fail: (kind: TelemetryKind, status?: 429 | 502, upstreamStatus?: number) => never = (
      kind, status = 502, upstreamStatus,
    ) => {
      emit(kind, upstreamStatus);
      throw status === 429
        ? new AppError(429, 'RATE_LIMITED', THROTTLE_MESSAGE)
        : new AppError(502, 'INTERNAL_ERROR', UNAVAILABLE_MESSAGE);
    };

    try {
      // 1) Throttle per-org sinkron pra-egress (B7).
      if (!this.limiter.allow(input.orgId)) return fail('throttle', 429);

      // 2) Query compliance filter himpunannya SENDIRI: identifier IN {4} +
      //    isActive + enabled + version v1. Apertus aktif (atau dua baris aktif
      //    korup) tidak pernah terlihat query ini (B1/P1-1).
      const active = this.db
        .select()
        .from(aiOrgProviderConfigs)
        .where(
          and(
            eq(aiOrgProviderConfigs.organizationId, input.orgId),
            eq(aiOrgProviderConfigs.isActive, true),
            eq(aiOrgProviderConfigs.enabled, true),
            eq(aiOrgProviderConfigs.version, COMPLIANCE_VERSION),
            inArray(aiOrgProviderConfigs.identifier, COMPLIANCE_IDENTIFIERS),
          ),
        )
        .get();
      const spec = active ? COMPLIANCE_PROVIDER_SPECS.get(active.identifier as ComplianceProviderId) : undefined;
      if (!active || !spec) return fail('ai_off');
      telemetryProvider = spec.identifier;
      const catalogEntry = this.catalogMap.get(spec.identifier);
      if (!catalogEntry || catalogEntry.lifecycle !== 'active') return fail('ai_off');
      // Himpunan aktivasi B14: kosong di produksi sampai smoke live tercatat PM.
      if (!this.liveProviders.has(spec.identifier)) return fail('ai_off');

      let apiKey: string;
      try {
        if (!active.credentials || !isEncrypted(active.credentials)) return fail('ai_off');
        const parsed: unknown = JSON.parse(await decryptSecret(active.credentials, this.encryptionKey));
        if (
          !parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
          typeof (parsed as Record<string, unknown>).apiKey !== 'string'
        ) {
          return fail('ai_off');
        }
        const candidate = ((parsed as Record<string, string>).apiKey ?? '').trim();
        if (!candidate || candidate.length > 4096) return fail('ai_off');
        apiKey = candidate;
      } catch {
        return fail('ai_off');
      }
      // `baseURL`, `extraConfig`, settings blob TIDAK PERNAH dibaca (B3).

      // 3) Caps dua lapis dari ai_spend_logs + organizations.aiBudget* (B8).
      const org = this.db
        .select({ aiBudgetDailyCap: organizations.aiBudgetDailyCap, aiBudgetMonthlyCap: organizations.aiBudgetMonthlyCap })
        .from(organizations)
        .where(eq(organizations.id, input.orgId))
        .get();
      if (!org) return fail('ai_off');
      const caps = [
        org.aiBudgetDailyCap, org.aiBudgetMonthlyCap,
        active.budgetDailyCap, active.budgetMonthlyCap,
      ];
      // Cabang (a) cap-null ganda = AI-off fail-closed; cap tak-valid = AI-off.
      if (caps.every((cap) => cap === null || cap === undefined) || caps.some((cap) => cap != null && (!Number.isFinite(cap) || cap < 0))) {
        return fail('ai_off');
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
      const limits: Array<[number | null | undefined, number]> = [
        [org.aiBudgetDailyCap, sumSince(dayStart)],
        [org.aiBudgetMonthlyCap, sumSince(monthStart)],
        [active.budgetDailyCap, sumSince(dayStart, spec.identifier)],
        [active.budgetMonthlyCap, sumSince(monthStart, spec.identifier)],
      ];
      if (limits.some(([cap, sum]) => cap != null && sum + CAP_BUFFER_USD >= cap)) {
        return fail('caps_exceeded');
      }

      // 4) Resolusi model pola A7 per provider terpilih (B5).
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
        defaults.version === COMPLIANCE_VERSION &&
        typeof defaults.model === 'string' &&
        defaults.model.trim().length > 0 &&
        defaults.model.length <= 255
      ) {
        model = defaults.model.trim();
      } else if (typeof active.defaultModel === 'string' && active.defaultModel.trim().length > 0) {
        model = active.defaultModel.trim();
      }

      // 5) Satu egress literal, whitelist body + response_format, no-follow (B3/B5).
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
                { role: 'user', content: compliancePrompt(input.content) },
              ],
              max_tokens: MAX_TOKENS,
              stream: false,
              response_format: { type: 'json_object' },
            }),
            timeoutMs: TIMEOUT_MS,
            maxBytes: MAX_BYTES,
            followRedirects: false,
          },
          this.egress,
        );
      } catch (err) {
        const code = err instanceof SafeFetchError ? err.code : undefined;
        return fail(
          code === 'BLOCKED_URL' ? 'blocked'
            : code === 'TIMEOUT' ? 'timeout'
              : code === 'RESPONSE_TOO_LARGE' ? 'too_large'
                : 'upstream_error',
        );
      }
      if (response.status < 200 || response.status >= 300) {
        // Body non-2xx dibuang tanpa dibaca; tidak ada retry/fallback (B9/P1-5).
        return fail('upstream_error', 502, response.status);
      }

      // 6) Ekstrak content/usage → SATU insert spend untuk SETIAP 2xx (termasuk
      //    invalid JSON/skema) → baru putuskan sukses/502 (B9).
      let outputContent: string | undefined;
      let usage: { prompt_tokens?: unknown; completion_tokens?: unknown } | undefined;
      try {
        const json: unknown = await response.json();
        if (json && typeof json === 'object' && !Array.isArray(json)) {
          const body = json as Record<string, unknown>;
          const first = Array.isArray(body.choices) ? body.choices[0] : undefined;
          const message = first && typeof first === 'object' ? (first as Record<string, unknown>).message : undefined;
          const content = message && typeof message === 'object' ? (message as Record<string, unknown>).content : undefined;
          if (typeof content === 'string') outputContent = content;
          const rawUsage = body.usage;
          if (rawUsage && typeof rawUsage === 'object' && !Array.isArray(rawUsage)) {
            usage = rawUsage as { prompt_tokens?: unknown; completion_tokens?: unknown };
          }
        }
      } catch {
        // 2xx tak ber-JSON: spend tetap tercatat dengan fallback ceiling.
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
        return fail('spend_record_failed');
      }

      if (outputContent === undefined) return fail('invalid_output');
      const result = validateOutput(outputContent);
      if (!result) return fail('invalid_output');
      return result;
    } catch (err) {
      if (err instanceof AppError) throw err;
      // Satu catch-all pasca-DTO: kegagalan infra/DB fail-closed → 502 generik (B6).
      return fail('internal');
    }
  }
}
