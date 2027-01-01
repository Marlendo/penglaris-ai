import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { safeFetch, type ResolveImpl, type SafeFetchError } from './lib/safe-fetch';
import { UNDICI_CONNECT_TIMEOUT_MS, createPinnedLookup } from './lib/undici-transport';
import { getAllowedPrivateCidrs } from './lib/webhook-url';

/**
 * Test integrasi LOCAL (tanpa network eksternal) dengan transport undici npm
 * SUNGGUHAN — `deps.fetchImpl` TIDAK diinjeksi. Memisahkan diri dari unit test
 * tanpa network di safe-fetch.test.ts / safe-fetch-hardening.test.ts.
 * S1a: `connect.lookup` undici aktif → flip DNS ditolak sebelum TCP connect.
 */

let server: ReturnType<typeof Bun.serve>;
let port: number;
let hits = 0;

const allowLocalEnv = { SSRF_ALLOWED_PRIVATE_CIDRS: '127.0.0.1/32' };

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch(req) {
      hits++;
      const path = new URL(req.url).pathname;
      if (path === '/redir') {
        return new Response(null, { status: 302, headers: { location: '/ok' } });
      }
      if (path === '/stream') {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            for (let i = 0; i < 200; i++) controller.enqueue(new Uint8Array(4096).fill(65));
            controller.close();
          },
        });
        return new Response(body, { status: 200 });
      }
      return new Response('DARI_SERVER_LOKAL', { status: 200 });
    },
  });
  port = server.port!;
  getAllowedPrivateCidrs(allowLocalEnv);
});

afterAll(() => server.stop(true));

describe('Phase 4p3 — transport undici DNS-pinning (lokal, nyata)', () => {
  test('resolusi paket npm aktif: lookup connect-time terpanggil; flip publik→privat ditolak, server 0 hit', async () => {
    const before = hits;
    const calls: Array<{ address: string; family: number }> = [];
    // Panggilan ke-1 (checker) publik; panggilan ke-2 (connect undici) privat.
    const flip: ResolveImpl = async (_host, opts) => {
      const address = calls.length === 0 ? '93.184.215.14' : '127.0.0.1';
      calls.push({ address, family: opts.family ?? 4 });
      return [{ address, family: 4 }];
    };

    let err: unknown;
    try {
      await safeFetch(`http://localhost:${port}/x`, { allowLoopbackHttp: true }, {
        resolveImpl: flip,
        env: {},
      });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(Error);
    expect((err as SafeFetchError).name).toBe('SafeFetchError');
    expect((err as SafeFetchError).cause).toBeUndefined();
    expect((err as SafeFetchError).message).not.toMatch(/127\.0\.0\.1|localhost|93\.184/);
    // Terbukti checker + connect lookup keduanya berjalan (bukan shim yang abaikan lookup).
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(hits).toBe(before);
  });

  test('hostname konsisten ke 127.0.0.1 + allowLoopbackHttp + allowlist → 200 isi benar', async () => {
    const before = hits;
    const calls: string[] = [];
    const consistent: ResolveImpl = async () => {
      calls.push('resolve');
      return [{ address: '127.0.0.1', family: 4 }];
    };
    const res = await safeFetch(`http://localhost:${port}/ok`, { allowLoopbackHttp: true }, {
      resolveImpl: consistent,
      env: allowLocalEnv,
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('DARI_SERVER_LOKAL');
    expect(hits).toBe(before + 1);
    expect(calls.length).toBeGreaterThanOrEqual(2); // checker + connect lookup
  });

  test('ipFamily:4 dengan AAAA privat saat connect → ditolak tanpa koneksi baru', async () => {
    const before = hits;
    let calls = 0;
    const familyResolver: ResolveImpl = async () => {
      calls++;
      return calls === 1
        ? [{ address: '93.184.215.14', family: 4 }] // checker lolos
        : [{ address: '::1', family: 6 }]; // saat connect: keluarga salah + privat
    };
    let err: unknown;
    try {
      await safeFetch(`http://localhost:${port}/x`, {
        ipFamily: 4,
        allowLoopbackHttp: true,
      }, { resolveImpl: familyResolver, env: allowLocalEnv });
    } catch (e) {
      err = e;
    }
    expect((err as SafeFetchError)?.name).toBe('SafeFetchError');
    expect(calls).toBeGreaterThanOrEqual(2); // checker + connect lookup
    expect(hits).toBe(before);
  });

  test('body streaming besar (> chunk) utuh — Agent dilepas setelah body selesai', async () => {
    const before = hits;
    const consistent: ResolveImpl = async () => [{ address: '127.0.0.1', family: 4 }];
    const res = await safeFetch(`http://localhost:${port}/stream`, { allowLoopbackHttp: true }, {
      resolveImpl: consistent,
      env: allowLocalEnv,
    });
    expect(res.status).toBe(200);
    const bytes = await res.bytes();
    expect(bytes.byteLength).toBe(819_200);
    expect(hits).toBe(before + 1);
  });

  test('redirect manual tetap tidak diikuti; connectTimeout 10s diport', async () => {
    const before = hits;
    const consistent: ResolveImpl = async () => [{ address: '127.0.0.1', family: 4 }];
    // POST + 302 → S2 tidak mengikuti; undici `redirect:'manual'` tidak auto-follow.
    const res = await safeFetch(`http://localhost:${port}/redir`, {
      method: 'POST',
      allowLoopbackHttp: true,
    }, {
      resolveImpl: consistent,
      env: allowLocalEnv,
    });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/ok');
    expect(hits).toBe(before + 1);

    // createPinnedLookup langsung: alamat terblokir → callback error tanpa network.
    const lookup = createPinnedLookup({ env: {}, resolveImpl: consistent });
    const seen = await new Promise<[string | undefined, unknown]>((resolve) => {
      lookup('localhost', { all: true }, (e, addrs) => resolve([e?.message, addrs]));
    });
    expect(seen[0]).toEqual(expect.any(String));
    expect(seen[1]).toEqual([]);
    expect(UNDICI_CONNECT_TIMEOUT_MS).toBe(10_000);
  });
});
