import { AppError } from '@penglaris/domain';
import { safeFetch, webhookTimeoutMs } from './safe-fetch';
import type { ProviderEgressDeps } from './oauth2-egress';
import { normalizeG2InstanceHost } from './g2-instance-host';

/** Error generik instance: tidak membocorkan body, URL, status, atau token. */
export class G2InstanceError extends Error {
  constructor() {
    super('Layanan instance tidak tersedia.');
    this.name = 'G2InstanceError';
  }
}

export interface G2EgressDeps extends ProviderEgressDeps {}

/**
 * Stored-Host Pinned Egress (G2-A2/A3, laporan §1):
 * - origin HANYA dari hostname kanonis TERSIMPAN yang divalidasi ulang G2-H;
 * - path wajib anggota himpunan konstanta (assert berbasis parse URL, bukan regex
 *   atas URL utuh);
 * - `followRedirects:false` pada SEMUA panggilan, timeout/maxBytes eksplisit,
 *   `allowLoopbackHttp` tidak pernah diset, tanpa `fetchImpl/resolveImpl`
 *   produksi; hanya injeksi test.
 */
export function createG2InstanceEgress(
  identifier: string,
  allowedPaths: readonly string[],
  deps: G2EgressDeps = {},
  allowedPathPatterns: readonly RegExp[] = [],
) {
  const paths = new Set(allowedPaths);
  const env = deps.env ?? process.env;
  const injected = {
    env,
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    ...(deps.resolveImpl ? { resolveImpl: deps.resolveImpl } : {}),
    ...(deps.timeoutSignalFactory ? { timeoutSignalFactory: deps.timeoutSignalFactory } : {}),
  };

  function buildUrl(storedHostname: unknown, path: string): { url: string; origin: string } {
    if (
      typeof path !== 'string' ||
      (!paths.has(path) && !allowedPathPatterns.some((p) => p.test(path)))
    ) {
      throw new Error(`invalid ${identifier} path`);
    }
    const hostname = normalizeG2InstanceHost(storedHostname);
    const origin = `https://${hostname}`;
    const url = `${origin}${path}`;
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' ||
      parsed.origin !== origin ||
      parsed.hostname !== hostname ||
      parsed.pathname !== path ||
      parsed.username || parsed.password || parsed.search || parsed.hash
    ) {
      throw new Error(`invalid ${identifier} endpoint`);
    }
    return { url, origin };
  }

  async function jsonFetch<T>(
    storedHostname: unknown,
    path: string,
    init: {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      timeoutMs?: number;
      maxBytes: number;
    },
  ): Promise<T> {
    const { url } = buildUrl(storedHostname, path);
    let response: Response;
    try {
      response = await safeFetch(
        url,
        {
          ...(init.method ? { method: init.method } : {}),
          ...(init.headers ? { headers: init.headers } : {}),
          ...(init.body !== undefined ? { body: init.body } : {}),
          timeoutMs: init.timeoutMs ?? webhookTimeoutMs(env),
          maxBytes: init.maxBytes,
          followRedirects: false,
        },
        injected,
      );
    } catch {
      throw new G2InstanceError();
    }
    // 3xx tidak pernah diikuti dan gagal sebelum parse; semua non-2xx gagal.
    if (!response.ok) throw new G2InstanceError();
    try {
      return await response.json() as T;
    } catch {
      throw new G2InstanceError();
    }
  }

  return { buildUrl, jsonFetch };
}

/** Penolakan generik untuk state/kredensial G2 yang tidak memenuhi syarat. */
export function g2InvalidRequest(): AppError {
  return new AppError(400, 'VALIDATION_ERROR', 'Permintaan instance tidak valid.');
}
