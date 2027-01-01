import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { safeFetch, SafeFetchError, type ResolveImpl } from './lib/safe-fetch';
import {
  applyMigrations, createLocalDb, files, integrations, orgProviderConfigurations,
  posts, seedRbacCatalog, subscriptions, type LocalDbClient,
} from '@penglaris/db';
import { createApp } from './app';
import { encryptSecret } from './lib/encryption';
import {
  TUMBLR_MAX_ALT_CHARS,
  TUMBLR_MAX_CAPTION_CHARS,
  TUMBLR_MEDIA_FIELD,
  TUMBLR_PHOTO_MAX_BYTES,
  encodeTumblrMediaField,
  tumblrMultipartTimeoutMs,
} from './lib/tumblr-media';
import { TUMBLR_TOKEN_URL } from './lib/tumblr-oauth';
import { buildTumblrMultipart, buildTumblrNpfPayload, tumblrMultipartFetch } from './lib/tumblr-egress';
import { ChannelCredentialsService } from './services/channel-credentials-service';
import { FileService } from './services/file-service';
import { JobRunner } from './services/job-runner';
import { NotificationService } from './services/notification-service';
import { TumblrPublisher } from './services/tumblr-publisher';

const JWT_SECRET = 'pm0001-phase4ak-test-jwt-secret-at-least-32-chars-long';
const ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
const RESOLVE: ResolveImpl = async () => [{ address: '93.184.215.14', family: 4 }];
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 42, 43]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 9, 8]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 7]);
const TEXT = new TextEncoder().encode('ini bukan foto, tapi ditandai image/png');


interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Uint8Array | string;
}
const calls: Call[] = [];
let publishStatus = 200;
let publishResponse: any = { response: { id_string: '987654321' } };
let publishRedirect: string | undefined;
let tokenOverride: any = null;
const timeouts: number[] = [];

const fetchImpl = (async (input: any, init?: any) => {
  const url = String(input);
  const method = String(init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
  const raw = init?.body instanceof Uint8Array
    ? init.body
    : typeof init?.body === 'string' ? new TextEncoder().encode(init.body) : new Uint8Array();
  calls.push({ url, method, headers, body: init?.body instanceof Uint8Array ? raw : String(init?.body ?? '') });
  if (url === TUMBLR_TOKEN_URL) {
    return new Response(JSON.stringify(tokenOverride ?? {
      access_token: 'new-token-4ak', refresh_token: 'new-refresh-4ak', expires_in: 3600,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (/^https:\/\/api\.tumblr\.com\/v2\/blog\/[a-z0-9-]+\/posts$/.test(url)) {
    if (publishRedirect) {
      return new Response('{}', { status: publishStatus, headers: { Location: publishRedirect } });
    }
    if (publishStatus !== 200) return new Response('{}', { status: publishStatus });
    return new Response(JSON.stringify(publishResponse), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response('{}', { status: 404 });
}) as unknown as typeof fetch;

const MEDIA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pm0001-4ak-'));
let local: ReturnType<typeof createLocalDb>;
let db: LocalDbClient;
let app: ReturnType<typeof createApp>;
let fileService: FileService;
let publisher: TumblrPublisher;
let runner: JobRunner;
let orgA: string;
let orgB: string;
let integrationId: string;
let pngId: string;
let jpegId: string;
let gifId: string;
let pngBytes: Uint8Array;
let pngAltId: string;

function cookiesFrom(res: Response): string {
  return res.headers.getSetCookie()
    .map((e) => e.split(';')[0]).filter((p) => !/=$/.test(p)).join('; ');
}
function csrfFromCookie(cookie: string): string {
  return decodeURIComponent(cookie.split('; ').find((p) => p.startsWith('csrf_token='))!.slice('csrf_token='.length));
}
function accessFromCookie(cookie: string): string {
  return decodeURIComponent(cookie.split('; ').find((p) => p.startsWith('auth='))!.slice('auth='.length));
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
function auth(user: { cookie: string }, orgId: string) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${accessFromCookie(user.cookie)}`,
    'X-Org-Id': orgId,
  };
}
function insertPost(extra: Record<string, unknown> = {}) {
  const id = `post-4ak-${Math.random().toString(36).slice(2, 12)}`;
  db.insert(posts).values({
    id, organizationId: orgA, integrationId,
    content: 'Foto dari pilot Tumblr', publishDate: new Date(Date.now() - 1000),
    state: 'QUEUE', group: 'g-4ak', ...extra,
  } as any).run();
  expect(runner.claimDuePost(id, orgA)).toBe(true);
  return id;
}
function postRow(id: string) { return db.select().from(posts).where(eq(posts.id, id)).get()!; }
function publishCalls() { return calls.filter((c) => /\/posts$/.test(c.url)); }
function multipartBoundary(contentType: string): string {
  return contentType.match(/boundary=([^\s;]+)/)?.[1] ?? '';
}
function parseMultipartPart(body: Uint8Array | string, boundary: string, field: string): { raw: Uint8Array; contentType: string } | null {
  const buf = typeof body === 'string' ? Buffer.from(body, 'latin1') : Buffer.from(body);
  const text = buf.toString('latin1');
  const sep = `\r\n--${boundary}`;
  for (const chunk of text.split(sep)) {
    if (!chunk.includes(`name="${field}"`)) continue;
    const split = chunk.indexOf('\r\n\r\n');
    if (split < 0) continue;
    const headers = chunk.slice(0, split);
    let content = chunk.slice(split + 4);
    if (content.endsWith('\r\n')) content = content.slice(0, -2);
    return {
      raw: new Uint8Array(Buffer.from(content, 'latin1')),
      contentType: headers.match(/Content-Type:\s*([^\r\n]+)/i)?.[1] ?? '',
    };
  }
  return null;
}

let ownerA: { cookie: string; userId: string };
let ownerB: { cookie: string; userId: string };

beforeAll(async () => {
  process.env.MEDIA_STORAGE_DIR = MEDIA_DIR;
  process.env.ENCRYPTION_KEY = ENCRYPTION_KEY;
  process.env.PUBLIC_BASE_URL = 'https://app.contoh.id';
  local = createLocalDb();
  db = local.db;
  applyMigrations(local.sqlite);
  seedRbacCatalog(db);
  fileService = new FileService(db);
  const egress = {
    env: { ...process.env }, fetchImpl, resolveImpl: RESOLVE,
    timeoutSignalFactory: (ms: number) => { timeouts.push(ms); return AbortSignal.timeout(ms); },
  };
  publisher = new TumblrPublisher({ db, encryptionKey: ENCRYPTION_KEY, fileService, ...egress });
  runner = new JobRunner({
    db, enabled: false, publisher,
    notificationService: new NotificationService(db),
    credentialsService: new ChannelCredentialsService(db, ENCRYPTION_KEY),
  });
  app = createApp({ db, jwtSecret: JWT_SECRET, encryptionKey: ENCRYPTION_KEY });

  ownerA = await register('media-owner-a@contoh.id');
  ownerB = await register('media-owner-b@contoh.id');
  orgA = await createOrg(ownerA.cookie, 'Org Media A');
  orgB = await createOrg(ownerB.cookie, 'Org Media B');
  db.insert(subscriptions)
    .values({ id: 'sub-4ak-a', organizationId: orgA, subscriptionTier: 'PRO', totalChannels: 10 })
    .run();
  const configId = db.insert(orgProviderConfigurations).values({
    organizationId: orgA, identifier: 'tumblr', name: 'App Tumblr Media', enabled: true,
    clientId: await encryptSecret('client-4ak', ENCRYPTION_KEY),
    clientSecret: await encryptSecret('secret-4ak', ENCRYPTION_KEY),
    redirectUri: 'https://app.contoh.id/integrations/social/tumblr',
  }).returning({ id: orgProviderConfigurations.id }).get().id;
  integrationId = db.insert(integrations).values({
    id: 'int-4ak', organizationId: orgA, internalId: 'blog-foto', name: 'Blog Foto',
    providerIdentifier: 'tumblr', type: 'social',
    token: await encryptSecret('token-4ak', ENCRYPTION_KEY),
    refreshToken: await encryptSecret('refresh-4ak', ENCRYPTION_KEY),
    providerConfigId: configId,
  }).returning({ id: integrations.id }).get().id;

  pngBytes = PNG;
  pngId = (await fileService.upload(orgA, { name: 'foto.png', mimeType: 'image/png', bytes: PNG })).id;
  pngAltId = (await fileService.upload(orgA, { name: 'alt.png', mimeType: 'image/png', bytes: PNG })).id;
  jpegId = (await fileService.upload(orgA, { name: 'foto.jpg', mimeType: 'image/jpeg', bytes: JPEG })).id;
  gifId = (await fileService.upload(orgA, { name: 'foto.gif', mimeType: 'image/gif', bytes: GIF })).id;
});

afterAll(() => {
  local.close();
  fs.rmSync(MEDIA_DIR, { recursive: true, force: true });
  delete process.env.MEDIA_STORAGE_DIR;
});

describe('Phase 4ak — milestone media Tumblr foto (M1–M8)', () => {
  test('M1/M4/M6: writer attach kanonik + foto PNG valid → PUBLISHED dengan multipart byte-per-byte, alt & releaseURL', async () => {
    calls.length = 0;
    timeouts.length = 0;
    const image = encodeTumblrMediaField(pngId, 'Gunung di pagi hari');
    const created = await app.request('/posts', {
      method: 'POST', headers: auth(ownerA, orgA),
      body: JSON.stringify({
        content: 'Foto pertamaku', publishDate: new Date(Date.now() + 60_000).toISOString(),
        integrationId, image,
      }),
    });
    expect(created.status).toBe(201);
    const createdBody = await created.json();
    expect(createdBody.data).not.toHaveProperty('image');
    expect(createdBody.data).not.toHaveProperty('path');
    const postId = createdBody.data.post.id as string;
    db.update(posts).set({ state: 'QUEUE', publishDate: new Date(Date.now() - 1000) }).where(eq(posts.id, postId)).run();
    expect(runner.claimDuePost(postId, orgA)).toBe(true);
    expect(await runner.processClaimed(postRow(postId))).toBe('published');
    expect(postRow(postId)).toMatchObject({
      state: 'PUBLISHED', releaseURL: 'https://blog-foto.tumblr.com/post/987654321', releaseId: '987654321',
    });
    expect(publishCalls()).toHaveLength(1);
    const call = publishCalls()[0];
    expect(call.url).toBe('https://api.tumblr.com/v2/blog/blog-foto/posts');
    expect(call.headers.authorization).toBe('Bearer token-4ak');
    const boundary = multipartBoundary(call.headers['content-type']);
    expect(boundary).toBeTruthy();
    expect(parseMultipartPart(call.body, boundary, TUMBLR_MEDIA_FIELD)?.raw).toEqual(pngBytes);
    expect(parseMultipartPart(call.body, boundary, TUMBLR_MEDIA_FIELD)?.contentType).toBe('image/png');
    const json = JSON.parse(Buffer.from(parseMultipartPart(call.body, boundary, 'json')!.raw).toString());
    expect(json).toEqual({
      content: [
        { type: 'text', text: 'Foto pertamaku' },
        { type: 'image', media: [{ type: 'image/png', identifier: TUMBLR_MEDIA_FIELD }], alt_text: 'Gunung di pagi hari' },
      ],
      state: 'published',
    });
    // M3: timeout proporsional eksplisit (>30 dtk, bukan default 10 dtk).
    expect(timeouts[timeouts.length - 1]).toBe(tumblrMultipartTimeoutMs(PNG.length));
    expect(timeouts[timeouts.length - 1]).toBeGreaterThanOrEqual(30_000);
    expect(timeouts[timeouts.length - 1]).toBeLessThanOrEqual(300_000);
  });

  test('M1: fileId lintas org / soft-deleted / format non-kanonik / multi-foto → ERROR dengan 0 egress', async () => {
    const foreignId = (await fileService.upload(orgB, { name: 'b.png', mimeType: 'image/png', bytes: PNG })).id;
    const deletedId = (await fileService.upload(orgA, { name: 'del.png', mimeType: 'image/png', bytes: PNG })).id;
    db.update(files).set({ deletedAt: new Date() }).where(eq(files.id, deletedId)).run();
    const badValues = [
      JSON.stringify([foreignId]),
      JSON.stringify([deletedId]),
      'https://evil.example/gamba.png',
      'orgA/foto.png',
      JSON.stringify([{ id: pngId, path: 'orgA/foto.png' }]),
      JSON.stringify([{ id: pngId, url: 'https://evil.example' }]),
      '{rusak',
      JSON.stringify([pngId, jpegId]),
      JSON.stringify([pngId, pngId]),
      JSON.stringify([{ id: 'id/../../evil' }]),
      'null',
    ];
    calls.length = 0;
    for (const image of badValues) {
      const id = insertPost({ image });
      expect(await runner.processClaimed(postRow(id))).toBe('failed');
      expect(postRow(id).state).toBe('ERROR');
    }
    expect(calls).toHaveLength(0);

    // Writer attach menolak format buruk & file lintas org (400).
    const attachBad = await app.request('/posts', {
      method: 'POST', headers: auth(ownerA, orgA),
      body: JSON.stringify({
        content: 'x', publishDate: new Date(Date.now() + 60_000).toISOString(),
        integrationId, image: JSON.stringify([foreignId]),
      }),
    });
    expect(attachBad.status).toBe(400);
    const attachNonCanonical = await app.request('/posts', {
      method: 'POST', headers: auth(ownerA, orgA),
      body: JSON.stringify({
        content: 'x', publishDate: new Date(Date.now() + 60_000).toISOString(),
        integrationId, image: 'https://evil.example/x.png',
      }),
    });
    expect(attachNonCanonical.status).toBe(400);
  });

  test('M2: sniffing segitiga menolak label palsu; JPEG/PNG/GIF valid lolos', async () => {
    const filesTable = files;
    const mislabeledPng = (await fileService.upload(orgA, { name: 'mis.png', mimeType: 'image/jpeg', bytes: PNG })).id;
    const textAsPng = (await fileService.upload(orgA, { name: 'teks.png', mimeType: 'image/png', bytes: TEXT })).id;
    // mislabeledPng: baris & metadata mengklaim image/jpeg, bytes adalah PNG → segitiga gagal.
    calls.length = 0;
    for (const id of [mislabeledPng, textAsPng]) {
      const post = insertPost({ image: JSON.stringify([id]) });
      expect(await runner.processClaimed(postRow(post))).toBe('failed');
      expect(postRow(post).state).toBe('ERROR');
    }
    expect(calls).toHaveLength(0);

    for (const id of [jpegId, gifId, pngAltId]) {
      calls.length = 0;
      const post = insertPost({ image: JSON.stringify([id]), content: '' });
      expect(await runner.processClaimed(postRow(post))).toBe('published');
      expect(publishCalls()).toHaveLength(1);
      const boundary = multipartBoundary(publishCalls()[0].headers['content-type']);
      const json = JSON.parse(Buffer.from(parseMultipartPart(publishCalls()[0].body, boundary, 'json')!.raw).toString());
      expect(json.content.every((b: any) => b.type !== 'text')).toBe(true);
      expect(json.content[0].media[0].type).toMatch(/^image\/(jpeg|gif|png)$/);
    }
  });

  test('M3: >plafon ditolak pre-read; drift fileSize↔bytes ditolak', async () => {
    const filesTable = files;
    const hugeId = (await fileService.upload(orgA, { name: 'huge.png', mimeType: 'image/png', bytes: PNG })).id;
    db.update(filesTable).set({ fileSize: TUMBLR_PHOTO_MAX_BYTES + 1 }).where(eq(filesTable.id, hugeId)).run();
    const driftId = (await fileService.upload(orgA, { name: 'drift.png', mimeType: 'image/png', bytes: PNG })).id;
    db.update(filesTable).set({ fileSize: PNG.length + 7 }).where(eq(filesTable.id, driftId)).run();
    calls.length = 0;
    for (const id of [hugeId, driftId]) {
      const post = insertPost({ image: JSON.stringify([id]) });
      expect(await runner.processClaimed(postRow(post))).toBe('failed');
      expect(postRow(post).state).toBe('ERROR');
    }
    expect(calls).toHaveLength(0);
  });

  test('M4 (tanpa fetchImpl): multipart terpin utuh, flip DNS → BLOCKED 0 hit, no-follow 307', async () => {
    const received: Array<{ url: string; body: Uint8Array; auth?: string; contentType?: string }> = [];
    let hits = 0;
    const server: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: async (req): Promise<Response> => {
        hits++;
        const url = new URL(req.url);
        received.push({
          url: req.url, body: new Uint8Array(await req.arrayBuffer()),
          auth: req.headers.get('authorization') ?? undefined,
          contentType: req.headers.get('content-type') ?? undefined,
        });
        if (url.pathname === '/redirect') {
          return new Response('{}', { status: 307, headers: { Location: `http://localhost:${server.port}/second` } });
        }
        return new Response('{"response":{"id_string":"555"}}', { status: 200 });
      },
    });
    const prevCidrs = process.env.SSRF_ALLOWED_PRIVATE_CIDRS;
    process.env.SSRF_ALLOWED_PRIVATE_CIDRS = '127.0.0.1/32';
    const env = { SSRF_ALLOWED_PRIVATE_CIDRS: '127.0.0.1/32' };
    const multipart = buildTumblrMultipart({
      bytes: PNG, mimeType: 'image/png',
      payload: buildTumblrNpfPayload({ caption: 'Tes terpin', photo: { mimeType: 'image/png', identifier: TUMBLR_MEDIA_FIELD } }),
    });
    const init = {
      method: 'POST',
      headers: { Authorization: 'Bearer token-loopback-4ak', 'Content-Type': multipart.contentType },
      body: multipart.body as unknown as BodyInit,
      timeoutMs: tumblrMultipartTimeoutMs(PNG.length),
      maxBytes: 2 * 1024 * 1024,
      allowLoopbackHttp: true,
      followRedirects: false,
    };
    try {
      const checks: string[] = [];
      const consistent: ResolveImpl = async () => { checks.push('resolve'); return [{ address: '127.0.0.1', family: 4 }]; };
      const ok = await safeFetch(`http://localhost:${server.port}/posts`, init, { resolveImpl: consistent, env });
      expect(ok.status).toBe(200);
      expect(hits).toBe(1);
      expect(checks.length).toBeGreaterThanOrEqual(2);
      expect(received[0].auth).toBe('Bearer token-loopback-4ak');
      const boundary = multipartBoundary(received[0].contentType!);
      expect(parseMultipartPart(received[0].body, boundary, TUMBLR_MEDIA_FIELD)?.raw).toEqual(PNG);
      expect(JSON.parse(Buffer.from(parseMultipartPart(received[0].body, boundary, 'json')!.raw).toString()).state).toBe('published');

      // Flip DNS checker publik → connect privat: BLOCKED, server 0 hit tambahan.
      let flipCalls = 0;
      const flip: ResolveImpl = async () => {
        flipCalls++;
        return [{ address: flipCalls === 1 ? '93.184.215.14' : '127.0.0.1', family: 4 }];
      };
      let blockedErr: unknown;
      try {
        await safeFetch(`http://localhost:${server.port}/posts`, init, { resolveImpl: flip, env: {} });
      } catch (e) { blockedErr = e; }
      expect(blockedErr).toBeInstanceOf(SafeFetchError);
      expect((blockedErr as SafeFetchError).cause).toBeUndefined();
      expect(hits).toBe(1);
      expect(flipCalls).toBeGreaterThanOrEqual(2);

      // M8: 307 no-follow → 1 leg, leg kedua 0 hit; default library tetap mengikuti (regresi opt-in).
      const noFollow = await safeFetch(`http://localhost:${server.port}/redirect`, init, { resolveImpl: consistent, env });
      expect(noFollow.status).toBe(307);
      expect(hits).toBe(2);
      expect(received.some((r) => r.url.endsWith('/second'))).toBe(false);
      const defaultFollow = await safeFetch(`http://localhost:${server.port}/redirect`,
        { ...init, followRedirects: undefined }, { resolveImpl: consistent, env });
      expect(defaultFollow.status).toBe(200);
      expect(hits).toBe(4);
      expect(received.some((r) => r.url.endsWith('/second'))).toBe(true);

    } finally {
      server.stop(true);
      if (prevCidrs === undefined) delete process.env.SSRF_ALLOWED_PRIVATE_CIDRS;
      else process.env.SSRF_ALLOWED_PRIVATE_CIDRS = prevCidrs;
    }
  });

  test('M6/M7/M8: payload whitelist, kegagalan jujur, 3xx no-follow, refresh-401 body dibangun ulang', async () => {
    calls.length = 0;
    const overCaption = insertPost({ content: 'x'.repeat(TUMBLR_MAX_CAPTION_CHARS + 1), image: JSON.stringify([pngId]) });
    expect(await runner.processClaimed(postRow(overCaption))).toBe('failed');
    const badAlt = insertPost({ image: JSON.stringify([{ id: pngId, alt: 'a'.repeat(TUMBLR_MAX_ALT_CHARS + 1) }]) });
    expect(await runner.processClaimed(postRow(badAlt))).toBe('failed');
    const settingsMedia = insertPost({ image: JSON.stringify([pngId]), settings: JSON.stringify({ media: [{ path: 'x' }] }) });
    expect(await runner.processClaimed(postRow(settingsMedia))).toBe('failed');
    expect(calls).toHaveLength(0);

    publishResponse = {};
    const noId = insertPost({ image: JSON.stringify([pngId]) });
    expect(await runner.processClaimed(postRow(noId))).toBe('failed');
    expect(postRow(noId)).toMatchObject({ state: 'ERROR', releaseURL: null, releaseId: null });
    publishResponse = { response: { id_string: '987654321' } };

    calls.length = 0;
    publishStatus = 500;
    const failed = insertPost({ image: JSON.stringify([pngId]) });
    expect(await runner.processClaimed(postRow(failed))).toBe('failed');
    expect(publishCalls()).toHaveLength(1); // tanpa retry otomatis
    publishStatus = 200;

    for (const status of [301, 302, 303, 307, 308]) {
      calls.length = 0;
      publishStatus = status;
      publishRedirect = 'https://api.tumblr.com/v2/blog/second/posts';
      const redir = insertPost({ image: JSON.stringify([pngId]) });
      expect(await runner.processClaimed(postRow(redir))).toBe('failed');
      expect(publishCalls()).toHaveLength(1); // leg kedua tidak pernah menerima request
    }
    publishStatus = 200;
    publishRedirect = undefined;

    // Refresh-401 lalu sukses: dua publish call dengan media-0 byte-identik & token baru hanya di header.
    calls.length = 0;
    const beforeAuth = 'Bearer token-4ak';
    const firstAttempt = (async (input: any, init?: any) => {
      const url = String(input);
      const auth = new Headers(init?.headers).get('Authorization');
      if (/^https:\/\/api\.tumblr\.com\/v2\/blog\/[a-z0-9-]+\/posts$/.test(url) && auth === beforeAuth) {
        calls.push({ url, method: 'POST', headers: { authorization: auth }, body: init?.body });
        return new Response('{}', { status: 401 });
      }
      return fetchImpl(input, init);
    }) as unknown as typeof fetch;
    const refreshPublisher = new TumblrPublisher({
      db, encryptionKey: ENCRYPTION_KEY, fileService,
      env: { ...process.env }, resolveImpl: RESOLVE, fetchImpl: firstAttempt,
    });
    const refreshRunner = new JobRunner({ db, enabled: false, publisher: refreshPublisher });
    const refreshed = insertPost({ image: JSON.stringify([pngId]), content: 'Setelah refresh' });
    expect(await refreshRunner.processClaimed(postRow(refreshed))).toBe('published');
    expect(publishCalls()).toHaveLength(2);
    expect(calls.filter((c) => c.url === TUMBLR_TOKEN_URL)).toHaveLength(1);
    const boundary1 = Buffer.from(publishCalls()[0].body as Uint8Array).toString('latin1').match(/^--([^\r\n]+)/)?.[1] ?? '';
    const boundary2 = Buffer.from(publishCalls()[1].body as Uint8Array).toString('latin1').match(/^--([^\r\n]+)/)?.[1] ?? '';
    expect(parseMultipartPart(publishCalls()[0].body, boundary1, TUMBLR_MEDIA_FIELD)?.raw).toEqual(PNG);
    expect(parseMultipartPart(publishCalls()[1].body, boundary2, TUMBLR_MEDIA_FIELD)?.raw).toEqual(PNG);
    expect(publishCalls()[1].headers.authorization).toBe('Bearer new-token-4ak');
  });

  test('M8: tangkapan log bersih dari token, client_secret, dan snippet bytes foto', async () => {
    calls.length = 0;
    publishStatus = 500;
    const captured: string[] = [];
    const original = console.error;
    console.error = (...args: any[]) => { captured.push(args.join(' ')); };
    try {
      const post = insertPost({ image: JSON.stringify([pngId]) });
      expect(await runner.processClaimed(postRow(post))).toBe('failed');
    } finally {
      console.error = original;
      publishStatus = 200;
    }
    const joined = captured.join('\n');
    const pngHex = Array.from(PNG).map((b) => b.toString(16).padStart(2, '0')).join('');
    for (const secret of ['token-4ak', 'secret-4ak', 'refresh-4ak', pngHex, TUMBLR_TOKEN_URL]) {
      expect(joined).not.toContain(secret);
    }
  });
});
