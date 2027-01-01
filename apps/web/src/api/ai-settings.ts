import { apiRequest, ApiError } from './client';

/**
 * Kontrak aktual BE 4k (apps/api/src/routes/ai-settings.ts + services/ai-settings-service.ts):
 * - GET /settings/ai/providers → { providers: [{providerId,name,kind,version,lifecycle,featured,sortOrder}] }
 * - GET /settings/ai/config → { active, providers: [metadata tanpa credentials/extraConfig], aiReady }
 * - PUT /settings/ai/config/:identifier strict {
 *     credentials?: Record<string,string>, extraConfig?: Record<string,string>,
 *     defaultModel?, reasoningModel?, budgetMonthlyCap?, budgetDailyCap?,
 *     budgetAlertThresholdPct?, enabled?, isActive?, version?
 *   }
 * - POST /settings/ai/config/:identifier/set-active strict { version? }
 * - DELETE /settings/ai/config/:identifier
 * - GET /settings/ai/spend?limit → { spendLogs: [{id,provider,model,scope,inputTokens,outputTokens,costUsd,createdAt}] }
 * - GET /ai/status → { enabled, hasActiveProvider, activeProvider, providers:{catalog,direct,hub,action,configured,activeLifecycleConfigured} }
 *
 * Invariant: tidak ada env AI-key fallback. AI aktif hanya bila org mengonfigurasi
 * kredensial provider sendiri. Secret tidak pernah dikirim kembali oleh BE.
 */

export type AiKind = 'direct' | 'hub' | 'action';
export type AiLifecycle = 'active' | 'deprecated' | 'retired';

export const AI_CREDENTIAL_MAX = 2048;
export const AI_MODEL_MAX = 255;

const KIND_LABELS: Record<AiKind, string> = {
  direct: 'Langsung',
  hub: 'Pusat layanan',
  action: 'Aksi otomatis',
};

const LIFECYCLE_LABELS: Record<AiLifecycle, string> = {
  active: 'Aktif',
  deprecated: 'Akan dihentikan',
  retired: 'Dihentikan',
};

const SCOPE_LABELS: Record<string, string> = {
  utility: 'Alat bantu teks',
  generator: 'Pembuat konten',
  agent: 'Agen otomatis',
  mcp: 'Koneksi alat',
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function humanizeProviderName(identifier: string, backendName?: unknown): string {
  if (typeof backendName === 'string' && backendName.trim()) return backendName.trim();
  return identifier
    .split(/[-_]/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function kindLabel(kind: unknown): string {
  return typeof kind === 'string' && kind in KIND_LABELS
    ? KIND_LABELS[kind as AiKind]
    : 'Lainnya';
}

export function lifecycleLabel(lifecycle: unknown): string {
  return typeof lifecycle === 'string' && lifecycle in LIFECYCLE_LABELS
    ? LIFECYCLE_LABELS[lifecycle as AiLifecycle]
    : 'Tidak diketahui';
}

export function scopeLabel(scope: unknown): string {
  return typeof scope === 'string' && scope in SCOPE_LABELS
    ? SCOPE_LABELS[scope]
    : 'Penggunaan AI';
}

export interface AiProviderCatalogItem {
  identifier: string;
  name: string;
  kindLabel: string;
  version: string;
  lifecycle: AiLifecycle;
  lifecycleLabel: string;
  featured: boolean;
}

export function normalizeAiCatalog(payload: unknown): AiProviderCatalogItem[] {
  const obj = record(payload) || {};
  const raw = Array.isArray(obj.providers) ? obj.providers : [];
  return raw
    .map((entry): AiProviderCatalogItem | null => {
      const r = record(entry);
      if (!r || typeof r.providerId !== 'string') return null;
      const kind: AiKind = r.kind === 'direct' || r.kind === 'hub' || r.kind === 'action' ? r.kind : 'hub';
      const lifecycle: AiLifecycle =
        r.lifecycle === 'deprecated' || r.lifecycle === 'retired' ? r.lifecycle : 'active';
      return {
        identifier: r.providerId,
        name: humanizeProviderName(r.providerId, r.name),
        kindLabel: kindLabel(kind),
        version: typeof r.version === 'string' ? r.version : 'v1',
        lifecycle,
        lifecycleLabel: lifecycleLabel(lifecycle),
        featured: r.featured === true,
      };
    })
    .filter((p): p is AiProviderCatalogItem => p !== null);
}

export interface AiConfigDisplay {
  identifier: string;
  name: string;
  enabled: boolean;
  isActive: boolean;
  defaultModel: string | null;
  reasoningModel: string | null;
  hasCredentials: boolean;
  lifecycle: AiLifecycle;
}

/** Metadata saja: mengbuang id, createdAt, updatedAt, budget, dan segala bentuk secret. */
export function toAiConfigDisplay(
  row: unknown,
  catalog: ReadonlyMap<string, AiProviderCatalogItem> = new Map(),
): AiConfigDisplay | null {
  const r = record(row);
  if (!r || typeof r.identifier !== 'string') return null;
  const lifecycle =
    r.lifecycle === 'deprecated' || r.lifecycle === 'retired' ? r.lifecycle : 'active';
  return {
    identifier: r.identifier,
    name: catalog.get(r.identifier)?.name || humanizeProviderName(r.identifier, r.name),
    enabled: r.enabled === true,
    isActive: r.isActive === true,
    defaultModel: typeof r.defaultModel === 'string' && r.defaultModel ? r.defaultModel : null,
    reasoningModel:
      typeof r.reasoningModel === 'string' && r.reasoningModel ? r.reasoningModel : null,
    hasCredentials: r.hasCredentials === true,
    lifecycle,
  };
}

export interface AiConfigSummary {
  aiReady: boolean;
  active: AiConfigDisplay | null;
  configs: AiConfigDisplay[];
}

export function normalizeAiConfigSummary(
  payload: unknown,
  catalog: ReadonlyMap<string, AiProviderCatalogItem> = new Map(),
): AiConfigSummary {
  const obj = record(payload) || {};
  const raw = Array.isArray(obj.providers) ? obj.providers : [];
  const configs = raw
    .map((entry) => toAiConfigDisplay(entry, catalog))
    .filter((c): c is AiConfigDisplay => c !== null);
  const active = obj.active ? toAiConfigDisplay(obj.active, catalog) : null;
  return { aiReady: obj.aiReady === true, active, configs };
}

export interface AiStatusDisplay {
  enabled: boolean;
  hasActiveProvider: boolean;
  activeProviderName: string | null;
  configuredCount: number;
  catalogCount: number;
}

export function normalizeAiStatus(
  payload: unknown,
  catalog: ReadonlyMap<string, AiProviderCatalogItem> = new Map(),
): AiStatusDisplay {
  const obj = record(payload) || {};
  const providers = record(obj.providers) || {};
  const activeIdentifier = typeof obj.activeProvider === 'string' ? obj.activeProvider : null;
  return {
    enabled: obj.enabled === true,
    hasActiveProvider: obj.hasActiveProvider === true,
    activeProviderName: activeIdentifier
      ? catalog.get(activeIdentifier)?.name || humanizeProviderName(activeIdentifier)
      : null,
    configuredCount: finiteNumber(providers.configured) ?? 0,
    catalogCount: finiteNumber(providers.catalog) ?? 0,
  };
}

export function humanDate(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export interface AiSpendDisplay {
  dateLabel: string;
  providerName: string;
  model: string;
  scopeLabel: string;
  inputTokens: number;
  outputTokens: number;
  costLabel: string;
}

/** Whitelist log penggunaan: membuang id, organizationId, userId. */
export function normalizeAiSpendLogs(
  payload: unknown,
  catalog: ReadonlyMap<string, AiProviderCatalogItem> = new Map(),
): AiSpendDisplay[] {
  const obj = record(payload) || {};
  const raw = Array.isArray(obj.spendLogs) ? obj.spendLogs : [];
  return raw
    .map((entry): AiSpendDisplay | null => {
      const r = record(entry);
      if (!r || typeof r.provider !== 'string' || typeof r.model !== 'string') return null;
      const cost = finiteNumber(r.costUsd) ?? 0;
      return {
        dateLabel: humanDate(r.createdAt),
        providerName: catalog.get(r.provider)?.name || humanizeProviderName(r.provider),
        model: r.model,
        scopeLabel: scopeLabel(r.scope),
        inputTokens: finiteNumber(r.inputTokens) ?? 0,
        outputTokens: finiteNumber(r.outputTokens) ?? 0,
        costLabel: `$${new Intl.NumberFormat('id-ID', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 4,
        }).format(cost)}`,
      };
    })
    .filter((s): s is AiSpendDisplay => s !== null);
}

export interface AiConfigFormValues {
  apiKey: string;
  defaultModel: string;
  reasoningModel: string;
}

export interface AiConfigFieldErrors {
  apiKey?: string;
  defaultModel?: string;
  reasoningModel?: string;
}

/** Body strict sesuai configSchema BE; hanya field yang diisi yang dikirim. */
export function buildAiConfigPayload(values: AiConfigFormValues): {
  body: Record<string, unknown>;
  errors: AiConfigFieldErrors;
} {
  const errors: AiConfigFieldErrors = {};
  const apiKey = values.apiKey.trim();
  const defaultModel = values.defaultModel.trim();
  const reasoningModel = values.reasoningModel.trim();
  if (apiKey.length > AI_CREDENTIAL_MAX)
    errors.apiKey = `Kunci API maksimal ${AI_CREDENTIAL_MAX} karakter.`;
  if (defaultModel.length > AI_MODEL_MAX)
    errors.defaultModel = `Model bawaan maksimal ${AI_MODEL_MAX} karakter.`;
  if (reasoningModel.length > AI_MODEL_MAX)
    errors.reasoningModel = `Model penalaran maksimal ${AI_MODEL_MAX} karakter.`;
  if (Object.keys(errors).length) return { body: {}, errors };

  const body: Record<string, unknown> = {};
  if (apiKey) body.credentials = { apiKey };
  if (defaultModel) body.defaultModel = defaultModel;
  if (reasoningModel) body.reasoningModel = reasoningModel;
  if (!Object.keys(body).length) {
    errors.apiKey = 'Isi kunci API atau model bawaan terlebih dahulu.';
  }
  return { body, errors };
}

/** 403 RBAC settings dipetakan ke pesan izin; kode lain mengikuti mapApiError. */
export function mapAiSettingsError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 403) {
    return 'Anda tidak memiliki izin untuk mengelola pengaturan AI organisasi ini.';
  }
  return err instanceof ApiError ? err.message : fallback;
}

export const aiSettingsApi = {
  catalog: () => apiRequest<unknown>('/settings/ai/providers').then(normalizeAiCatalog),
  config: (catalog: ReadonlyMap<string, AiProviderCatalogItem>) =>
    apiRequest<unknown>('/settings/ai/config').then((p) => normalizeAiConfigSummary(p, catalog)),
  status: (catalog: ReadonlyMap<string, AiProviderCatalogItem>) =>
    apiRequest<unknown>('/ai/status').then((p) => normalizeAiStatus(p, catalog)),
  spend: (catalog: ReadonlyMap<string, AiProviderCatalogItem>, limit = 25) =>
    apiRequest<unknown>(`/settings/ai/spend?limit=${limit}`).then((p) =>
      normalizeAiSpendLogs(p, catalog),
    ),
  saveConfig: (identifier: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/settings/ai/config/${encodeURIComponent(identifier)}`, {
      method: 'PUT',
      body,
    }),
  setActive: (identifier: string) =>
    apiRequest<unknown>(`/settings/ai/config/${encodeURIComponent(identifier)}/set-active`, {
      method: 'POST',
      body: {},
    }),
  removeConfig: (identifier: string) =>
    apiRequest<unknown>(`/settings/ai/config/${encodeURIComponent(identifier)}`, {
      method: 'DELETE',
    }),
};
