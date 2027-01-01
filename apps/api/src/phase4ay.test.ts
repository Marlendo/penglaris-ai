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

const JWT_SECRET = 'pm0001-phase4ay-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = 'cd'.repeat(32);
const APERTUS_URL = 'https://api.publicai.co/v1/chat/completions';
const KIMI_URL = 'https://api.moonshot.ai/v1/chat/completions';
const APERTUS_KEY = 'apertus-key-4ay';
const KIMI_KEY = 'kimi-key-4ay';
const TAIL_SENTINEL = 'TAIL_SENTINEL_4AY_UNIK';
const COMPLETION_SENTINEL = 'COMPLETION_SENTINEL_4AY_UNIK';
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
let clockNow = Date.UTC(2027, 0, 20, 10, 0, 0);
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
    return new Response('{}', { status: upstreamStatus, headers: { Location: `${KIMI_URL}/second` } });
  }
  return new Response(upstreamBody ?? JSON.stringify({
    choices: [{ message: { content: ` ${COMPLETION_SENTINEL} lanjutan kimi` } }],
    usage: { prompt_tokens: 420, completion_tokens: 18 },
  }), { status: upstreamStatus, headers: { 'Content-Type': 'application/json' } });
}) as unknown as typeof fetch;

const timeoutSignalFactory = (ms: number): AbortSignal => {
  timeoutSignalMs = ms;
  return AbortSignal.timeout(8);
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
  const identifier = opts.identifier ?? 'kimi';
  const version = opts.version ?? 'v1';
  db.delete(aiOrgProviderConfigs)
    .where(and(
      eq(aiOrgProviderConfigs.organizationId, orgId),
      eq(aiOrgProviderConfigs.identifier, identifier),
      eq(aiOrgProviderConfigs.version, version),
    ))
    .run();
  const credentials = opts.credentials ?? await encryptSecret(JSON.stringify({
    apiKey: opts.apiKey ?? KIMI_KEY,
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
async function setupOrg(email: string, name: string): Promise<{ cookie: string; userId: string; orgId: string }> {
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

let owner: Awaited<ReturnType<typeof setupOrg>>;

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
  owner = await setupOrg('ay-owner@contoh.id', 'Org Kimi 4ay');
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

describe('Phase 4ay — provider direct kedua kimi pada executor suggest (A1–A14)', () => {
  test('AI-off: provider aktif di luar himpunan / kimi non-aktif / versi / kredensial / lifecycle → 200 kosong 0 hit 0 spend', async () => {
    const cases: Array<(orgId: string) => Promise<void>> = [
      async () => {}, // tanpa config
      async (id) => { await putConfig(id, { identifier: 'openai' }); },
      async (id) => { await putConfig(id, { identifier: 'anthropic' }); },
      async (id) => { await putConfig(id, { identifier: 'zai' }); },
      async (id) => { await putConfig(id, { identifier: 'nvidia' }); },
      async (id) => { await putConfig(id, { identifier: 'minimax' }); },
      async (id) => { await putConfig(id, { identifier: 'qwen' }); },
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
    // Katalog kimi lifecycle ≠ active (injeksi katalog)
    const override = new Map<string, AiCatalogEntry>([
      ['kimi', { providerId: 'kimi', name: 'kimi', kind: 'direct', version: 'v1', lifecycle: 'deprecated' }],
    ]);
    const probe = createApp({
      db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY,
      aiSuggestDeps: { egress: { fetchImpl, resolveImpl: RESOLVE }, catalogMap: override },
    });
    const probeRes = await probe.request('/ai/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(owner.cookie, owner.orgId) },
      body: JSON.stringify({ prefix: 'Kalimat yang sedang diketik panjang' }),
    });
    expect(probeRes.status).toBe(200);
    expect((await probeRes.json()).data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);
  });

  test('kimi aktif sukses fixture → suggestion + tepat satu spend provider kimi + telemetri kimi', async () => {
    const { result, lines } = await captureLogs(() => suggest(owner.cookie, owner.orgId));
    expect(result.status).toBe(200);
    expect(result.json.data.suggestion).toBe(`${COMPLETION_SENTINEL} lanjutan kimi`);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(KIMI_URL);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers.authorization).toBe(`Bearer ${KIMI_KEY}`);
    const body = JSON.parse(calls[0].body);
    expect(Object.keys(body).sort()).toEqual(['max_tokens', 'messages', 'model', 'stream']);
    expect(body.model).toBe('kimi-k2-turbo-preview');
    expect(body.max_tokens).toBe(64);
    expect(body.messages).toHaveLength(2);
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[1].role).toBe('user');
    expect(body.messages[1].content).toContain('Kalimat yang sedang diketik panjang');
    const rows = spendRows(owner.orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: owner.userId, provider: 'kimi', model: 'kimi-k2-turbo-preview',
      scope: 'utility', inputTokens: 420, outputTokens: 18,
    });
    expect(rows[0].costUsd).toBeGreaterThan(0);
    expect(lines.every((line) => {
      const o = JSON.parse(line);
      return Object.keys(o).every((k) => TELEMETRY_KEYS.has(k)) && o.provider === 'kimi';
    })).toBe(true);
    expect(isEncrypted(db.select().from(aiOrgProviderConfigs)
      .where(and(
        eq(aiOrgProviderConfigs.organizationId, owner.orgId),
        eq(aiOrgProviderConfigs.identifier, 'kimi'),
      )).get()!.credentials!)).toBe(true);
  });

  test('baseURL tenant kimi diabaikan: hanya host literal yang kena + server tangkap lokal 0 hit', async () => {
    await putConfig(owner.orgId, {
      baseURL: `http://localhost:${captureServer!.port}/evil`,
      extraConfig: await encryptSecret(JSON.stringify({ baseURL: `http://localhost:${captureServer!.port}/extra` }), ENCRYPTION_KEY),
    });
    const res = await suggest(owner.cookie, owner.orgId);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(KIMI_URL);
    expect(serverHits).toHaveLength(0);
  });

  test('A7 model kimi: defaults kimi v1 → defaultModel config → konstanta kimi; tak cocok diabaikan', async () => {
    db.insert(orgDefaultModels).values({
      id: crypto.randomUUID(), organizationId: owner.orgId, domain: 'ai', category: 'low-reasoning',
      providerId: 'kimi', version: 'v1', model: 'moonshot-v1-8k',
      settings: { model: 'MODEL_SENTINEL_4AY', baseURL: 'http://127.0.0.1' },
    }).run();
    await putConfig(owner.orgId, {
      defaultModel: 'kimi-k2-0905-preview',
      extraConfig: await encryptSecret(JSON.stringify({ model: 'EXTRA_SENTINEL_4AY' }), ENCRYPTION_KEY),
    });
    let res = await suggest(owner.cookie, owner.orgId);
    expect(res.status).toBe(200);
    expect(JSON.parse(calls[0].body).model).toBe('moonshot-v1-8k');
    expect(calls[0].body).not.toContain('MODEL_SENTINEL_4AY');
    expect(calls[0].body).not.toContain('EXTRA_SENTINEL_4AY');

    db.update(orgDefaultModels).set({ providerId: 'apertus' })
      .where(eq(orgDefaultModels.organizationId, owner.orgId)).run();
    res = await suggest(owner.cookie, owner.orgId);
    expect(JSON.parse(calls.at(-1)!.body).model).toBe('kimi-k2-0905-preview');

    db.update(orgDefaultModels).set({ providerId: 'kimi', version: 'v2' })
      .where(eq(orgDefaultModels.organizationId, owner.orgId)).run();
    res = await suggest(owner.cookie, owner.orgId);
    expect(JSON.parse(calls.at(-1)!.body).model).toBe('kimi-k2-0905-preview');

    db.delete(orgDefaultModels).where(eq(orgDefaultModels.organizationId, owner.orgId)).run();
    await putConfig(owner.orgId, { defaultModel: null });
    res = await suggest(owner.cookie, owner.orgId);
    expect(JSON.parse(calls.at(-1)!.body).model).toBe('kimi-k2-turbo-preview');
  });

  test('caps provider kimi dua lapis + cap-null ganda + isolasi spend apertus', async () => {
    const capOrg = await setupOrg('ay-cap-kimi@contoh.id', 'Org Cap Kimi Provider');
    // Spend apertus TIDAK menghitung cap provider kimi
    db.insert(aiSpendLogs).values({
      id: crypto.randomUUID(), organizationId: capOrg.orgId, userId: capOrg.userId,
      provider: 'apertus', model: 'swiss-ai/apertus-8b-instruct', scope: 'utility',
      inputTokens: 0, outputTokens: 0, costUsd: 9, createdAt: new Date(clockNow),
    }).run();
    expect((await suggest(capOrg.cookie, capOrg.orgId)).json.data.suggestion).toContain(COMPLETION_SENTINEL);
    expect(calls[0].url).toBe(KIMI_URL);

    // Cap provider kimi terisi baris kimi → 0 hit
    db.insert(aiSpendLogs).values({
      id: crypto.randomUUID(), organizationId: capOrg.orgId, userId: capOrg.userId,
      provider: 'kimi', model: 'kimi-k2-turbo-preview', scope: 'utility',
      inputTokens: 0, outputTokens: 0, costUsd: 10, createdAt: new Date(clockNow),
    }).run();
    calls = [];
    expect((await suggest(capOrg.cookie, capOrg.orgId)).json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);

    // Cap org-wide terisi → 0 hit (tetap berlaku lintas provider)
    const orgCap = await setupOrg('ay-cap-org@contoh.id', 'Org Cap Kimi');
    db.insert(aiSpendLogs).values({
      id: crypto.randomUUID(), organizationId: orgCap.orgId, userId: orgCap.userId,
      provider: 'openai', model: 'gpt-4.1', scope: 'utility',
      inputTokens: 0, outputTokens: 0, costUsd: 10, createdAt: new Date(clockNow),
    }).run();
    expect((await suggest(orgCap.cookie, orgCap.orgId)).json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);

    // Cap-null ganda = AI-off
    const noCap = await setupOrg('ay-cap-null@contoh.id', 'Org Null Kimi');
    setOrgCaps(noCap.orgId, null, null);
    await putConfig(noCap.orgId, { budgetDailyCap: null, budgetMonthlyCap: null });
    expect((await suggest(noCap.cookie, noCap.orgId)).json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);
    expect(spendRows(noCap.orgId)).toHaveLength(0);
  });

  test('A8 error mapping & A11 spend 2xx tak berbentuk identik pada kimi; tanpa fallback antar-provider', async () => {
    const before = spendRows().length;
    for (const status of [401, 402, 429, 500, 307]) {
      calls = [];
      upstreamStatus = status;
      upstreamBody = JSON.stringify({ error: `KIMI_MARKER_${status}`, echo: `${TAIL_SENTINEL} ${KIMI_KEY}` });
      const { result, lines } = await captureLogs(() => suggest(owner.cookie, owner.orgId));
      expect(result.status).toBe(200);
      expect(result.json.data).toEqual({ suggestion: '' });
      expect(result.text).not.toContain(`KIMI_MARKER_${status}`);
      expect(result.text).not.toContain(KIMI_KEY);
      expect(calls).toHaveLength(1); // satu percobaan, tanpa fallback ke apertus
      expect(calls[0].url).toBe(KIMI_URL);
      for (const line of lines) {
        const o = JSON.parse(line);
        expect(Object.keys(o).every((k) => TELEMETRY_KEYS.has(k))).toBe(true);
        expect(o.provider).toBe('kimi');
        expect(line).not.toContain(KIMI_KEY);
        expect(line).not.toContain(TAIL_SENTINEL);
      }
    }
    expect(spendRows()).toHaveLength(before);

    // 2xx tak berbentuk → spend tetap 1 baris, suggestion kosong
    calls = [];
    upstreamStatus = 200;
    upstreamBody = 'json-tak-valid';
    expect((await suggest(owner.cookie, owner.orgId)).json.data).toEqual({ suggestion: '' });
    expect(spendRows()).toHaveLength(before + 1);
    expect(spendRows().at(-1)!.provider).toBe('kimi');

    // Timeout (timeoutMs 30_000 diteruskan) dan too-large (>256 KiB): tepat satu egress, 0 spend
    calls = [];
    held = new Promise<void>(() => {});
    upstreamStatus = 200;
    upstreamBody = null;
    const beforeNet = spendRows().length;
    const timed = await captureLogs(() => suggest(owner.cookie, owner.orgId));
    held = null;
    expect(timed.result.json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(1);
    expect(timeoutSignalMs).toBe(30_000);
    expect(spendRows()).toHaveLength(beforeNet);
    expect(timed.lines.some((l) => JSON.parse(l).kind === 'timeout')).toBe(true);

    calls = [];
    upstreamBody = JSON.stringify({ pad: 'x'.repeat(300_000) });
    const large = await suggest(owner.cookie, owner.orgId);
    expect(large.json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(1);
    expect(spendRows()).toHaveLength(beforeNet);
  });

  test('A13 permukaan tunggal: kedua provider berdampingan tanpa fallback; /ai/generate tetap 404', async () => {
    const apertusOrg = await setupOrg('ay-apertus@contoh.id', 'Org Apertus 4ay');
    db.delete(aiOrgProviderConfigs).where(eq(aiOrgProviderConfigs.organizationId, apertusOrg.orgId)).run();
    await putConfig(apertusOrg.orgId, { identifier: 'apertus', apiKey: APERTUS_KEY });
    calls = [];
    const a = await suggest(apertusOrg.cookie, apertusOrg.orgId);
    const k = await suggest(owner.cookie, owner.orgId);
    expect(a.status).toBe(200);
    expect(k.status).toBe(200);
    expect(calls.map((c) => c.url)).toEqual([APERTUS_URL, KIMI_URL]);
    expect(calls[0].headers.authorization).toBe(`Bearer ${APERTUS_KEY}`);
    expect(calls[1].headers.authorization).toBe(`Bearer ${KIMI_KEY}`);
    expect(spendRows(apertusOrg.orgId).every((r) => r.provider === 'apertus')).toBe(true);
    expect(spendRows(owner.orgId).every((r) => r.provider === 'kimi')).toBe(true);
    const gen = await app.request('/ai/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(owner.cookie, owner.orgId) },
      body: JSON.stringify({}),
    });
    expect(gen.status).toBe(404);
  });
});
