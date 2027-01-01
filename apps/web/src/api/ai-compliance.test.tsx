import { afterEach, describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormProvider, useForm } from 'react-hook-form';
import { CompliancePanel } from '../components/posts/CompliancePanel';
import { PostForm } from '../components/posts/PostForm';
import {
  AI_COMPLIANCE_MAX_CONTENT_CHARS,
  COMPLIANCE_BUTTON_COPY,
  COMPLIANCE_CHECKING_COPY,
  COMPLIANCE_CLOSE_COPY,
  COMPLIANCE_CONTENT_CHANGED_COPY,
  COMPLIANCE_DISABLED_REASON_EMPTY,
  COMPLIANCE_DISABLED_REASON_TOO_LONG,
  COMPLIANCE_HEADING_CLEAR,
  COMPLIANCE_HEADING_ISSUES,
  COMPLIANCE_HEADING_REVIEW,
  COMPLIANCE_SEVERITY_LABELS,
  COMPLIANCE_SUGGESTIONS_HEADING,
  COMPLIANCE_THROTTLE_COPY,
  COMPLIANCE_UNAVAILABLE_COPY,
  aiComplianceApi,
  complianceButtonState,
  mapComplianceError,
  normalizeComplianceResult,
  openComplianceData,
  type ComplianceOutcome,
  type ComplianceResult,
} from './ai-compliance';
import { ApiError, CSRF_HEADER_NAME, ORG_HEADER_NAME, setActiveOrgHeader } from './client';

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

const CONTENT = '  Konten promosi yang ingin saya periksa sebelum dijadwalkan.  ';
const VIOLATION = {
  type: 'brand_safety_internal_code',
  severity: 'medium',
  description: 'Klaim yang perlu diverifikasi sebelum diterbitkan.',
} as const;
const SUGGESTION = 'Tambahkan sumber atau kata "promosi" agar lebih jelas.';
const RESULT: ComplianceResult = {
  passed: false,
  violations: [VIOLATION],
  suggestions: [SUGGESTION],
};

const renderPanel = (state: ComplianceOutcome | null) =>
  renderToStaticMarkup(<CompliancePanel state={state} onClose={() => {}} />);
const renderForm = (content: string) => {
  const Harness = () => {
    const form = useForm<{ content: string }>({ defaultValues: { content } });
    return (
      <FormProvider {...form}>
        <PostForm mode="create" submitLabel="Simpan postingan" onSubmit={async () => {}} />
      </FormProvider>
    );
  };
  return renderToStaticMarkup(<Harness />);
};

describe('kontrak BE 4bc POST /ai/compliance', () => {
  test('DTO strict {content} trim 1..4000; gate auth+org+CSRF tanpa RBAC/billing', async () => {
    const route = await Bun.file(new URL('../../../../apps/api/src/routes/ai-compliance.ts', import.meta.url)).text();
    expect(route).toContain('z.object({\n  content: z.string().transform((value) => value.trim()).pipe(z.string().min(1).max(4000)),\n}).strict()');
    expect(route).toContain("route.post('/ai/compliance'");
    expect(route).not.toContain('billingGuard(');
    expect(route).not.toContain('requirePermission(');
    const service = await Bun.file(new URL('../../../../apps/api/src/services/ai-compliance-service.ts', import.meta.url)).text();
    expect(service).toContain('const COMPLIANCE_LIVE_PROVIDERS: ReadonlySet<ComplianceProviderId> = new Set()');
    expect(service).toContain('new AppError(429, \'RATE_LIMITED\'');
    expect(service).toContain('new AppError(502, \'INTERNAL_ERROR\'');
    expect(AI_COMPLIANCE_MAX_CONTENT_CHARS).toBe(4000);
    expect(COMPLIANCE_SEVERITY_LABELS).toEqual({ high: 'Tinggi', medium: 'Sedang', low: 'Rendah' });
  });

  test('klik mengirim tepat satu POST {content} persis (server yang trim)', async () => {
    const c = stubFetch({ success: true, data: RESULT, requestId: 'req_1' });
    const outcome = await aiComplianceApi.check(CONTENT);
    expect(outcome).toEqual({ kind: 'result', result: RESULT });
    expect(c).toHaveLength(1);
    expect(c[0]?.url).toBe('/api/ai/compliance');
    expect(c[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(c[0]?.init?.body))).toEqual({ content: CONTENT });
    expect((c[0]?.init?.headers as Record<string, string>)[CSRF_HEADER_NAME]).toBe('token-dummy');
    expect((c[0]?.init?.headers as Record<string, string>)[ORG_HEADER_NAME]).toBe('org_internal');
  });
});

describe('P2-1: buka envelope.data & validasi bentuk sebelum render', () => {
  test('envelope sukses dibuka; bentuk cacat ditolak menjadi tidak tersedia', () => {
    expect(openComplianceData({ success: true, data: RESULT })).toEqual(RESULT);
    expect(openComplianceData({ success: false, code: 'INTERNAL_ERROR', data: RESULT })).toBeNull();
    expect(openComplianceData({ data: RESULT })).toBeNull();
    expect(normalizeComplianceResult(RESULT)).toEqual(RESULT);

    const bad: unknown[] = [
      null,
      'teks',
      { passed: true, violations: [], suggestions: [], extra: 1 },
      { passed: 'true', violations: [], suggestions: [] },
      { passed: true, violations: null, suggestions: [] },
      { passed: true, violations: [], suggestions: {} },
      { passed: true, violations: [{ ...VIOLATION, severity: 'critical' }], suggestions: [] },
      { passed: true, violations: [{ ...VIOLATION, type: '' }], suggestions: [] },
      { passed: true, violations: [{ ...VIOLATION, description: '' }], suggestions: [] },
      { passed: true, violations: [{ ...VIOLATION, extra: 'x' }], suggestions: [] },
      { passed: true, violations: [], suggestions: [123] },
      { passed: true, violations: Array.from({ length: 21 }, () => VIOLATION), suggestions: [] },
      { passed: true, violations: [], suggestions: Array.from({ length: 21 }, () => SUGGESTION) },
    ];
    for (const item of bad) expect(normalizeComplianceResult(item)).toBeNull();
  });

  test('200 dengan data cacat → panel tidak tersedia generik, bukan hasil palsu', async () => {
    stubFetch({ success: true, data: { passed: true, violations: [], suggestions: [], injected: 1 } });
    expect(await aiComplianceApi.check(CONTENT)).toEqual({ kind: 'unavailable' });
  });
});

describe('tiga cabang hasil, B-13, dan copy final terkunci', () => {
  test('passed:true + violations kosong → judul netral "Tidak ditemukan pelanggaran"', () => {
    const markup = renderPanel({ kind: 'result', result: { passed: true, violations: [], suggestions: [] } });
    expect(markup).toContain(COMPLIANCE_HEADING_CLEAR);
    expect(markup).not.toContain(COMPLIANCE_HEADING_REVIEW);
    expect(markup).not.toContain('Lolos');
    expect(markup).toContain(COMPLIANCE_CLOSE_COPY);
  });

  test('B-13 passed:true + violations terisi → "Perlu ditinjau", daftar tetap tampil', () => {
    const markup = renderPanel({
      kind: 'result',
      result: { passed: true, violations: [VIOLATION], suggestions: [SUGGESTION] },
    });
    expect(markup).toContain(COMPLIANCE_HEADING_REVIEW);
    expect(markup).not.toContain(COMPLIANCE_HEADING_CLEAR);
    expect(markup).toContain(VIOLATION.description);
    expect(markup).toContain('Sedang');
    expect(markup).not.toContain(VIOLATION.type);
    expect(markup).toContain(COMPLIANCE_SUGGESTIONS_HEADING);
    expect(markup).toContain('Tambahkan sumber atau kata &quot;promosi&quot; agar lebih jelas.');
  });

  test('passed:false → "Ada hal yang perlu diperiksa" + severity manusiawi', () => {
    const markup = renderPanel({ kind: 'result', result: RESULT });
    expect(markup).toContain(COMPLIANCE_HEADING_ISSUES);
    expect(markup).toContain(VIOLATION.description);
    expect(markup).toContain('Sedang');
    expect(markup).not.toContain(VIOLATION.type);
    expect(markup).toContain('Tambahkan sumber atau kata &quot;promosi&quot; agar lebih jelas.');
    expect(markup).not.toContain('<script');
    expect(markup).not.toContain('dangerously' + 'SetInnerHTML');
  });

  test('502/429/400 → pesan generik PM-locked tanpa body/status/HTML mentah', async () => {
    stubFetch({ success: false, code: 'INTERNAL_ERROR', message: 'upstream kimi 401 secret' }, 502);
    expect(await aiComplianceApi.check(CONTENT)).toEqual({ kind: 'unavailable' });
    expect(renderPanel({ kind: 'unavailable' })).toContain(COMPLIANCE_UNAVAILABLE_COPY);
    expect(renderPanel({ kind: 'unavailable' })).not.toContain('upstream kimi 401 secret');
    expect(renderPanel({ kind: 'unavailable' })).not.toContain('502');

    stubFetch({ success: false, code: 'RATE_LIMITED', message: 'throttle internal' }, 429);
    expect(await aiComplianceApi.check(CONTENT)).toEqual({ kind: 'throttle' });
    expect(renderPanel({ kind: 'throttle' })).toContain(COMPLIANCE_THROTTLE_COPY);
    expect(renderPanel({ kind: 'throttle' })).not.toContain('throttle internal');

    stubFetch({ success: false, code: 'VALIDATION_ERROR', message: 'content too long' }, 400);
    expect(await aiComplianceApi.check(CONTENT)).toEqual({ kind: 'content-changed' });
    expect(renderPanel({ kind: 'content-changed' })).toContain(COMPLIANCE_CONTENT_CHANGED_COPY);
    expect(renderPanel({ kind: 'content-changed' })).not.toContain('content too long');

    expect(mapComplianceError(new ApiError('INTERNAL_ERROR', 502))).toEqual({ kind: 'unavailable' });
    expect(mapComplianceError(new ApiError('FORBIDDEN', 403))).toEqual({ kind: 'unavailable' });
    expect(renderPanel(null)).toBe('');
  });
});

describe('cakupan composer create, batas tombol, dan regresi', () => {
  test('tombol aktif hanya pada konten ter-trim 1..4000, alasan halus tanpa error', () => {
    expect(complianceButtonState('', false))
      .toEqual({ disabled: true, reason: COMPLIANCE_DISABLED_REASON_EMPTY });
    expect(complianceButtonState('   \n\t ', false))
      .toEqual({ disabled: true, reason: COMPLIANCE_DISABLED_REASON_EMPTY });
    expect(complianceButtonState('a', false)).toEqual({ disabled: false, reason: undefined });
    expect(complianceButtonState(`  ${'x'.repeat(4000)}  `, false))
      .toEqual({ disabled: false, reason: undefined });
    expect(complianceButtonState('x'.repeat(4001), false))
      .toEqual({ disabled: true, reason: COMPLIANCE_DISABLED_REASON_TOO_LONG });
    expect(complianceButtonState('konten sah', true))
      .toEqual({ disabled: true, reason: undefined });

    const empty = renderForm('   ');
    expect(empty).toContain(COMPLIANCE_BUTTON_COPY);
    expect(empty).toContain('disabled=""');
    expect(empty).toContain(COMPLIANCE_DISABLED_REASON_EMPTY);
    expect(empty).toContain('aria-describedby="compliance-disabled-reason"');
    expect(empty).toContain('Simpan postingan');
    expect(empty).not.toContain(COMPLIANCE_UNAVAILABLE_COPY);
    expect(empty).not.toContain(COMPLIANCE_CHECKING_COPY);
  });

  test('hanya mode create, tanpa auto-call/gerbang submit/storage/log; hasil dibersihkan saat konten berubah', async () => {
    const form = await Bun.file(new URL('../components/posts/PostForm.tsx', import.meta.url)).text();
    expect(form).toContain("mode === 'create' && (");
    expect(form).toContain('aiComplianceApi.check(snapshot)');
    expect(form).toContain('const snapshot = form.getValues(\'content\') ?? \'\'');
    expect(form).toContain('contentVersion.current += 1;');
    expect(form).toContain('setCompliance(null);');
    expect(form).toContain('CompliancePanel state={compliance}');
    expect(form).toContain('submitDisabled =');
    expect(form).not.toContain('compliance.compliance');
    expect(form).not.toContain('useEffect(() => { aiComplianceApi');
    const api = await Bun.file(new URL('./ai-compliance.ts', import.meta.url)).text();
    expect(api).not.toContain('localStorage');
    expect(api).not.toContain('sessionStorage');
    expect(api).not.toContain('console.');
    const panel = await Bun.file(new URL('../components/posts/CompliancePanel.tsx', import.meta.url)).text();
    expect(panel).not.toContain('disabled');
    expect(panel).not.toContain('localStorage');
    expect(panel).not.toContain('sessionStorage');
    expect(panel).not.toContain('console.');
    expect(panel).not.toContain('dangerously' + 'SetInnerHTML');
  });

  test('regresi ghost suggestion & composer existing', async () => {
    const form = await Bun.file(new URL('../components/posts/PostForm.tsx', import.meta.url)).text();
    expect(form).toContain('useGhostSuggestion(content, mode === \'create\')');
    expect(form).toContain('<GhostSuggestionPreview');
    expect(form).toContain('form.handleSubmit(handleSubmit)');
    expect((await import('./oauth2-connect')).OAUTH2_PROVIDER_IDS)
      .toEqual(['tumblr', 'kick', 'reddit', 'slack']);
  });
});
