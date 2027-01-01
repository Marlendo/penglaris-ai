import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync } from 'node:fs';
import { SafeFetchError, safeFetch, type ResolveImpl } from './lib/safe-fetch';

/**
 * P2-R3 / acceptance HTTPS: server HTTPS lokal self-signed (SAN example.test)
 * melalui jalur produksi `safeFetch` TANPA `fetchImpl`. Harus gagal verifikasi
 * sertifikat dengan SafeFetchError generik tanpa `cause` bocor.
 * Tidak ada network eksternal.
 */

const TMP = '/Users/marlendo/my-work/tmp/pm0001-4q-tls-test';
let server: ReturnType<typeof Bun.serve>;
let port: number;
let hits = 0;

const resolveLocal: ResolveImpl = async () => [{ address: '127.0.0.1', family: 4 }];
const env = { SSRF_ALLOWED_PRIVATE_CIDRS: '127.0.0.1/32' };

beforeAll(async () => {
  mkdirSync(TMP, { recursive: true });
  const gen = Bun.spawnSync([
    'openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', `${TMP}/key.pem`, '-out', `${TMP}/cert.pem`, '-days', '1',
    '-subj', '/CN=example.test', '-addext', 'subjectAltName=DNS:example.test',
  ], { stdout: 'ignore', stderr: 'ignore' });
  if (gen.exitCode !== 0) throw new Error('gagal membuat sertifikat uji');
  server = Bun.serve({
    port: 0,
    tls: {
      key: await Bun.file(`${TMP}/key.pem`).text(),
      cert: await Bun.file(`${TMP}/cert.pem`).text(),
    },
    fetch: () => { hits++; return new Response('TIDAK_SEHARUSNYA_TERBACA'); },
  });
  port = server.port!;
});

afterAll(() => {
  server?.stop(true);
  Bun.spawnSync(['rm', '-rf', TMP]);
});

describe('Phase 4q — HTTPS self-signed lokal (verifikasi sertifikat aktif)', () => {
  test('self-signed ditolak dengan SafeFetchError generik tanpa cause; 0 hit', async () => {
    let err: unknown;
    try {
      await safeFetch(`https://example.test:${port}/hook`, {
        method: 'POST',
        body: '{}',
        timeoutMs: 3_000,
        maxBytes: 1024,
      }, { resolveImpl: resolveLocal, env });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(SafeFetchError);
    expect((err as SafeFetchError).code).toBe('UPSTREAM_ERROR');
    expect((err as SafeFetchError).cause).toBeUndefined();
    expect((err as SafeFetchError).message).not.toMatch(/127\.0\.0\.1|example\.test|certificate|self.signed/);
    expect(hits).toBe(0);
  });
});
