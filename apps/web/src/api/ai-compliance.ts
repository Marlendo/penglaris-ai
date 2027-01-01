import { ApiError, apiFetchEnvelope } from './client';
import { SOCIAL_PRIORITY_LABELS } from './social-comments';

/** Batas DTO `complianceSchema`: trim server, panjang pasca-trim 1..4000. */
export const AI_COMPLIANCE_MIN_CONTENT_CHARS = 1;
export const AI_COMPLIANCE_MAX_CONTENT_CHARS = 4000;
export const AI_COMPLIANCE_MAX_VIOLATIONS = 20;
export const AI_COMPLIANCE_MAX_SUGGESTIONS = 20;

/** Copy final terkunci PM; netral, bukan jaminan mutlak, tanpa gerbang publikasi. */
export const COMPLIANCE_BUTTON_COPY = 'Periksa kepatuhan';
export const COMPLIANCE_CHECKING_COPY = 'Memeriksa…';
export const COMPLIANCE_DISABLED_REASON_EMPTY = 'Tulis konten terlebih dahulu untuk memeriksa kepatuhan.';
export const COMPLIANCE_DISABLED_REASON_TOO_LONG = 'Konten maksimal 4000 karakter untuk diperiksa.';
export const COMPLIANCE_UNAVAILABLE_COPY = 'Pemeriksaan AI tidak tersedia saat ini. Coba lagi nanti.';
export const COMPLIANCE_THROTTLE_COPY = 'Terlalu banyak pemeriksaan. Coba lagi sebentar lagi.';
export const COMPLIANCE_CONTENT_CHANGED_COPY = 'Isi postingan perlu diubah sebelum diperiksa.';
export const COMPLIANCE_HEADING_CLEAR = 'Tidak ditemukan pelanggaran';
/** B-13: passed:true + violations terisi = perlu ditinjau, bukan lolos. */
export const COMPLIANCE_HEADING_REVIEW = 'Perlu ditinjau';
export const COMPLIANCE_HEADING_ISSUES = 'Ada hal yang perlu diperiksa';
export const COMPLIANCE_SUGGESTIONS_HEADING = 'Saran';
export const COMPLIANCE_CLOSE_COPY = 'Tutup';

/** Label manusiawi dari enum severity kontrak, memakai peta existing yang terbukti. */
export const COMPLIANCE_SEVERITY_LABELS: Readonly<Record<string, string>> = {
  high: SOCIAL_PRIORITY_LABELS.high,
  medium: SOCIAL_PRIORITY_LABELS.medium,
  low: SOCIAL_PRIORITY_LABELS.low,
};

export type ComplianceSeverity = 'high' | 'medium' | 'low';

export interface ComplianceViolation {
  readonly type: string;
  readonly severity: ComplianceSeverity;
  readonly description: string;
}

export interface ComplianceResult {
  readonly passed: boolean;
  readonly violations: readonly ComplianceViolation[];
  readonly suggestions: readonly string[];
}

export type ComplianceOutcome =
  | { readonly kind: 'result'; readonly result: ComplianceResult }
  | { readonly kind: 'unavailable' | 'throttle' | 'content-changed' };

const RESULT_KEYS = new Set(['passed', 'violations', 'suggestions']);
const VIOLATION_KEYS = new Set(['type', 'severity', 'description']);
const SEVERITIES = new Set<string>(['high', 'medium', 'low']);

/** Buka `{success, data}` envelope sebelum menyentuh field hasil. */
export function openComplianceData(envelope: unknown): unknown {
  const obj = envelope && typeof envelope === 'object'
    ? (envelope as Record<string, unknown>)
    : null;
  return obj?.success === true ? obj.data : null;
}

/** Validasi bentuk ketat P2-1; null = tidak tersedia, jangan pernah cast buta. */
export function normalizeComplianceResult(data: unknown): ComplianceResult | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const obj = data as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length !== RESULT_KEYS.size || !keys.every((key) => RESULT_KEYS.has(key))) return null;
  if (typeof obj.passed !== 'boolean') return null;
  if (!Array.isArray(obj.violations) || obj.violations.length > AI_COMPLIANCE_MAX_VIOLATIONS) return null;
  if (!Array.isArray(obj.suggestions) || obj.suggestions.length > AI_COMPLIANCE_MAX_SUGGESTIONS) return null;

  const violations: ComplianceViolation[] = [];
  for (const item of obj.violations) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const v = item as Record<string, unknown>;
    const vKeys = Object.keys(v);
    if (vKeys.length !== VIOLATION_KEYS.size || !vKeys.every((key) => VIOLATION_KEYS.has(key))) {
      return null;
    }
    if (typeof v.type !== 'string' || v.type.length < 1 || v.type.length > 64) return null;
    if (typeof v.severity !== 'string' || !SEVERITIES.has(v.severity)) return null;
    if (typeof v.description !== 'string' || v.description.length < 1 || v.description.length > 500) {
      return null;
    }
    violations.push({
      type: v.type,
      severity: v.severity as ComplianceSeverity,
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

/** Satu sumber keputusan tombol: aktif hanya pada konten ter-trim 1..4000. */
export function complianceButtonState(content: string, checking: boolean): {
  readonly disabled: boolean;
  readonly reason: string | undefined;
} {
  if (checking) return { disabled: true, reason: undefined };
  const length = content.trim().length;
  if (length < AI_COMPLIANCE_MIN_CONTENT_CHARS) {
    return { disabled: true, reason: COMPLIANCE_DISABLED_REASON_EMPTY };
  }
  if (length > AI_COMPLIANCE_MAX_CONTENT_CHARS) {
    return { disabled: true, reason: COMPLIANCE_DISABLED_REASON_TOO_LONG };
  }
  return { disabled: false, reason: undefined };
}

export function mapComplianceError(err: unknown): ComplianceOutcome {
  if (err instanceof ApiError && err.status === 429) return { kind: 'throttle' };
  if (err instanceof ApiError && err.status === 400) return { kind: 'content-changed' };
  return { kind: 'unavailable' };
}

/** Satu klik = satu POST strict {content}; konten dikirim apa adanya (server yang trim). */
export const aiComplianceApi = {
  check: async (content: string): Promise<ComplianceOutcome> => {
    try {
      const { status, payload } = await apiFetchEnvelope<unknown>('/ai/compliance', {
        method: 'POST',
        body: { content },
      });
      if (payload?.success !== true) {
        throw new ApiError(payload?.code, status, payload?.message);
      }
      // P2-1: buka envelope.data lalu validasi bentuk sebelum render apa pun.
      const result = normalizeComplianceResult(openComplianceData(payload));
      return result ? { kind: 'result', result } : { kind: 'unavailable' };
    } catch (err) {
      return mapComplianceError(err);
    }
  },
};
