import { afterEach, describe, expect, test } from 'bun:test';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';
import {
  aiSettingsApi,
  buildAiConfigPayload,
  lifecycleLabel,
  mapAiSettingsError,
  normalizeAiCatalog,
  normalizeAiConfigSummary,
  normalizeAiSpendLogs,
  normalizeAiStatus,
  type AiProviderCatalogItem,
} from './ai-settings';

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  setActiveOrgHeader(null);
});

function stubFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  globalThis.document = { cookie: 'csrf_token=token-dummy' } as Document;
  setActiveOrgHeader('org_internal');
  return calls;
}

const catalog = normalizeAiCatalog({
  providers: [
    {
      providerId: 'openai',
      name: 'OpenAI',
      kind: 'hub',
      version: 'v1',
      lifecycle: 'active',
      featured: true,
      sortOrder: 1,
    },
    {
      providerId: 'demonroute',
      name: 'Demon Route',
      kind: 'hub',
      version: 'v1',
      lifecycle: 'active',
      featured: false,
      sortOrder: null,
    },
    {
      providerId: 'old-model',
      name: 'old-model',
      kind: 'action',
      version: 'v1',
      lifecycle: 'deprecated',
      featured: false,
      sortOrder: null,
    },
  ],
});
const catalogMap = new Map<string, AiProviderCatalogItem>(catalog.map((c) => [c.identifier, c]));

describe('mapping katalog/config/status/spend tanpa secret atau id tampil', () => {
  test('katalog memakai nama manusiawi, label kerja, lifecycle jujur', () => {
    expect(catalog).toHaveLength(3);
    expect(catalog[0]?.name).toBe('OpenAI');
    expect(catalog[0]?.kindLabel).toBe('Pusat layanan');
    expect(catalog[0]?.featured).toBe(true);
    expect(catalog[1]?.name).toBe('Demon Route');
    expect(catalog[2]?.lifecycleLabel).toBe('Akan dihentikan');
    expect(lifecycleLabel('retired')).toBe('Dihentikan');
    expect(JSON.stringify(catalog)).not.toContain('sortOrder');
    expect(JSON.stringify(catalog)).not.toContain('organizationId');
    expect(JSON.stringify(catalog)).not.toContain('apiKey');
  });

  test('config metadata-only membuang id, createdAt, budget, dan secret', () => {
    const summary = normalizeAiConfigSummary(
      {
        aiReady: false,
        active: null,
        providers: [
          {
            id: 'config_secret',
            identifier: 'openai',
            version: 'v1',
            enabled: true,
            isActive: false,
            defaultModel: 'gpt-4o',
            reasoningModel: null,
            budgetMonthlyCap: 50,
            budgetDailyCap: 5,
            budgetAlertThresholdPct: 80,
            hasCredentials: true,
            hasExtraConfig: true,
            credentials: 'v2:rahasia',
            extraConfig: 'v2:rahasia',
            kind: 'hub',
            lifecycle: 'active',
            createdAt: '2027-05-01T00:00:00.000Z',
            updatedAt: '2027-05-01T00:00:00.000Z',
            organizationId: 'org_secret',
          },
        ],
      },
      catalogMap,
    );
    expect(summary.configs[0]).toEqual({
      identifier: 'openai',
      name: 'OpenAI',
      enabled: true,
      isActive: false,
      defaultModel: 'gpt-4o',
      reasoningModel: null,
      hasCredentials: true,
      lifecycle: 'active',
    });
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain('config_secret');
    expect(serialized).not.toContain('org_secret');
    expect(serialized).not.toContain('v2:rahasia');
    expect(serialized).not.toContain('createdAt');
    expect(serialized).not.toContain('budgetMonthlyCap');
    expect(serialized).not.toContain('hasExtraConfig');
  });

  test('status enabled:false dari BE tampil jujur, activeProvider dipetakan ke nama', () => {
    const disabled = normalizeAiStatus(
      {
        enabled: false,
        hasActiveProvider: true,
        activeProvider: 'demonroute',
        providers: { catalog: 31, direct: 7, hub: 19, action: 5, configured: 2, activeLifecycleConfigured: 2 },
      },
      catalogMap,
    );
    expect(disabled.enabled).toBe(false);
    expect(disabled.hasActiveProvider).toBe(true);
    expect(disabled.activeProviderName).toBe('Demon Route');
    expect(disabled.configuredCount).toBe(2);
    expect(JSON.stringify(disabled)).not.toContain('demonroute');

    const active = normalizeAiStatus({ enabled: true, hasActiveProvider: true, activeProvider: 'openai', providers: { catalog: 31, configured: 1 } }, catalogMap);
    expect(active.enabled).toBe(true);
    expect(active.activeProviderName).toBe('OpenAI');
  });

  test('spend whitelist tanpa id/organizationId/userId', () => {
    const logs = normalizeAiSpendLogs(
      {
        spendLogs: [
          {
            id: 'log_secret',
            organizationId: 'org_secret',
            userId: 'user_secret',
            provider: 'openai',
            model: 'gpt-4o',
            scope: 'utility',
            inputTokens: 1200,
            outputTokens: 340,
            costUsd: 0.0123,
            createdAt: '2027-05-01T09:00:00.000Z',
          },
        ],
      },
      catalogMap,
    );
    expect(logs[0]?.providerName).toBe('OpenAI');
    expect(logs[0]?.scopeLabel).toBe('Alat bantu teks');
    expect(logs[0]?.costLabel).toContain('0,0123');
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toContain('log_secret');
    expect(serialized).not.toContain('org_secret');
    expect(serialized).not.toContain('user_secret');
  });
});

describe('body PUT persis BE & error 403 manusiawi', () => {
  test('buildAiConfigPayload hanya mengirim field yang diterima configSchema', () => {
    const result = buildAiConfigPayload({
      apiKey: 'dummy-key',
      defaultModel: 'gpt-4o',
      reasoningModel: 'o3',
    });
    expect(result.errors).toEqual({});
    expect(result.body).toEqual({
      credentials: { apiKey: 'dummy-key' },
      defaultModel: 'gpt-4o',
      reasoningModel: 'o3',
    });
    expect(Object.keys(result.body)).not.toContain('enabled');
    expect(Object.keys(result.body)).not.toContain('isActive');
    expect(Object.keys(result.body)).not.toContain('version');

    expect(
      buildAiConfigPayload({ apiKey: '', defaultModel: 'gpt-4o', reasoningModel: '' }).body,
    ).toEqual({ defaultModel: 'gpt-4o' });
    expect(
      buildAiConfigPayload({ apiKey: '', defaultModel: '', reasoningModel: '' }).errors.apiKey,
    ).toContain('Isi');
    expect(
      buildAiConfigPayload({ apiKey: 'x'.repeat(2049), defaultModel: '', reasoningModel: '' })
        .errors.apiKey,
    ).toContain('2048');
    expect(
      buildAiConfigPayload({ apiKey: '', defaultModel: 'm'.repeat(256), reasoningModel: '' })
        .errors.defaultModel,
    ).toContain('255');
  });

  test('PUT /settings/ai/config/:identifier, set-active, DELETE memakai CSRF & X-Org-Id', async () => {
    const calls = stubFetch({ success: true, data: {} });
    await aiSettingsApi.saveConfig('openai', { credentials: { apiKey: 'dummy' } });
    await aiSettingsApi.setActive('openai');
    await aiSettingsApi.removeConfig('openai');

    expect(calls.map((c) => c.url)).toEqual([
      '/api/settings/ai/config/openai',
      '/api/settings/ai/config/openai/set-active',
      '/api/settings/ai/config/openai',
    ]);
    expect(calls.map((c) => c.init?.method)).toEqual(['PUT', 'POST', 'DELETE']);
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ credentials: { apiKey: 'dummy' } }));
    expect(calls[1]?.init?.body).toBe('{}');
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers[ORG_HEADER_NAME]).toBe('org_internal');
      expect(headers[CSRF_HEADER_NAME]).toBe('token-dummy');
    }
  });

  test('403 RBAC dipetakan ke pesan izin, bukan kode mentah', () => {
    const message = mapAiSettingsError(new ApiError('FORBIDDEN', 403), 'fallback');
    expect(message).toContain('izin');
    expect(message).not.toContain('FORBIDDEN');
    expect(message).not.toContain('Sesi keamanan berakhir');
  });
});
