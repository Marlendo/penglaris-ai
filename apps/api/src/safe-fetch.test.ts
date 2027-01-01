import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_OUTBOUND_TIMEOUT_MS,
  DEFAULT_WEBHOOK_TIMEOUT_MS,
  MAX_REDIRECTS,
  SafeFetchError,
  outboundTimeoutMs,
  safeFetch,
  webhookTimeoutMs,
  type ResolveImpl,
} from './lib/safe-fetch';

const PUBLIC_IPV4 = '93.184.215.14';
const PUBLIC_IPV6 = '2606:2800:220:1:248:1893:25c8:1946';

function okResponse(body = 'ok', headers: Record<string, string> = {}): Response {
  return new Response(body, { status: 200, headers });
}

function redirectResponse(location: string): Response {
  return new Response(null, { status: 302, headers: { location } });
}

function streamResponse(chunks: Uint8Array[], headers: Record<string, string> = {}): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers });
}

const publicResolve: ResolveImpl = async () => [{ address: PUBLIC_IPV4, family: 4 }];

describe('safeFetch (Bun port, semua fetch/DNS terinjeksi, tanpa network)', () => {
  test('literal IP privat/loopback/link-local/metadata ditolak tanpa memanggil fetch', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      return okResponse();
    }) as unknown as typeof fetch;
    const urls = [
      'https://127.0.0.1/admin',
      'https://10.0.0.1/',
      'https://169.254.169.254/latest/meta-data/',
      'https://192.168.1.1/',
      'https://172.16.0.1/',
      'https://[::1]/',
      'https://[fe80::1]/',
      'https://[::ffff:127.0.0.1]/',
    ];
    for (const url of urls) {
      let err: unknown;
      try {
        await safeFetch(url, undefined, { fetchImpl, resolveImpl: publicResolve, env: {} });
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(SafeFetchError);
      expect((err as SafeFetchError).code).toBe('BLOCKED_URL');
      // Pesan tidak membocorkan IP/host internal.
      expect((err as SafeFetchError).message).not.toMatch(/\d+\.\d+\.\d+\.\d+|meta-data|localhost|::1/);
    }
    expect(calls).toEqual([]);
  });

  test('hostname ter-resolve privat (termasuk campuran publik+privat) ditolak; publik lolos', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      return okResponse('siap');
    }) as unknown as typeof fetch;

    const resolveImpl: ResolveImpl = async (host) =>
      host === 'mixed.example'
        ? [{ address: PUBLIC_IPV4, family: 4 }, { address: '10.0.0.5', family: 4 }]
        : host === 'local.example'
          ? [{ address: '127.0.0.1', family: 4 }]
          : host === 'empty.example'
            ? []
            : [{ address: PUBLIC_IPV4, family: 4 }];

    for (const host of ['local.example', 'mixed.example', 'empty.example']) {
      await expect(
        safeFetch(`https://${host}/x`, undefined, { fetchImpl, resolveImpl, env: {} }),
      ).rejects.toMatchObject({ code: 'BLOCKED_URL' });
    }
    expect(calls).toEqual([]);

    const res = await safeFetch('https://api.provider.example/x', undefined, {
      fetchImpl,
      resolveImpl,
      env: {},
    });
    expect(await res.text()).toBe('siap');
    expect(calls).toEqual(['https://api.provider.example/x']);
  });

  test('redirect ke URL privat/re-resolve privat ditolak di hop berikutnya', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      if (url.endsWith('/start')) return redirectResponse('https://169.254.169.254/latest/meta-data');
      return okResponse('tidak-should');
    }) as unknown as typeof fetch;

    await expect(
      safeFetch('https://api.provider.example/start', undefined, {
        fetchImpl,
        resolveImpl: publicResolve,
        env: {},
      }),
    ).rejects.toMatchObject({ code: 'BLOCKED_URL' });
    expect(calls).toEqual(['https://api.provider.example/start']);

    // Redirect hostname yang DNS-nya berubah ke privat juga ditolak.
    const calls2: string[] = [];
    const fetchImpl2 = (async (url: string) => {
      calls2.push(url);
      if (url.endsWith('/start')) return redirectResponse('https://cdn.provider.example/file');
      return okResponse();
    }) as unknown as typeof fetch;
    const resolveImpl2: ResolveImpl = async (host) =>
      host === 'cdn.provider.example'
        ? [{ address: '10.1.2.3', family: 4 }]
        : [{ address: PUBLIC_IPV4, family: 4 }];
    await expect(
      safeFetch('https://api.provider.example/start', undefined, {
        fetchImpl: fetchImpl2,
        resolveImpl: resolveImpl2,
        env: {},
      }),
    ).rejects.toMatchObject({ code: 'BLOCKED_URL' });
    expect(calls2).toEqual(['https://api.provider.example/start']);
  });

  test('redirect berantai melebihi batas ditolak (MAX_REDIRECTS = 5)', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      const n = Number(new URL(url).pathname.slice(1));
      return redirectResponse(`https://api.provider.example/${n + 1}`);
    }) as unknown as typeof fetch;

    await expect(
      safeFetch('https://api.provider.example/0', undefined, {
        fetchImpl,
        resolveImpl: publicResolve,
        env: {},
      }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_REDIRECTS' });
    expect(calls).toHaveLength(MAX_REDIRECTS + 1);
  });

  test('respons streaming raksasa dihentikan pada cap; content-length berlebih ditolak', async () => {
    let cancelled = false;
    const bigStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(600));
        controller.enqueue(new Uint8Array(600));
        controller.enqueue(new Uint8Array(600));
        controller.close();
      },
      cancel() {
        cancelled = true;
      },
    });
    const fetchImpl = (async () => new Response(bigStream, { status: 200 })) as unknown as typeof fetch;
    await expect(
      safeFetch('https://api.provider.example/big', { maxBytes: 1000 }, {
        fetchImpl,
        resolveImpl: publicResolve,
        env: {},
      }),
    ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
    expect(cancelled).toBe(true);

    const precheck = (async () =>
      okResponse('x', { 'content-length': '999999' })) as unknown as typeof fetch;
    await expect(
      safeFetch('https://api.provider.example/big', { maxBytes: 1000 }, {
        fetchImpl: precheck,
        resolveImpl: publicResolve,
        env: {},
      }),
    ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
  });

  test('timeout dari fake deadline ditolak; timeoutMs:0 + caller signal memakai caller', async () => {
    const controller = new AbortController();
    const timeoutSignalFactory = () => controller.signal;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      if (init.signal?.aborted) {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }
      return okResponse();
    }) as unknown as typeof fetch;
    const promise = safeFetch('https://api.provider.example/slow', undefined, {
      fetchImpl,
      resolveImpl: publicResolve,
      env: {},
      timeoutSignalFactory,
    });
    controller.abort();
    await expect(promise).rejects.toMatchObject({ code: 'TIMEOUT' });

    const caller = new AbortController();
    let seenSignal: AbortSignal | null | undefined;
    const fetchImpl2 = (async (_url: string, init: RequestInit) => {
      seenSignal = init.signal;
      return okResponse();
    }) as unknown as typeof fetch;
    await safeFetch('https://api.provider.example/stream', {
      timeoutMs: 0,
      signal: caller.signal,
    }, { fetchImpl: fetchImpl2, resolveImpl: publicResolve, env: {} });
    expect(seenSignal).toBe(caller.signal);
  });

  test('kredensial inline & skema non-http(s) ditolak; timeout env mengikuti legacy', async () => {
    const fetchImpl = (async () => okResponse()) as unknown as typeof fetch;
    for (const url of [
      'https://user:pass@api.provider.example/x',
      'ftp://api.provider.example/x',
      'javascript:alert(1)',
      'data:text/plain,ok',
    ]) {
      await expect(
        safeFetch(url, undefined, { fetchImpl, resolveImpl: publicResolve, env: {} }),
      ).rejects.toMatchObject({ code: 'BLOCKED_URL' });
    }
    expect(outboundTimeoutMs({})).toBe(DEFAULT_OUTBOUND_TIMEOUT_MS);
    expect(webhookTimeoutMs({ WEBHOOK_TIMEOUT_MS: '1234' })).toBe(1234);
    expect(webhookTimeoutMs({ WEBHOOK_TIMEOUT_MS: '0' })).toBe(DEFAULT_WEBHOOK_TIMEOUT_MS);
  });

  test('SSRF_ALLOWED_PRIVATE_CIDRS dua arah + redirect lintas origin menghapus header kredensial', async () => {
    const allowEnv = { SSRF_ALLOWED_PRIVATE_CIDRS: '127.0.0.1/32,::1/128' };
    const calls: string[] = [];
    const seenHeaders: Array<any> = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push(url);
      seenHeaders.push(init.headers);
      if (url.endsWith('/start')) return redirectResponse('http://[::1]:4200/api');
      return okResponse('internal-ok');
    }) as unknown as typeof fetch;
    const resolveImpl: ResolveImpl = async (host) =>
      host.includes(':')
        ? [{ address: '::1', family: 6 }]
        : [{ address: '127.0.0.1', family: 4 }];

    const res = await safeFetch('http://127.0.0.1:4200/start', {
      allowLoopbackHttp: true,
      headers: { 'x-api-key': 'secret', accept: 'application/json' },
    }, { fetchImpl, resolveImpl, env: allowEnv });
    expect(await res.text()).toBe('internal-ok');
    expect(calls).toHaveLength(2);
    expect(Object.keys(seenHeaders[0]).some((k) => k.toLowerCase() === 'x-api-key')).toBe(true);
    expect(Object.keys(seenHeaders[1]).some((k) => k.toLowerCase() === 'x-api-key')).toBe(false);
    expect(Object.keys(seenHeaders[1]).some((k) => k.toLowerCase() === 'accept')).toBe(true);

    // CIDR lain tidak meloloskan 127.0.0.1.
    await expect(
      safeFetch('http://127.0.0.1:4200/api', { allowLoopbackHttp: true }, {
        fetchImpl,
        resolveImpl,
        env: { SSRF_ALLOWED_PRIVATE_CIDRS: '10.0.0.0/8' },
      }),
    ).rejects.toMatchObject({ code: 'BLOCKED_URL' });

    // Tanpa allowlist, loopback HTTP tetap diblokir meski allowLoopbackHttp=true.
    await expect(
      safeFetch('http://127.0.0.1:4200/api', { allowLoopbackHttp: true }, {
        fetchImpl,
        resolveImpl,
        env: {},
      }),
    ).rejects.toMatchObject({ code: 'BLOCKED_URL' });

    // S5: error CIDR malformed menjadi SafeFetchError BLOCKED_URL generik.
    await expect(
      safeFetch('https://api.provider.example/x', undefined, {
        fetchImpl,
        resolveImpl,
        env: { SSRF_ALLOWED_PRIVATE_CIDRS: 'bukan-ip/32' },
      }),
    ).rejects.toMatchObject({ code: 'BLOCKED_URL' });
  });

  test('opsi kustom dibuang sebelum fetchImpl; ipFamily diteruskan ke resolveImpl', async () => {
    let seenInit: RequestInit | undefined;
    let seenOpts: unknown;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      seenInit = init;
      return okResponse();
    }) as unknown as typeof fetch;
    const resolveImpl: ResolveImpl = async (_host, options) => {
      seenOpts = options;
      return [{ address: PUBLIC_IPV4, family: 4 }];
    };
    await safeFetch('https://api.provider.example/x', {
      method: 'POST',
      ipFamily: 4,
      timeoutMs: 1_000,
      allowLoopbackHttp: true,
      maxBytes: 500,
    }, { fetchImpl, resolveImpl, env: {} });
    expect(seenOpts).toEqual({ all: true, family: 4 });
    expect(seenInit?.method).toBe('POST');
    expect(seenInit?.redirect).toBe('manual');
    expect(seenInit).not.toHaveProperty('ipFamily');
    expect(seenInit).not.toHaveProperty('timeoutMs');
    expect(seenInit).not.toHaveProperty('allowLoopbackHttp');
    expect(seenInit).not.toHaveProperty('maxBytes');
  });
});
