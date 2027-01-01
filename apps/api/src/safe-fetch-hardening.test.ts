import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_MAX_RESPONSE_BYTES,
  SafeFetchError,
  safeFetch,
  type SafeFetchErrorCode,
  type ResolveImpl,
} from './lib/safe-fetch';
import {
  assertSafePublicHttpsUrl,
  assertSafeUrlShape,
  getAllowedPrivateCidrs,
  isBlockedIp,
  isBlockedIPv6,
} from './lib/webhook-url';

const PUBLIC_IPV4 = '93.184.215.14';
const PUBLIC_IPV6 = '2606:2800:220:1:248:1893:25c8:1946';
const asFetch = (fn: (url: string, init?: RequestInit) => Promise<Response>) =>
  fn as unknown as typeof fetch;
const publicResolve: ResolveImpl = async () => [{ address: PUBLIC_IPV4, family: 4 }];
const okResponse = (body = 'ok', headers: Record<string, string> = {}) =>
  new Response(body, { status: 200, headers });
const redirectResponse = (location: string, status = 302, headers: Record<string, string> = {}) =>
  new Response('redirect body', { status, headers: { location, ...headers } });

function cappedStream(chunks: Uint8Array[], onCancel?: () => void): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
    cancel() {
      onCancel?.();
    },
  });
}

/** S5: setiap rejection generik, tanpa cause, tanpa IP/host/URL. */
function expectGenericSafeFetchError(err: unknown, code: SafeFetchErrorCode): void {
  expect(err).toBeInstanceOf(SafeFetchError);
  const e = err as SafeFetchError;
  expect(e.code).toBe(code);
  expect(e.cause).toBeUndefined();
  expect(e.message).not.toMatch(
    /\d+\.\d+\.\d+\.\d+|169\.254|localhost|docker\.internal|https?:\/\/|[0-9a-f]{0,4}::|provider\.example|dial tcp/,
  );
}

async function expectSafeFetchRejects(
  promise: Promise<unknown>,
  code: SafeFetchErrorCode,
): Promise<void> {
  try {
    await promise;
    throw new Error('harusnya throw');
  } catch (err) {
    expectGenericSafeFetchError(err, code);
  }
}

describe('Phase 4p2 — hardening S2–S6 + P2 terpilih', () => {
  describe('S2 / P1-2 + P2-7 — kebijakan redirect aman', () => {
    test('POST/PUT/PATCH/DELETE tidak mengikuti 301/302/303; 307/308 hanya same-origin', async () => {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        for (const status of [301, 302, 303]) {
          const calls: string[] = [];
          const fetchImpl = asFetch(async (url: string) => {
            calls.push(url);
            return redirectResponse('https://lain.provider.example/hook', status);
          });
          const res = await safeFetch('https://api.provider.example/hook', {
            method,
            body: 'payload-rahasia',
            headers: { 'x-penglaris-signature': 'sig', 'proxy-authorization': 'Basic abc' },
          }, { fetchImpl, resolveImpl: publicResolve, env: {} });
          expect(res.status).toBe(status);
          expect(res.headers.get('location')).toBe('https://lain.provider.example/hook');
          expect(calls).toEqual(['https://api.provider.example/hook']);
        }
      }

      // 307/308 lintas origin juga tidak diikuti untuk POST.
      for (const status of [307, 308]) {
        const calls: string[] = [];
        const res = await safeFetch('https://api.provider.example/hook', {
          method: 'POST', body: 'payload',
        }, {
          fetchImpl: asFetch(async (url: string) => {
            calls.push(url);
            return redirectResponse('https://lain.provider.example/hook', status);
          }),
          resolveImpl: publicResolve,
          env: {},
        });
        expect(res.status).toBe(status);
        expect(calls).toHaveLength(1);
      }

      // 307 same-origin diikuti dengan method + body + header utuh.
      const seen: Array<{ url: string; init?: RequestInit }> = [];
      const res = await safeFetch('https://api.provider.example/hook', {
        method: 'POST',
        body: 'payload-utuh',
        headers: { 'x-penglaris-signature': 'sig', 'content-type': 'application/json' },
      }, {
        fetchImpl: asFetch(async (url: string, init?: RequestInit) => {
          seen.push({ url, init });
          return seen.length === 1
            ? redirectResponse('https://api.provider.example/hook2', 307)
            : okResponse('done');
        }),
        resolveImpl: publicResolve,
        env: {},
      });
      expect(await res.text()).toBe('done');
      expect(seen).toHaveLength(2);
      expect(seen[1].init?.method).toBe('POST');
      expect(seen[1].init?.body).toBe('payload-utuh');
      expect((seen[1].init?.headers as Record<string, string>)['x-penglaris-signature']).toBe('sig');
    });

    test('lintas origin menghapus signature/proxy-authorization/token/secret/content-* dan body', async () => {
      const seen: Array<any> = [];
      const res = await safeFetch('https://api.provider.example/start', {
        method: 'OPTIONS',
        body: 'payload-rahasia',
        headers: {
          accept: 'application/json',
          authorization: 'Bearer secret',
          'proxy-authorization': 'Basic abc',
          'x-penglaris-signature': 'sig',
          'x-custom-token': 'tok',
          'x-webhook-secret': 'sec',
          'content-type': 'application/json',
          'content-length': '15',
        },
      }, {
        fetchImpl: asFetch(async (url: string, init?: RequestInit) => {
          seen.push({ url, init });
          return seen.length === 1
            ? redirectResponse('https://lain.provider.example/next', 302)
            : okResponse('done');
        }),
        resolveImpl: publicResolve,
        env: {},
      });
      expect(await res.text()).toBe('done');
      expect(seen[1].init?.method).toBe('GET');
      expect(seen[1].init?.body).toBeUndefined();
      const headers = seen[1].init?.headers as Record<string, string>;
      expect(headers).toEqual({ accept: 'application/json' });
    });

    test('body respons redirect yang diikuti di-cancel; redirect tanpa location → BLOCKED_URL', async () => {
      let cancelled = false;
      let hops = 0;
      const fetchImpl = asFetch(async () => {
        hops++;
        if (hops === 1) {
          return new Response(cappedStream([new Uint8Array(64), new Uint8Array(64)], () => {
            cancelled = true;
          }), { status: 302, headers: { location: 'https://api.provider.example/next' } });
        }
        return new Response('x', { status: 302 });
      });
      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/start', undefined, {
          fetchImpl,
          resolveImpl: publicResolve,
          env: {},
        }),
        'BLOCKED_URL',
      );
      expect(hops).toBe(2);
      expect(cancelled).toBe(true);
    });
  });

  describe('S3 / P1-4 — parser & cache SSRF_ALLOWED_PRIVATE_CIDRS', () => {
    test('valid → malformed → malformed sama tidak menghidupkan allowlist lama; prefix ketat', () => {
      const valid = { SSRF_ALLOWED_PRIVATE_CIDRS: '10.0.0.0/8' };
      expect(getAllowedPrivateCidrs(valid)).not.toBeNull();
      expect(isBlockedIp('10.1.2.3', valid)).toBe(false);

      const malformed = { SSRF_ALLOWED_PRIVATE_CIDRS: 'bukan-ip/32' };
      expect(() => getAllowedPrivateCidrs(malformed)).toThrow();
      expect(() => getAllowedPrivateCidrs(malformed)).toThrow();
      // Parser konsisten fail-closed: allowlist lama tidak bangkit lagi.
      expect(() => isBlockedIp('10.1.2.3', malformed)).toThrow();
      expect(() => isBlockedIp('10.1.2.3', malformed)).toThrow();

      for (const bad of ['10.0.0.0/', '10.0.0.0/8/extra', '10.0.0.0/33', 'fd00::/129']) {
        expect(() => getAllowedPrivateCidrs({ SSRF_ALLOWED_PRIVATE_CIDRS: bad })).toThrow();
      }
      expect(getAllowedPrivateCidrs(valid)).not.toBeNull();
    });
  });

  describe('S4 / P1-3 + P2-1 — abort di tengah body & deadline DNS', () => {
    test('abort saat stream menunggu → TIMEOUT, bukan 200 terpotong', async () => {
      let triggerAbort: (() => void) | undefined;
      const timeoutSignalFactory = (): AbortSignal => {
        const c = new AbortController();
        triggerAbort = () => c.abort();
        return c.signal;
      };
      const fetchImpl = asFetch(async (_url: string, init?: RequestInit) => {
        const signal = init?.signal;
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('PARTIAL-'));
            signal?.addEventListener('abort', () => controller.close(), { once: true });
          },
        });
        return new Response(body, { status: 200 });
      });

      const pending = safeFetch('https://api.provider.example/slow-drip', undefined, {
        fetchImpl,
        resolveImpl: publicResolve,
        env: {},
        timeoutSignalFactory,
      });
      // Tunggu chunk pertama dibaca oleh readBounded lalu abort.
      await new Promise((r) => queueMicrotask(() => queueMicrotask(r)));
      triggerAbort!();
      await expectSafeFetchRejects(pending, 'TIMEOUT');
    });

    test('resolver menggantung melampaui deadline → TIMEOUT', async () => {
      let triggerAbort: (() => void) | undefined;
      const timeoutSignalFactory = (): AbortSignal => {
        const c = new AbortController();
        triggerAbort = () => c.abort();
        return c.signal;
      };
      const resolveImpl: ResolveImpl = () => new Promise(() => {});
      const fetchImpl = asFetch(async () => okResponse());

      const pending = safeFetch('https://slowdns.provider.example/x', undefined, {
        fetchImpl,
        resolveImpl,
        env: {},
        timeoutSignalFactory,
      });
      await new Promise((r) => queueMicrotask(r));
      triggerAbort!();
      await expectSafeFetchRejects(pending, 'TIMEOUT');
    });

    test('AbortSignal.any nyata: caller signal yang sudah abort → TIMEOUT', async () => {
      const caller = new AbortController();
      caller.abort();
      let called = false;
      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/x', {
          signal: caller.signal,
          timeoutMs: 1_000,
        }, {
          fetchImpl: asFetch(async () => { called = true; return okResponse(); }),
          resolveImpl: publicResolve,
          env: {},
        }),
        'TIMEOUT',
      );
      expect(called).toBe(false);
    });
  });

  describe('S5 / P2-5 — semua jalur error SafeFetchError generik', () => {
    test('setiap kode: cause absen & pesan bebas IP/host/URL', async () => {
      const cases: Array<[string, SafeFetchErrorCode, Parameters<typeof safeFetch>[2]]> = [
        ['https://169.254.169.254/latest', 'BLOCKED_URL', { resolveImpl: publicResolve, env: {} }],
        ['https://api.provider.example/x', 'UPSTREAM_ERROR', {
          resolveImpl: publicResolve,
          env: {},
          fetchImpl: asFetch(async () => {
            throw new Error('dial tcp 169.254.169.254:443: connection refused');
          }),
        }],
        ['https://api.provider.example/x', 'RESPONSE_TOO_LARGE', {
          resolveImpl: publicResolve,
          env: {},
          fetchImpl: asFetch(async () => okResponse('x', { 'content-length': '99999999' })),
        }],
        ['https://api.provider.example/0', 'TOO_MANY_REDIRECTS', {
          resolveImpl: publicResolve,
          env: {},
          fetchImpl: asFetch(async (url: string) =>
            redirectResponse(`https://api.provider.example/${Number(new URL(url).pathname.slice(1)) + 1}`)),
        }],
      ];
      for (const [url, code, deps] of cases) {
        await expectSafeFetchRejects(safeFetch(url, undefined, deps), code);
      }

      // error body reader yang membawa detail jaringan dibungkus UPSTREAM_ERROR generik.
      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/read-err', undefined, {
          resolveImpl: publicResolve,
          env: {},
          fetchImpl: asFetch(async () => new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.error(new Error('socket hangup 10.0.0.1'));
              },
            }),
            { status: 200 },
          )),
        }),
        'UPSTREAM_ERROR',
      );

      // error CIDR malformed dari dalam safeFetch → BLOCKED_URL generik (bukan raw Error).
      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/x', undefined, {
          resolveImpl: publicResolve,
          env: { SSRF_ALLOWED_PRIVATE_CIDRS: '169.254.169.254/8/bad' },
        }),
        'BLOCKED_URL',
      );
    });
  });

  describe('S6 / P1-5 + P2-3 — bentuk host & tabel klasifikasi IP', () => {
    test('host lokal regresi & bentuk URL khusus ditolak (assertSafePublicHttpsUrl)', () => {
      const bad = [
        'https://host.docker.internal:2376/x',
        'https://HOST.DOCKER.INTERNAL/x',
        'https://localhost./x',
        'https://sub.localhost/x',
        'https://localhost/x',
        'https://user%40name@api.provider.example/x',
        'https://api.provider.example:99999/x',
      ];
      for (const url of bad) expect(() => assertSafePublicHttpsUrl(url)).toThrow();
      expect(() => assertSafeUrlShape('https://api.provider.example/x')).not.toThrow();
    });

    test('tabel klasifikasi IPv6 numerik & IPv4 reserved', () => {
      const blockedCases = [
        '::', '::1', '::7f00:1', '::ffff:7f00:1', '::ffff:127.0.0.1',
        'fe80::1', 'febf::1', 'fec0::1', 'fc00::1', 'fd00::1', 'ff02::1',
        '64:ff9b::a9fe:a9fe', '64:ff9b:1::a9fe:a9fe',
        // P2-R1: NAT64 local-use /48 menanam IPv4 di hextet 3–4 (169.254.0.0).
        '64:ff9b:1:a9fe:0:0:102:304',
        '100::1', '2001:db8::1',
      ];
      for (const ip of blockedCases) expect(isBlockedIPv6(ip)).toBe(true);
      // Kontrol positif: /48 dengan IPv4 tertanam publik (93.184.216.34) tidak terblokir.
      expect(isBlockedIPv6('64:ff9b:1:5db8:d822:0:0:0')).toBe(false);
      expect(isBlockedIPv6(PUBLIC_IPV6)).toBe(false);

      const blockedV4 = [
        '0.1.2.3', '10.0.0.1', '100.64.0.1', '127.0.0.1', '169.254.169.254',
        '172.16.0.1', '192.0.0.1', '192.0.2.1', '192.168.1.1', '198.18.0.1',
        '198.51.100.1', '203.0.113.1', '224.0.0.1', '240.0.0.1',
      ];
      for (const ip of blockedV4) expect(isBlockedIp(ip, {})).toBe(true);
      expect(isBlockedIp(PUBLIC_IPV4, {})).toBe(false);
    });
  });

  describe('S8 / P2-8 — penerimaan tambahan', () => {
    test('record campur IPv6 privat, resolver reject/address invalid, ipFamily ditegakkan pada checker', async () => {
      const calls: string[] = [];
      const fetchImpl = asFetch(async (url: string) => { calls.push(url); return okResponse(); });

      const mixedV6: ResolveImpl = async () => [
        { address: PUBLIC_IPV6, family: 6 },
        { address: 'fd00::1', family: 6 },
      ];
      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/x', undefined, {
          fetchImpl, resolveImpl: mixedV6, env: {},
        }),
        'BLOCKED_URL',
      );

      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/x', undefined, {
          fetchImpl,
          resolveImpl: async () => { throw new Error('ENOTFOUND api.provider.example'); },
          env: {},
        }),
        'BLOCKED_URL',
      );

      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/x', undefined, {
          fetchImpl,
          resolveImpl: async () => [{ address: 'alamat-aneh', family: 4 }],
          env: {},
        }),
        'BLOCKED_URL',
      );

      // ipFamily: 4 menolak jawaban AAAA saja / campuran A publik + AAAA privat pada checker.
      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/x', { ipFamily: 4 }, {
          fetchImpl,
          resolveImpl: async () => [{ address: 'fd00::1', family: 6 }],
          env: {},
        }),
        'BLOCKED_URL',
      );
      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/x', { ipFamily: 4 }, {
          fetchImpl,
          resolveImpl: async () => [
            { address: PUBLIC_IPV4, family: 4 },
            { address: 'fd00::1', family: 6 },
          ],
          env: {},
        }),
        'BLOCKED_URL',
      );
      expect(calls).toEqual([]);
    });

    test('cap: satu chunk > cap, tanpa reader → UPSTREAM_ERROR, maxBytes/timeoutMs invalid fallback', async () => {
      let cancelled = false;
      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/x', { maxBytes: 100 }, {
          fetchImpl: asFetch(async () => new Response(
            cappedStream([new Uint8Array(300), new Uint8Array(300)], () => { cancelled = true; }),
          )),
          resolveImpl: publicResolve,
          env: {},
        }),
        'RESPONSE_TOO_LARGE',
      );
      expect(cancelled).toBe(true);

      // P2-2: tanpa getReader() tidak di-buffer tak terbatas.
      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/x', undefined, {
          fetchImpl: asFetch(async () => ({ arrayBuffer: async () => new Uint8Array(10) }) as unknown as Response),
          resolveImpl: publicResolve,
          env: {},
        }),
        'UPSTREAM_ERROR',
      );

      // P2-4: NaN / negatif jangan mematikan cap atau melempar TypeError mentah.
      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/x', { maxBytes: Number.NaN }, {
          fetchImpl: asFetch(async () => okResponse('x', {
            'content-length': String(DEFAULT_MAX_RESPONSE_BYTES + 1),
          })),
          resolveImpl: publicResolve,
          env: {},
        }),
        'RESPONSE_TOO_LARGE',
      );
      let seenSignal: AbortSignal | null | undefined;
      await safeFetch('https://api.provider.example/x', { timeoutMs: -1 }, {
        fetchImpl: asFetch(async (_url, init) => { seenSignal = init?.signal; return okResponse(); }),
        resolveImpl: publicResolve,
        env: {},
      });
      expect(seenSignal?.aborted).toBe(false);
    });

    test('respons 204 / empty-body tidak error; CL tak numerik tetap kena cap streaming', async () => {
      const res = await safeFetch('https://api.provider.example/x', undefined, {
        fetchImpl: asFetch(async () => new Response(null, { status: 204 })),
        resolveImpl: publicResolve,
        env: {},
      });
      expect(res.status).toBe(204);

      const fakeCl = new Response(cappedStream([new Uint8Array(300), new Uint8Array(300)]), {
        status: 200,
        headers: { 'content-length': 'not-a-number' },
      });
      await expectSafeFetchRejects(
        safeFetch('https://api.provider.example/x', { maxBytes: 100 }, {
          fetchImpl: asFetch(async () => fakeCl),
          resolveImpl: publicResolve,
          env: {},
        }),
        'RESPONSE_TOO_LARGE',
      );
    });
  });
});
