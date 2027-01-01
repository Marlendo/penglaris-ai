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
  userOrganizations,
  users,
  type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import type { AiCatalogEntry } from './lib/ai-provider-catalog';
import { encryptSecret, isEncrypted } from './lib/encryption';
import type { ResolveImpl } from './lib/safe-fetch';
import { AiSuggestService } from './services/ai-suggest-service';

const JWT_SECRET = 'pm0001-phase4ax-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = 'ab'.repeat(32);
const WRONG_ENCRYPTION_KEY = 'ff'.repeat(32);
const URL_LITERAL = 'https://api.publicai.co/v1/chat/completions';
const API_KEY_A = 'apertus-rahasia-A-4ax';
const API_KEY_B = 'apertus-rahasia-B-4ax';
const HEAD_SENTINEL = 'HEAD_SENTINEL_4AX_UNIK';
const TAIL_SENTINEL = 'TAIL_SENTINEL_4AX_UNIK';
const COMPLETION_SENTINEL = 'COMPLETION_SENTINEL_4AX_UNIK';
const SYSTEM_PROMPT =
  'You are an inline writing assistant. You complete a sentence the user is in the middle of typing, matching their voice, register and language exactly.';
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];
const TELEMETRY_KEYS = new Set(['provider', 'kind', 'upstreamStatus', 'durationMs']);
const TELEMETRY_KINDS = new Set([
  'ai_off', 'throttle', 'caps_exceeded', 'blocked', 'timeout', 'too_large',
  'upstream_error', 'invalid_response', 'internal', 'spend_record_failed',
]);

interface EgressCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;
let clockNow = Date.UTC(2027, 0, 15, 12, 0, 0);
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
    return new Response('{}', { status: upstreamStatus, headers: { Location: `${URL_LITERAL}/second` } });
  }
  return new Response(upstreamBody ?? JSON.stringify({
    choices: [{ message: { content: ` ${COMPLETION_SENTINEL} lanjutan` } }],
    usage: { prompt_tokens: 400, completion_tokens: 20 },
  }), { status: upstreamStatus, headers: { 'Content-Type': 'application/json' } });
}) as unknown as typeof fetch;

const timeoutSignalFactory = (ms: number): AbortSignal => {
  timeoutSignalMs = ms;
  return AbortSignal.timeout(8); // akselerasi test tanpa mengubah timeoutMs:30_000 yang diteruskan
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
function spendCount(orgId?: string): number {
  return orgId
    ? db.select().from(aiSpendLogs).where(eq(aiSpendLogs.organizationId, orgId)).all().length
    : db.select().from(aiSpendLogs).all().length;
}
async function putConfig(orgId: string, opts: {
  identifier?: string; version?: string; enabled?: boolean; isActive?: boolean;
  credentials?: string | null; defaultModel?: string | null; extraConfig?: string | null;
  budgetDailyCap?: number | null; budgetMonthlyCap?: number | null;
} = {}): Promise<void> {
  const credentials = opts.credentials === undefined
    ? await encryptSecret(JSON.stringify({
        apiKey: API_KEY_A,
        baseURL: `${serverHits.length ? `http://localhost:${captureServer!.port}` : 'http://127.0.0.1'}/evil`,
      }), ENCRYPTION_KEY)
    : opts.credentials;
  db.delete(aiOrgProviderConfigs)
    .where(and(
      eq(aiOrgProviderConfigs.organizationId, orgId),
      eq(aiOrgProviderConfigs.identifier, opts.identifier ?? 'apertus'),
      eq(aiOrgProviderConfigs.version, opts.version ?? 'v1'),
    ))
    .run();
  db.insert(aiOrgProviderConfigs).values({
    id: crypto.randomUUID(),
    organizationId: orgId,
    identifier: opts.identifier ?? 'apertus',
    version: opts.version ?? 'v1',
    enabled: opts.enabled ?? true,
    isActive: opts.isActive ?? true,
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
async function setupOrg(email: string, name: string): Promise<{
  cookie: string; userId: string; orgId: string;
}> {
  const user = await register(email);
  const orgId = await createOrg(user.cookie, name);
  setOrgCaps(orgId, 10, 50);
  await putConfig(orgId);
  return { ...user, orgId };
}
async function captureLogs<T>(fn: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
  const origWarn = console.warn;
  const origLog = console.log;
  const origError = console.error;
  const lines: string[] = [];
  const sink = (...args: unknown[]) => { lines.push(args.map((a) => String(a)).join(' ')); };
  console.warn = sink;
  console.log = sink;
  console.error = sink;
  try {
    return { result: await fn(), lines };
  } finally {
    console.warn = origWarn;
    console.log = origLog;
    console.error = origError;
  }
}
function assertWhitelistTelemetry(lines: string[], sentinels: string[] = []): void {
  for (const line of lines) {
    const obj = JSON.parse(line) as Record<string, unknown>;
    expect(Object.keys(obj).every((key) => TELEMETRY_KEYS.has(key))).toBe(true);
    expect(obj.provider).toBe('apertus');
    expect(TELEMETRY_KINDS.has(String(obj.kind))).toBe(true);
    expect(Number.isFinite(obj.durationMs)).toBe(true);
    for (const s of sentinels) expect(line).not.toContain(s);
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
    aiSuggestDeps: {
      egress: { fetchImpl, resolveImpl: RESOLVE, timeoutSignalFactory },
      clock: () => clockNow,
    },
  });
  console.warn = () => {}; // telemetri diuji via captureLogs; tidak mengotori output test
  owner = await setupOrg('ax-owner@contoh.id', 'Org Pilot 4ax');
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

describe('Phase 4ax — pilot apertus × POST /ai/suggest (A1–A14)', () => {
  test('A1 AI-off total: matriks aktif/versi/kredensial/katalog/env dummy/kunci salah → 200 kosong, 0 hit, 0 spend', async () => {
    const variants: Array<(orgId: string) => Promise<void>> = [
      async () => {}, // tanpa config
      async (id) => { await putConfig(id, { enabled: false }); },
      async (id) => { await putConfig(id, { isActive: false }); },
      async (id) => { await putConfig(id, { identifier: 'openai', isActive: true }); },
      async (id) => {
        db.insert(aiOrgProviderConfigs).values({
          id: crypto.randomUUID(), organizationId: id, identifier: 'anthropic', version: 'v1',
          enabled: true, isActive: true,
          credentials: await encryptSecret(JSON.stringify({ apiKey: 'sk-anthropic-dummy' }), ENCRYPTION_KEY),
        }).run();
        await putConfig(id, { isActive: false });
      },
      async (id) => { await putConfig(id, { credentials: 'plaintext-bukan-v2' }); },
      async (id) => { await putConfig(id, { credentials: 'v2:corrupt-base64!!!' }); },
      async (id) => { await putConfig(id, { credentials: `v2:${Buffer.from('pendek').toString('base64')}` }); },
      async (id) => { await putConfig(id, { credentials: await encryptSecret('[]', ENCRYPTION_KEY) }); },
      async (id) => { await putConfig(id, { credentials: await encryptSecret('{"baseURL":"https://x.example"}', ENCRYPTION_KEY) }); },
      async (id) => { await putConfig(id, { credentials: await encryptSecret('{"apiKey":123}', ENCRYPTION_KEY) }); },
      async (id) => { await putConfig(id, { credentials: await encryptSecret('{"apiKey":"   "}', ENCRYPTION_KEY) }); },
      async (id) => { await putConfig(id, { version: 'v2' }); },
      async (id) => {
        await putConfig(id, { credentials: await encryptSecret(JSON.stringify({ apiKey: API_KEY_A }), WRONG_ENCRYPTION_KEY) });
      },
    ];
    const prev = {
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      AI_API_KEY: process.env.AI_API_KEY,
    };
    process.env.OPENAI_API_KEY = 'sk-env-dummy-4ax';
    process.env.ANTHROPIC_API_KEY = 'sk-ant-env-dummy-4ax';
    process.env.AI_API_KEY = 'env-dummy-4ax';
    try {
      for (const variant of variants) {
        const orgId = await createOrg(owner.cookie, `Org Off ${crypto.randomUUID()}`);
        setOrgCaps(orgId, 10, 50);
        await variant(orgId);
        const res = await suggest(owner.cookie, orgId);
        expect(res.status).toBe(200);
        expect(res.json.data).toEqual({ suggestion: '' });
        expect(calls).toHaveLength(0);
        expect(spendCount(orgId)).toBe(0);
      }
      // Katalog apertus lifecycle ≠ active (injeksi katalog test, pola phase4k).
      const override = new Map<string, AiCatalogEntry>([
        ['apertus', { providerId: 'apertus', name: 'apertus', kind: 'direct', version: 'v1', lifecycle: 'deprecated' }],
      ]);
      const wrongKeyApp = createApp({
        db, jwtSecret: JWT_SECRET, encryptionKey: WRONG_ENCRYPTION_KEY,
        aiSuggestDeps: { egress: { fetchImpl, resolveImpl: RESOLVE } },
      });
      const badKeyRes = await wrongKeyApp.request('/ai/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeader(owner.cookie, owner.orgId) },
        body: JSON.stringify({ prefix: 'Kalimat yang sedang diketik panjang' }),
      });
      expect(badKeyRes.status).toBe(200);
      expect((await badKeyRes.json()).data).toEqual({ suggestion: '' });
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
    } finally {
      for (const [key, value] of Object.entries(prev)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  test('A2 isolasi org: kredensial A/B terpisah, spend read ter-scope, spoof org → 403 0 hit', async () => {
    const other = await setupOrg('ax-org-b@contoh.id', 'Org B 4ax');
    await putConfig(other.orgId, {
      credentials: await encryptSecret(JSON.stringify({ apiKey: API_KEY_B }), ENCRYPTION_KEY),
    });
    const a = await suggest(owner.cookie, owner.orgId);
    expect(a.status).toBe(200);
    expect(calls[0].headers.authorization).toBe(`Bearer ${API_KEY_A}`);
    const spendA = spendCount(owner.orgId);
    const b = await suggest(other.cookie, other.orgId);
    expect(b.status).toBe(200);
    expect(calls[1].headers.authorization).toBe(`Bearer ${API_KEY_B}`);
    expect(spendCount(other.orgId)).toBe(1);

    const readB = await (await app.request('/settings/ai/spend', { headers: authHeader(other.cookie, other.orgId) })).json();
    expect(readB.data.spendLogs).toHaveLength(1);
    expect(readB.data.spendLogs[0].costUsd).not.toBe(0);

    calls = [];
    const spoof = await suggest(owner.cookie, other.orgId);
    expect(spoof.status).toBe(403);
    expect(calls).toHaveLength(0);
    expect(spendCount(owner.orgId)).toBe(spendA);
  });

  test('A3 host terkunci: baseURL jahat/3xx diabaikan, hanya literal yang kena + server tangkap lokal 0 hit', async () => {
    await putConfig(owner.orgId, {
      extraConfig: await encryptSecret(JSON.stringify({ baseURL: `http://localhost:${captureServer!.port}/extra` }), ENCRYPTION_KEY),
    });
    const res = await suggest(owner.cookie, owner.orgId);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(URL_LITERAL);
    expect(serverHits).toHaveLength(0);

    calls = [];
    upstreamStatus = 307;
    const redirect = await suggest(owner.cookie, owner.orgId);
    expect(redirect.status).toBe(200);
    expect(redirect.json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(URL_LITERAL);
    expect(calls[0].headers.authorization).toBe(`Bearer ${API_KEY_A}`);
    expect(serverHits).toHaveLength(0);
  });

  test('A4 transport S7: timeoutMs 30s eksplisit, timeout/too-large/429/500 satu percobaan', async () => {
    const ok = await suggest(owner.cookie, owner.orgId);
    expect(ok.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(timeoutSignalMs).toBe(30_000);
    expect(calls[0].method).toBe('POST');
    expect(typeof calls[0].body).toBe('string');

    calls = [];
    held = new Promise<void>(() => {}); // dibatalkan sinyal timeout, bukan selesai
    const before = spendCount();
    const timed = await suggest(owner.cookie, owner.orgId);
    expect(timed.status).toBe(200);
    expect(timed.json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(1);
    expect(spendCount()).toBe(before);

    calls = [];
    held = null;
    for (const status of [429, 500]) {
      calls = [];
      upstreamStatus = status;
      const res = await suggest(owner.cookie, owner.orgId);
      expect(res.status).toBe(200);
      expect(res.json.data).toEqual({ suggestion: '' });
      expect(calls).toHaveLength(1);
    }
    calls = [];
    upstreamStatus = 200;
    upstreamBody = JSON.stringify({ pad: 'x'.repeat(300_000) });
    const large = await suggest(owner.cookie, owner.orgId);
    expect(large.status).toBe(200);
    expect(large.json.data).toEqual({ suggestion: '' });
    expect(spendCount()).toBe(before);
  });

  test('A5 DTO strict: field asing/prefix>4000/non-string/JSON rusak → 400 generik, 0 hit, 0 spend', async () => {
    const before = spendCount();
    for (const field of [
      'provider', 'providerId', 'model', 'system', 'prompt', 'temperature',
      'maxTokens', 'tools', 'stream', 'platform', 'brandId', 'orgId', 'userId',
    ]) {
      const res = await suggest(owner.cookie, owner.orgId, {
        prefix: 'Kalimat yang sedang diketik panjang', [field]: 'jahat',
      });
      expect(res.status).toBe(400);
      expect(res.json.message).toBe('Data yang dikirim tidak valid. Periksa kembali isian Anda.');
      expect(res.text).not.toContain(field);
    }
    for (const body of [
      { prefix: 'a'.repeat(4001) },
      { prefix: 123 },
      { prefix: '' },
      {},
      '{json-rusak',
    ]) {
      const res = await suggest(owner.cookie, owner.orgId, body);
      expect(res.status).toBe(400);
    }
    expect(calls).toHaveLength(0);
    expect(spendCount()).toBe(before);
  });

  test('A6 batas & prompt: <10 kosong, ekor 800 tanpa head, body whitelist, clip 200, content non-string', async () => {
    const before = spendCount();
    for (const prefix of ['pendek', '   ', 'abc\t']) {
      const res = await suggest(owner.cookie, owner.orgId, { prefix });
      expect(res.status).toBe(200);
      expect(res.json.data).toEqual({ suggestion: '' });
    }
    expect(calls).toHaveLength(0);
    expect(spendCount()).toBe(before);

    const tail = `${TAIL_SENTINEL} ${'e'.repeat(800 - TAIL_SENTINEL.length - 1)}`;
    const head = `${HEAD_SENTINEL} ${'h'.repeat(3200 - HEAD_SENTINEL.length - 1)}`;
    const prefix = head + tail;
    expect(prefix.length).toBe(4000);
    expect(tail.length).toBe(800);
    const res = await suggest(owner.cookie, owner.orgId, { prefix });
    expect(res.status).toBe(200);
    expect(res.json.data.suggestion).toBe(`${COMPLETION_SENTINEL} lanjutan`);
    expect(calls).toHaveLength(1);
    const body = JSON.parse(calls[0].body);
    expect(Object.keys(body).sort()).toEqual(['max_tokens', 'messages', 'model', 'stream']);
    expect(body.max_tokens).toBe(64);
    expect(body.stream).toBe(false);
    expect(body.messages).toHaveLength(2);
    expect(body.messages[0]).toEqual({ role: 'system', content: SYSTEM_PROMPT });
    expect(body.messages[1].role).toBe('user');
    expect(body.messages[1].content).not.toContain(HEAD_SENTINEL);
    expect(body.messages[1].content).toContain(TAIL_SENTINEL);
    expect(body.messages[1].content.length).toBeLessThan(1200);

    upstreamBody = JSON.stringify({ choices: [{ message: { content: `${COMPLETION_SENTINEL} ${'z'.repeat(250)}` } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
    const clipped = await suggest(owner.cookie, owner.orgId);
    expect(clipped.json.data.suggestion.length).toBeLessThanOrEqual(200);

    const beforeBad = spendCount();
    upstreamBody = JSON.stringify({ choices: [{ message: { content: ['bukan', 'string'] } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
    const badContent = await suggest(owner.cookie, owner.orgId);
    expect(badContent.status).toBe(200);
    expect(badContent.json.data).toEqual({ suggestion: '' });
    expect(spendCount()).toBe(beforeBad + 1);
  });

  test('A7 resolusi model: defaults apertus v1 → defaultModel → konstanta 8B; blob diabaikan', async () => {
    const { orgId, cookie } = await setupOrg('ax-model@contoh.id', 'Org Model 4ax');
    db.insert(orgDefaultModels).values({
      id: crypto.randomUUID(), organizationId: orgId, domain: 'ai', category: 'low-reasoning',
      providerId: 'apertus', version: 'v1', model: 'swiss-ai/apertus-70b-instruct',
      settings: { model: 'MODEL_SENTINEL_JAHAT', temperature: 99, baseURL: 'http://127.0.0.1' },
    }).run();
    db.delete(aiOrgProviderConfigs).where(eq(aiOrgProviderConfigs.organizationId, orgId)).run();
    await putConfig(orgId, {
      defaultModel: 'DEFAULT_MODEL_SENTINEL',
      extraConfig: await encryptSecret(JSON.stringify({ model: 'EXTRA_SENTINEL', temperature: 99 }), ENCRYPTION_KEY),
    });
    let res = await suggest(cookie, orgId);
    expect(res.status).toBe(200);
    expect(JSON.parse(calls[calls.length - 1].body).model).toBe('swiss-ai/apertus-70b-instruct');
    expect(calls[calls.length - 1].body).not.toContain('MODEL_SENTINEL_JAHAT');
    expect(calls[calls.length - 1].body).not.toContain('EXTRA_SENTINEL');

    db.update(orgDefaultModels).set({ providerId: 'openai' }).where(eq(orgDefaultModels.organizationId, orgId)).run();
    res = await suggest(cookie, orgId);
    expect(JSON.parse(calls[calls.length - 1].body).model).toBe('DEFAULT_MODEL_SENTINEL');

    db.delete(orgDefaultModels).where(eq(orgDefaultModels.organizationId, orgId)).run();
    db.delete(aiOrgProviderConfigs).where(eq(aiOrgProviderConfigs.organizationId, orgId)).run();
    await putConfig(orgId);
    res = await suggest(cookie, orgId);
    expect(JSON.parse(calls[calls.length - 1].body).model).toBe('swiss-ai/apertus-8b-instruct');
  });

  test('A8 error mapping: semua status/timeout/blocked/parse → 200 kosong tanpa refleksi', async () => {
    const before = spendCount();
    const statuses = [401, 402, 403, 404, 429, 500, 502];
    for (const status of statuses) {
      calls = [];
      upstreamStatus = status;
      upstreamBody = JSON.stringify({
        error: `UPSTREAM_MARKER_${status}`,
        echo: `${TAIL_SENTINEL} ${API_KEY_A}`,
      });
      const { result, lines } = await captureLogs(() => suggest(owner.cookie, owner.orgId));
      expect(result.status).toBe(200);
      expect(result.json.data).toEqual({ suggestion: '' });
      expect(result.text).not.toContain(`UPSTREAM_MARKER_${status}`);
      expect(Object.keys(result.json.data)).toEqual(['suggestion']);
      expect(result.text).not.toContain(API_KEY_A);
      assertWhitelistTelemetry(lines, [API_KEY_A, TAIL_SENTINEL, `UPSTREAM_MARKER_${status}`]);
      expect(lines.some((l) => JSON.parse(l).upstreamStatus === status)).toBe(true);
    }
    calls = [];
    upstreamStatus = 200;
    for (const bad of ['json-tak-valid', 'null', '{}', '{"choices":[]}']) {
      upstreamBody = bad;
      const res = await suggest(owner.cookie, owner.orgId);
      expect(res.status).toBe(200);
      expect(res.json.data).toEqual({ suggestion: '' });
    }
    expect(spendCount()).toBe(before + 4); // non-2xx = 0 baris; 4 respons 2xx tak berbentuk = 4 baris
  });

  test('A9 throttle per-org 60/mnt sinkron pra-egress, berbagi antar user, reset jendela, burst paralel', async () => {
    const { orgId, cookie } = await setupOrg('ax-throttle@contoh.id', 'Org Throttle 4ax');
    const member = await register('ax-throttle-member@contoh.id');
    db.insert(userOrganizations)
      .values({ userId: member.userId, organizationId: orgId, disabled: false })
      .run();
    calls = [];
    for (let i = 0; i < 60; i++) {
      const res = await suggest(i < 30 ? cookie : member.cookie, orgId);
      expect(res.status).toBe(200);
    }
    expect(calls).toHaveLength(60);
    const spent = spendCount(orgId);
    const rejected = await suggest(member.cookie, orgId);
    expect(rejected.status).toBe(200);
    expect(rejected.json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(60);
    expect(spendCount(orgId)).toBe(spent);

    const other = await setupOrg('ax-throttle-other@contoh.id', 'Org Throttle Lain');
    expect((await suggest(other.cookie, other.orgId)).json.data.suggestion).toContain(COMPLETION_SENTINEL);

    clockNow += 60_001;
    expect((await suggest(member.cookie, orgId)).json.data.suggestion).toContain(COMPLETION_SENTINEL);

    calls = [];
    held = new Promise<void>((resolve) => setTimeout(resolve, 25));
    const burst = await Promise.all(Array.from({ length: 20 }, () => suggest(cookie, orgId)));
    held = null;
    expect(calls.length).toBeLessThanOrEqual(59);
    expect(burst.every((r) => r.status === 200)).toBe(true);
  });

  test('A10 caps dua lapis + cabang null-ganda AI-off + race + tanpa kill-switch', async () => {
    const orgCap = await setupOrg('ax-cap-org@contoh.id', 'Org Cap Org');
    setOrgCaps(orgCap.orgId, 10, 50);
    db.insert(aiSpendLogs).values({
      id: crypto.randomUUID(), organizationId: orgCap.orgId, userId: orgCap.userId,
      provider: 'openai', model: 'gpt-4.1', scope: 'utility',
      inputTokens: 0, outputTokens: 0, costUsd: 10, createdAt: new Date(clockNow),
    }).run();
    expect((await suggest(orgCap.cookie, orgCap.orgId)).json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);

    const provCap = await setupOrg('ax-cap-prov@contoh.id', 'Org Cap Provider');
    db.delete(aiOrgProviderConfigs).where(eq(aiOrgProviderConfigs.organizationId, provCap.orgId)).run();
    await putConfig(provCap.orgId, { budgetDailyCap: 0.01, budgetMonthlyCap: 50 });
    db.insert(aiSpendLogs).values({
      id: crypto.randomUUID(), organizationId: provCap.orgId, userId: provCap.userId,
      provider: 'apertus', model: 'swiss-ai/apertus-8b-instruct', scope: 'utility',
      inputTokens: 0, outputTokens: 0, costUsd: 0.01, createdAt: new Date(clockNow),
    }).run();
    expect((await suggest(provCap.cookie, provCap.orgId)).json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);

    const noCap = await setupOrg('ax-cap-null@contoh.id', 'Org Cap Null');
    setOrgCaps(noCap.orgId, null, null);
    db.delete(aiOrgProviderConfigs).where(eq(aiOrgProviderConfigs.organizationId, noCap.orgId)).run();
    await putConfig(noCap.orgId, { budgetDailyCap: null, budgetMonthlyCap: null });
    expect((await suggest(noCap.cookie, noCap.orgId)).json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);
    expect(spendCount(noCap.orgId)).toBe(0);

    const prevKill = process.env.AI_PROVIDER_BUDGET_ENFORCE;
    process.env.AI_PROVIDER_BUDGET_ENFORCE = 'false';
    try {
      const race = await setupOrg('ax-cap-race@contoh.id', 'Org Cap Race');
      setOrgCaps(race.orgId, 0.0065, 1);
      db.delete(aiOrgProviderConfigs).where(eq(aiOrgProviderConfigs.organizationId, race.orgId)).run();
      await putConfig(race.orgId, { budgetDailyCap: 0.0065, budgetMonthlyCap: 1 });
      calls = [];
      held = new Promise<void>((resolve) => setTimeout(resolve, 20));
      const burst = await Promise.all(Array.from({ length: 20 }, () => suggest(race.cookie, race.orgId)));
      held = null;
      const ceiling = 0.0065 + 60 * 0.0001;
      const rows = db.select().from(aiSpendLogs).where(eq(aiSpendLogs.organizationId, race.orgId)).all();
      expect(calls.length).toBeLessThanOrEqual(20);
      expect(burst.every((r) => r.status === 200)).toBe(true);
      expect(rows.reduce((s, r) => s + r.costUsd, 0)).toBeLessThanOrEqual(ceiling);
      expect(calls.length).toBeGreaterThan(0);
      db.insert(aiSpendLogs).values({
        id: crypto.randomUUID(), organizationId: race.orgId, userId: race.userId,
        provider: 'apertus', model: 'swiss-ai/apertus-8b-instruct', scope: 'utility',
        inputTokens: 0, outputTokens: 0, costUsd: 0.0065, createdAt: new Date(clockNow),
      }).run();
      calls = [];
      expect((await suggest(race.cookie, race.orgId)).json.data).toEqual({ suggestion: '' });
      expect(calls).toHaveLength(0);
    } finally {
      if (prevKill === undefined) delete process.env.AI_PROVIDER_BUDGET_ENFORCE;
      else process.env.AI_PROVIDER_BUDGET_ENFORCE = prevKill;
    }
  });

  test('A11 matriks spend + insert gagal + usage invalid', async () => {
    const { orgId, cookie, userId } = await setupOrg('ax-spend@contoh.id', 'Org Spend 4ax');
    const before = spendCount(orgId);
    const ok = await suggest(cookie, orgId);
    expect(ok.json.data.suggestion).toContain(COMPLETION_SENTINEL);
    const rows = db.select().from(aiSpendLogs).where(eq(aiSpendLogs.organizationId, orgId)).all();
    expect(rows.length).toBe(before + 1);
    expect(rows.at(-1)).toMatchObject({
      userId, provider: 'apertus', model: 'swiss-ai/apertus-8b-instruct',
      scope: 'utility', inputTokens: 400, outputTokens: 20,
    });

    upstreamBody = JSON.stringify({
      choices: [{ message: { content: 'x' } }],
      usage: { prompt_tokens: 9e18, completion_tokens: -5 },
    });
    await suggest(cookie, orgId);
    const huge = db.select().from(aiSpendLogs).where(eq(aiSpendLogs.organizationId, orgId)).all().at(-1)!;
    expect(Number.isFinite(huge.costUsd)).toBe(true);
    expect(huge.inputTokens).toBe(1_000_000);
    expect(huge.outputTokens).toBe(0);

    upstreamBody = JSON.stringify({ choices: [{ message: { content: 'x' } }], usage: { prompt_tokens: 'x', completion_tokens: null } });
    await suggest(cookie, orgId);
    const fallback = db.select().from(aiSpendLogs).where(eq(aiSpendLogs.organizationId, orgId)).all().at(-1)!;
    expect(Number.isFinite(fallback.costUsd)).toBe(true);
    expect(fallback.costUsd).toBeGreaterThan(0);

    upstreamBody = null;
    const brokenDb = new Proxy(db, {
      get(target, prop) {
        if (prop === 'insert') return () => { throw new Error('RAHASIA_DB_INSERT_GAGAL'); };
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as LocalDbClient;
    const broken = new AiSuggestService({
      db: brokenDb, encryptionKey: ENCRYPTION_KEY,
      egress: { fetchImpl, resolveImpl: RESOLVE }, clock: () => clockNow,
    });
    const { result, lines } = await captureLogs(() => broken.suggest({
      orgId, userId, prefix: 'Kalimat yang sedang diketik panjang',
    }));
    expect(result.suggestion).toContain(COMPLETION_SENTINEL);
    expect(lines.length).toBe(1);
    expect(JSON.parse(lines[0]).kind).toBe('spend_record_failed');
    expect(lines[0]).not.toContain('RAHASIA_DB_INSERT_GAGAL');
    assertWhitelistTelemetry(lines);
  });

  test('A12 gate auth+org+CSRF tanpa RBAC/billing; zero-grant & super-admin tanpa bypass caps', async () => {
    const noAuth = await app.request('/ai/suggest', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: 'Kalimat yang sedang diketik panjang' }),
    });
    expect(noAuth.status).toBe(401);
    expect(calls).toHaveLength(0);

    const noCsrf = await app.request('/ai/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie, 'X-Org-Id': owner.orgId },
      body: JSON.stringify({ prefix: 'Kalimat yang sedang diketik panjang' }),
    });
    expect(noCsrf.status).toBe(403);

    const { orgId, cookie, userId } = await setupOrg('ax-gate@contoh.id', 'Org Gate 4ax');
    db.update(userOrganizations).set({ disabled: true })
      .where(and(eq(userOrganizations.userId, userId), eq(userOrganizations.organizationId, orgId))).run();
    expect((await suggest(cookie, orgId)).status).toBe(403);
    expect(calls).toHaveLength(0);
    db.update(userOrganizations).set({ disabled: false })
      .where(and(eq(userOrganizations.userId, userId), eq(userOrganizations.organizationId, orgId))).run();

    const noGrant = await register('ax-zero-grant@contoh.id');
    db.insert(userOrganizations)
      .values({ userId: noGrant.userId, organizationId: orgId, roleId: null, disabled: false }).run();
    expect((await suggest(noGrant.cookie, orgId)).status).toBe(200);

    const superAdmin = await register('ax-superadmin@contoh.id');
    db.update(users).set({ isSuperAdmin: true }).where(eq(users.id, superAdmin.userId)).run();
    calls = [];
    expect((await suggest(superAdmin.cookie, orgId)).status).toBe(403);
    expect(calls).toHaveLength(0);

    db.insert(userOrganizations)
      .values({ userId: superAdmin.userId, organizationId: orgId, disabled: false }).run();
    db.insert(aiSpendLogs).values({
      id: crypto.randomUUID(), organizationId: orgId, userId: superAdmin.userId,
      provider: 'apertus', model: 'swiss-ai/apertus-8b-instruct', scope: 'utility',
      inputTokens: 0, outputTokens: 0, costUsd: 10, createdAt: new Date(clockNow),
    }).run();
    expect((await suggest(superAdmin.cookie, orgId)).json.data).toEqual({ suggestion: '' });
    expect(calls).toHaveLength(0);
  });

  test('A13 permukaan lain tetap 404; A14 telemetri whitelist tanpa sentinel', async () => {
    expect((await suggest(owner.cookie, owner.orgId, { prefix: 'Kalimat yang sedang diketik panjang' })).status).toBe(200);
    for (const [method, path, body] of [
      ['POST', '/ai/generate', {}],
      ['GET', '/ai/suggest', undefined],
      ['POST', '/ai/hashtags', {}],
    ] as const) {
      const res = await app.request(path, {
        method,
        headers: { 'Content-Type': 'application/json', ...authHeader(owner.cookie, owner.orgId) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      expect(res.status).toBe(404);
    }
    const { result, lines } = await captureLogs(() => suggest(owner.cookie, owner.orgId));
    expect(result.json.data.suggestion).toContain(COMPLETION_SENTINEL);
    assertWhitelistTelemetry(lines, [COMPLETION_SENTINEL, API_KEY_A, TAIL_SENTINEL]);
    expect(isEncrypted(db.select().from(aiOrgProviderConfigs).where(eq(aiOrgProviderConfigs.organizationId, owner.orgId)).get()!.credentials!)).toBe(true);
  });
});
