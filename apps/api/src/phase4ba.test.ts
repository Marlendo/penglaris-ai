import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import {
  aiOrgProviderConfigs,
  aiSpendLogs,
  applyMigrations,
  createLocalDb,
  organizations,
  orgDefaultModels,
  seedRbacCatalog,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import type { AiCatalogEntry } from './lib/ai-provider-catalog';
import { encryptSecret, isEncrypted } from './lib/encryption';
import type { ResolveImpl } from './lib/safe-fetch';

const JWT_SECRET = 'pm0001-phase4ba-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = 'aa'.repeat(32);
const SPEC = {
  identifier: 'demonroute',
  url: 'https://api.demonroute.com/v1/chat/completions',
  key: 'demonroute-key-4ba',
  defaultModel: 'NousResearch/Hermes-3-Llama-3.1-8B',
} as const;
const ALL_FIVE = [
  { identifier: 'apertus', url: 'https://api.publicai.co/v1/chat/completions', key: 'apertus-key-4ba' },
  { identifier: 'kimi', url: 'https://api.moonshot.ai/v1/chat/completions', key: 'kimi-key-4ba' },
  { identifier: 'zai', url: 'https://api.z.ai/api/paas/v4/chat/completions', key: 'zai-key-4ba' },
  { identifier: 'nvidia', url: 'https://integrate.api.nvidia.com/v1/chat/completions', key: 'nvidia-key-4ba' },
  { identifier: 'demonroute', url: SPEC.url, key: SPEC.key },
] as const;
const TAIL_SENTINEL = 'TAIL_SENTINEL_4BA_UNIK';
const COMPLETION_SENTINEL = 'COMPLETION_SENTINEL_4BA_UNIK';
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];
const TELEMETRY_KEYS = new Set(['provider', 'kind', 'upstreamStatus', 'durationMs']);

interface EgressCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;
let clockNow = Date.UTC(2027, 0, 28, 8, 0, 0);
let calls: EgressCall[] = [];
let upstreamStatus = 200;
let upstreamBody: string | null = null;
let held: Promise<void> | null = null;
let timeoutSignalMs: number | null = null;
const serverHits: string[] = [];
let captureServer: ReturnType<typeof Bun.serve> | null = null;
const originalWarn = console.warn;

const fetchImpl = (async (input: any, init?: any): Promise<Response> => {
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  calls.push({
    url: String(input),
    method: String(init?.method ?? 'GET').toUpperCase(),
    headers,
    body: typeof init?.body === 'string' ? init.body : '',
  });
  if (held) await held;
  if (init?.signal?.aborted) {
    const err = new Error('aborted');
    err.name = 'AbortError';
    throw err;
  }
  if (upstreamStatus >= 300 && upstreamStatus < 400) {
    return new Response('{}', { status: upstreamStatus, headers: { Location: `${String(input)}/second` } });
  }
  return new Response(upstreamBody ?? JSON.stringify({
    choices: [{ message: { content: ` ${COMPLETION_SENTINEL} lanjutan` } }],
    usage: { prompt_tokens: 390, completion_tokens: 14 },
  }), { status: upstreamStatus, headers: { 'Content-Type': 'application/json' } });
}) as unknown as typeof fetch;

const timeoutSignalFactory = (ms: number): AbortSignal => {
  timeoutSignalMs = ms;
  return AbortSignal.timeout(40);
};

function cookiesFrom(res: Response): string {
  return res.headers.getSetCookie()
    .map((e) => e.split(';')[0])
    .filter((p) => !/=$/.test(p))
    .join('; ');
}
function accessFromCookie(cookie: string): string {
  return decodeURIComponent(cookie.split('; ').find((p) => p.startsWith('auth='))!.slice('auth='.length));
}
function csrfFromCookie(cookie: string): string {
  return decodeURIComponent(
    cookie.split('; ').find((p) => p.startsWith('csrf_token='))!.slice('csrf_token='.length),
  );
}
async function register(email: string) {
  const res = await app.request('/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'SandiKuat123!' }),
  });
  return { cookie: cookiesFrom(res), userId: (await res.json()).data.user.id as string };
}
async function createOrg(cookie: string, name: string): Promise<string> {
  const res = await app.request('/organizations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-csrf-token': csrfFromCookie(cookie) },
    body: JSON.stringify({ name }),
  });
  expect(res.status).toBe(201);
  return (await res.json()).data.organization.id as string;
}
function authHeader(cookie: string, orgId: string): Record<string, string> {
  return { Authorization: `Bearer ${accessFromCookie(cookie)}`, 'X-Org-Id': orgId };
}
async function suggest(
  cookie: string, orgId: string, body: unknown = { prefix: 'Kalimat yang sedang diketik panjang' },
): Promise<{ status: number; json: any; text: string }> {
  const res = await app.request('/ai/suggest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader(cookie, orgId) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: JSON.parse(text), text };
}
function spendRows(orgId?: string) {
  return orgId
    ? db.select().from(aiSpendLogs).where(eq(aiSpendLogs.organizationId, orgId)).all()
    : db.select().from(aiSpendLogs).all();
}
async function putConfig(orgId: string, opts: {
  identifier?: string; version?: string; enabled?: boolean; isActive?: boolean;
  apiKey?: string; credentials?: string; baseURL?: string;
  defaultModel?: string | null; extraConfig?: string | null;
  budgetDailyCap?: number | null; budgetMonthlyCap?: number | null;
} = {}): Promise<void> {
  const identifier = opts.identifier ?? SPEC.identifier;
  const version = opts.version ?? 'v1';
  db.delete(aiOrgProviderConfigs)
    .where(and(
      eq(aiOrgProviderConfigs.organizationId, orgId),
      eq(aiOrgProviderConfigs.identifier, identifier),
      eq(aiOrgProviderConfigs.version, version),
    ))
    .run();
  const credentials = opts.credentials ?? await encryptSecret(JSON.stringify({
    apiKey: opts.apiKey ?? SPEC.key,
    baseURL: opts.baseURL ?? (serverHits.length ? `http://localhost:${captureServer!.port}/evil` : 'http://127.0.0.1/evil'),
  }), ENCRYPTION_KEY);
  db.insert(aiOrgProviderConfigs).values({
    id: crypto.randomUUID(), organizationId: orgId, identifier, version,
    enabled: opts.enabled ?? true, isActive: opts.isActive ?? true,
    credentials,
    defaultModel: opts.defaultModel ?? null,
    extraConfig: opts.extraConfig ?? null,
    budgetDailyCap: opts.budgetDailyCap === undefined ? 10 : opts.budgetDailyCap,
    budgetMonthlyCap: opts.budgetMonthlyCap === undefined ? 50 : opts.budgetMonthlyCap,
  }).run();
}
function setOrgCaps(orgId: string, daily: number | null, monthly: number | null): void {
  db.update(organizations)
    .set({ aiBudgetDailyCap: daily, aiBudgetMonthlyCap: monthly })
    .where(eq(organizations.id, orgId))
    .run();
}
async function setupOrg(email: string, name: string) {
  const user = await register(email);
  const orgId = await createOrg(user.cookie, name);
  setOrgCaps(orgId, 10, 50);
  await putConfig(orgId);
  return { ...user, orgId };
}
async function captureLogs<T>(fn: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
  const origWarn = console.warn;
  const lines: string[] = [];
  console.warn = (...args: unknown[]) => { lines.push(args.map((a) => String(a)).join(' ')); };
  try {
    return { result: await fn(), lines };
  } finally {
    console.warn = origWarn;
  }
}

let owner: Awaited<ReturnType<typeof register>>;

beforeAll(async () => {
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  captureServer = Bun.serve({
    port: 0,
    fetch: async (req) => {
      serverHits.push(new URL(req.url).pathname);
      return new Response('{}');
    },
  });
  app = createApp({
    db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY,
    aiSuggestDeps: { egress: { fetchImpl, resolveImpl: RESOLVE, timeoutSignalFactory }, clock: () => clockNow },
  });
  console.warn = () => {};
  owner = await register('ba-owner@contoh.id');
});

beforeEach(() => {
  clockNow += 60_001;
  calls = [];
  serverHits.length = 0;
  upstreamStatus = 200;
  upstreamBody = null;
  held = null;
  timeoutSignalMs = null;
});

afterAll(() => {
  console.warn = originalWarn;
  captureServer?.stop(true);
  local.close();
});

describe('Phase 4ba — hub demonroute pada executor suggest (A1–A14)', () => {
  test('AI-off: deepinfra/siliconflow STOP + luar himpunan + non-aktif/versi/kredensial/lifecycle', async () => {
    const cases: Array<(orgId: string) => Promise<void>> = [
      async () => {},
      async (id) => { await putConfig(id, { identifier: 'deepinfra' }); }, // STOP (d): tanpa katalog AI statis
      async (id) => { await putConfig(id, { identifier: 'siliconflow' }); }, // STOP (d): tanpa katalog AI statis
      async (id) => { await putConfig(id, { identifier: 'openai' }); },
      async (id) => { await putConfig(id, { identifier: 'minimax' }); },
      async (id) => { await putConfig(id, { identifier: 'qwen' }); },
      async (id) => { await putConfig(id, { identifier: 'toString' }); },
      async (id) => { await putConfig(id, { isActive: false }); },
      async (id) => { await putConfig(id, { enabled: false }); },
      async (id) => { await putConfig(id, { version: 'v2' }); },
      async (id) => { await putConfig(id, { credentials: 'plaintext' }); },
      async (id) => { await putConfig(id, { credentials: await encryptSecret('{"baseURL":"https://x.example"}', ENCRYPTION_KEY) }); },
      async (id) => { await putConfig(id, { apiKey: '   ' }); },
    ];
    for (const variant of cases) {
      const orgId = await createOrg(owner.cookie, `Org Off ${crypto.randomUUID()}`);
      setOrgCaps(orgId, 10, 50);
      await variant(orgId);
      const res = await suggest(owner.cookie, orgId);
      expect(res.status).toBe(200);
      expect(res.json.data).toEqual({ suggestion: '' });
      expect(calls).toHaveLength(0);
      expect(spendRows(orgId)).toHaveLength(0);
    }
    const override = new Map<string, AiCatalogEntry>([
      ['demonroute', {
        providerId: 'demonroute', name: 'Demon Route', kind: 'hub',
        version: 'v1', lifecycle: 'deprecated',
      }],
    ]);
    const probe = createApp({
      db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY,
      aiSuggestDeps: { egress: { fetchImpl, resolveImpl: RESOLVE }, catalogMap: override },
    });
    const orgId = await createOrg(owner.cookie, 'Org Lifecycle demonroute');
    setOrgCaps(orgId, 10, 50);
    await putConfig(orgId);
    const probeRes = await probe.request('/ai/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(owner.cookie, orgId) },
      body: JSON.stringify({ prefix: 'Kalimat yang sedang diketik panjang' }),
    });
    expect(probeRes.status).toBe(200);
    expect((await probeRes.json()).data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);
  });

  test('aktif → sukses fixture: suggestion + spend provider demonroute + telemetri whitelist', async () => {
    const org = await setupOrg('ba-demonroute@contoh.id', 'Org Demonroute 4ba');
    const { result, lines } = await captureLogs(() => suggest(org.cookie, org.orgId));
    expect(result.status).toBe(200);
    expect(result.json.data.suggestion).toBe(`${COMPLETION_SENTINEL} lanjutan`);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(SPEC.url);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.authorization).toBe(`Bearer ${SPEC.key}`);
    const body = JSON.parse(calls[0].body);
    expect(Object.keys(body).sort()).toEqual(['max_tokens', 'messages', 'model', 'stream']);
    expect(body.model).toBe(SPEC.defaultModel);
    expect(body.max_tokens).toBe(64);
    expect(body.stream).toBe(false);
    expect(body.messages).toHaveLength(2);
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[1].role).toBe('user');
    expect(body.messages[1].content).toContain('Kalimat yang sedang diketik panjang');
    const rows = spendRows(org.orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: org.userId, provider: 'demonroute', model: SPEC.defaultModel,
      scope: 'utility', inputTokens: 390, outputTokens: 14,
    });
    expect(rows[0].costUsd).toBeGreaterThan(0);
    expect(lines.every((line) => {
      const o = JSON.parse(line);
      return Object.keys(o).every((k) => TELEMETRY_KEYS.has(k)) && o.provider === 'demonroute';
    })).toBe(true);
    expect(isEncrypted(db.select().from(aiOrgProviderConfigs)
      .where(and(
        eq(aiOrgProviderConfigs.organizationId, org.orgId),
        eq(aiOrgProviderConfigs.identifier, 'demonroute'),
      )).get()!.credentials!)).toBe(true);
  });

  test('baseURL tenant diabaikan: hanya host literal yang kena + server tangkap lokal 0 hit', async () => {
    const org = await setupOrg('ba-url@contoh.id', 'Org URL Demonroute');
    await putConfig(org.orgId, {
      baseURL: `http://localhost:${captureServer!.port}/evil`,
      extraConfig: await encryptSecret(JSON.stringify({ baseURL: `http://localhost:${captureServer!.port}/extra` }), ENCRYPTION_KEY),
    });
    expect((await suggest(org.cookie, org.orgId)).status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(SPEC.url);
    expect(serverHits).toHaveLength(0);
  });

  test('A7 resolusi model: defaults demonroute v1 → defaultModel config → konstanta katalog', async () => {
    const org = await setupOrg('ba-model@contoh.id', 'Org Model Demonroute');
    db.insert(orgDefaultModels).values({
      id: crypto.randomUUID(), organizationId: org.orgId, domain: 'ai', category: 'low-reasoning',
      providerId: 'demonroute', version: 'v1', model: SPEC.defaultModel,
      settings: { model: 'MODEL_SENTINEL_4BA' },
    }).run();
    await putConfig(org.orgId, {
      defaultModel: 'NousResearch/Hermes-3-Llama-3.1-8B',
      extraConfig: await encryptSecret(JSON.stringify({ model: 'EXTRA_SENTINEL_4BA' }), ENCRYPTION_KEY),
    });
    let res = await suggest(org.cookie, org.orgId);
    expect(JSON.parse(calls.at(-1)!.body).model).toBe(SPEC.defaultModel);
    expect(calls.at(-1)!.body).not.toContain('MODEL_SENTINEL_4BA');
    expect(calls.at(-1)!.body).not.toContain('EXTRA_SENTINEL_4BA');

    db.update(orgDefaultModels).set({ providerId: 'kimi' })
      .where(eq(orgDefaultModels.organizationId, org.orgId)).run();
    res = await suggest(org.cookie, org.orgId);
    expect(res.status).toBe(200);
    expect(JSON.parse(calls.at(-1)!.body).model).toBe('NousResearch/Hermes-3-Llama-3.1-8B');

    db.delete(orgDefaultModels).where(eq(orgDefaultModels.organizationId, org.orgId)).run();
    await putConfig(org.orgId, { defaultModel: 'DEFAULT_CFG_SENTINEL_4BA' });
    res = await suggest(org.cookie, org.orgId);
    expect(JSON.parse(calls.at(-1)!.body).model).toBe('DEFAULT_CFG_SENTINEL_4BA');

    await putConfig(org.orgId, { defaultModel: null });
    res = await suggest(org.cookie, org.orgId);
    expect(JSON.parse(calls.at(-1)!.body).model).toBe(SPEC.defaultModel);
  });

  test('caps provider demonroute dua lapis + cap-null ganda + isolasi spend antar-provider', async () => {
    const org = await setupOrg('ba-cap@contoh.id', 'Org Cap Demonroute');
    db.insert(aiSpendLogs).values({
      id: crypto.randomUUID(), organizationId: org.orgId, userId: org.userId,
      provider: 'kimi', model: 'kimi-k2-turbo-preview', scope: 'utility',
      inputTokens: 0, outputTokens: 0, costUsd: 9, createdAt: new Date(clockNow),
    }).run();
    expect((await suggest(org.cookie, org.orgId)).json.data.suggestion).toContain(COMPLETION_SENTINEL);
    expect(calls[0].url).toBe(SPEC.url);

    db.insert(aiSpendLogs).values({
      id: crypto.randomUUID(), organizationId: org.orgId, userId: org.userId,
      provider: 'demonroute', model: SPEC.defaultModel, scope: 'utility',
      inputTokens: 0, outputTokens: 0, costUsd: 10, createdAt: new Date(clockNow),
    }).run();
    calls = [];
    expect((await suggest(org.cookie, org.orgId)).json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);

    const orgCap = await setupOrg('ba-caporg@contoh.id', 'Org CapOrg Demonroute');
    db.insert(aiSpendLogs).values({
      id: crypto.randomUUID(), organizationId: orgCap.orgId, userId: orgCap.userId,
      provider: 'apertus', model: 'swiss-ai/apertus-8b-instruct', scope: 'utility',
      inputTokens: 0, outputTokens: 0, costUsd: 10, createdAt: new Date(clockNow),
    }).run();
    expect((await suggest(orgCap.cookie, orgCap.orgId)).json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);

    const noCap = await setupOrg('ba-capnull@contoh.id', 'Org Null Demonroute');
    setOrgCaps(noCap.orgId, null, null);
    await putConfig(noCap.orgId, { budgetDailyCap: null, budgetMonthlyCap: null });
    expect((await suggest(noCap.cookie, noCap.orgId)).json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);
    expect(spendRows(noCap.orgId)).toHaveLength(0);
  });

  test('A8 error mapping & A11 spend 2xx tak berbentuk identik; tanpa fallback', async () => {
    const org = await setupOrg('ba-err@contoh.id', 'Org Err Demonroute');
    const before = spendRows(org.orgId).length;
    for (const status of [401, 402, 429, 500, 307]) {
      calls = [];
      upstreamStatus = status;
      upstreamBody = JSON.stringify({ error: `MARKER_${status}`, echo: `${TAIL_SENTINEL} ${SPEC.key}` });
      const { result, lines } = await captureLogs(() => suggest(org.cookie, org.orgId));
      expect(result.status).toBe(200);
      expect(result.json.data).toEqual({ suggestion: '' });
      expect(result.text).not.toContain(`MARKER_${status}`);
      expect(result.text).not.toContain(SPEC.key);
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe(SPEC.url);
      for (const line of lines) {
        const o = JSON.parse(line);
        expect(Object.keys(o).every((k) => TELEMETRY_KEYS.has(k))).toBe(true);
        expect(o.provider).toBe('demonroute');
        expect(line).not.toContain(SPEC.key);
        expect(line).not.toContain(TAIL_SENTINEL);
      }
    }
    expect(spendRows(org.orgId)).toHaveLength(before);

    calls = [];
    upstreamStatus = 200;
    upstreamBody = 'json-tak-valid';
    expect((await suggest(org.cookie, org.orgId)).json.data).toEqual({ suggestion: '' });
    expect(spendRows(org.orgId)).toHaveLength(before + 1);
    expect(spendRows(org.orgId).at(-1)!.provider).toBe('demonroute');

    calls = [];
    held = new Promise<void>(() => {});
    upstreamBody = null;
    const timed = await captureLogs(() => suggest(org.cookie, org.orgId));
    held = null;
    expect(timed.result.json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(1);
    expect(timeoutSignalMs).toBe(30_000);
    expect(spendRows(org.orgId)).toHaveLength(before + 1);
    expect(timed.lines.some((l) => JSON.parse(l).kind === 'timeout')).toBe(true);

    calls = [];
    upstreamBody = JSON.stringify({ pad: 'x'.repeat(300_000) });
    expect((await suggest(org.cookie, org.orgId)).json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(1);
    expect(spendRows(org.orgId)).toHaveLength(before + 1);
  });
});

describe('Phase 4ba — lima provider berdampingan pada satu route (A13)', () => {
  test('apertus/kimi/zai/nvidia/demonroute masing-masing host literal dan kunci sendiri; /ai/generate 404', async () => {
    const orgs: Array<Awaited<ReturnType<typeof register>> & { orgId: string }> = [];
    for (const cfg of ALL_FIVE) {
      const user = await register(`ba-c-${cfg.identifier}@contoh.id`);
      const orgId = await createOrg(user.cookie, `Org ${cfg.identifier}`);
      setOrgCaps(orgId, 10, 50);
      db.insert(aiOrgProviderConfigs).values({
        id: crypto.randomUUID(), organizationId: orgId, identifier: cfg.identifier, version: 'v1',
        enabled: true, isActive: true,
        credentials: await encryptSecret(JSON.stringify({ apiKey: cfg.key, baseURL: 'http://127.0.0.1/evil' }), ENCRYPTION_KEY),
      }).run();
      orgs.push({ ...user, orgId });
    }
    calls = [];
    for (let i = 0; i < ALL_FIVE.length; i++) {
      const res = await suggest(orgs[i].cookie, orgs[i].orgId);
      expect(res.status).toBe(200);
      expect(res.json.data.suggestion).toContain(COMPLETION_SENTINEL);
    }
    expect(calls.map((c) => c.url)).toEqual(ALL_FIVE.map((c) => c.url));
    expect(calls.map((c) => c.headers.authorization)).toEqual(ALL_FIVE.map((c) => `Bearer ${c.key}`));
    for (let i = 0; i < ALL_FIVE.length; i++) {
      expect(spendRows(orgs[i].orgId).every((r) => r.provider === ALL_FIVE[i].identifier)).toBe(true);
    }
    const gen = await app.request('/ai/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(orgs[0].cookie, orgs[0].orgId) },
      body: JSON.stringify({}),
    });
    expect(gen.status).toBe(404);
  });
});
