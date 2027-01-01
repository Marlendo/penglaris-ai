import net from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isBlockedIp } from './webhook-url';
import { blocked } from './safe-fetch-errors';
import type { ResolveImpl, SafeFetchIpFamily } from './safe-fetch';

/**
 * TRANSPORT DNS-PINNING (S1a) — integrasi nyata dari PoC
 * /Users/marlendo/my-work/tmp/pm0001-s1a-undici/poc.ts.
 *
 * PENTING (Bun 1.4.5): import polos `from 'undici'` jatuh ke shim internal Bun
 * yang MENGABAIKAN `connect.lookup` (probe: lookup_called = 0), sehingga
 * DNS-pinning diam-diam tidak aktif. Karena itu pakai path relatif eksplisit ke
 * entry paket npm yang terpasang di apps/api/node_modules/undici (6.29.2, murni
 * JS). Jalur ini terbukti aktif baik pada dev (`bun src/index.ts`, `bun test`)
 * maupun pada bundle (`bun build src/index.ts --outdir dist --target bun`, yang
 * meng-inline modul relatif ini). Bila path ini diubah, jalankan ulang
 * `safe-fetch-transport.test.ts` dan verifikasi `lookupCalls > 0`.
 */
import {
  Agent,
  fetch as undiciFetch,
  type Dispatcher,
  type RequestInit as UndiciRequestInit,
} from '../../node_modules/undici/index.js';

export const UNDICI_CONNECT_TIMEOUT_MS = 10_000;

type ConnectLookup = (
  hostname: string,
  options: { all?: boolean; family?: number },
  callback: (err: Error | null, addresses: Array<{ address: string; family: number }>) => void,
) => void;

export interface UndiciTransportOptions {
  resolveImpl?: ResolveImpl;
  env: NodeJS.ProcessEnv;
  ipFamily?: SafeFetchIpFamily;
  connectTimeoutMs?: number;
}

const defaultResolveImpl: ResolveImpl = async (hostname, options) => {
  const records = await dnsLookup(hostname, options);
  return Array.isArray(records) ? records : [records];
};

const BLOCKED_LOOKUP_ERROR = () => new Error('Blocked address');

/**
 * Lookup connect-time: memakai resolver yang SAMA dengan checker, lalu
 * menolak bila ada satu pun alamat terblokir atau keluarga tidak cocok.
 * Karena lookup ini dipanggil oleh undici tepat sebelum `net.connect`,
 * flip DNS antara checker dan koneksi ditolak di sini (menutup TOCTOU/P1-1).
 * Bun `net.connect` memanggil lookup dengan `{ hints, all: true }` dan
 * mengharapkan bentuk array `[{ address, family }]`.
 */
export function createPinnedLookup(
  options: UndiciTransportOptions,
  onBlocked?: () => void,
): ConnectLookup {
  const resolver = options.resolveImpl ?? defaultResolveImpl;
  const env = options.env;
  const configuredFamily = options.ipFamily;
  const reject = (callback: Parameters<ConnectLookup>[2]) => {
    onBlocked?.();
    callback(BLOCKED_LOOKUP_ERROR(), []);
  };

  return (hostname, socketOptions, callback) => {
    const requested = socketOptions.family ?? configuredFamily;
    if (net.isIP(hostname)) {
      const family = net.isIP(hostname);
      if (!family || isBlockedIp(hostname, env) || (requested && family !== requested)) {
        reject(callback);
        return;
      }
      callback(null, [{ address: hostname, family }]);
      return;
    }
    void Promise.resolve()
      .then(() => resolver(hostname, {
        all: true,
        ...(requested ? { family: requested as SafeFetchIpFamily } : {}),
      }))
      .then((records) => {
        if (!Array.isArray(records) || records.length === 0) {
          reject(callback);
          return;
        }
        const cleaned: Array<{ address: string; family: number }> = [];
        for (const record of records) {
          const family = typeof record?.address === 'string' ? net.isIP(record.address) : 0;
          if (!family || isBlockedIp(record.address, env) || (requested && family !== requested)) {
            reject(callback);
            return;
          }
          cleaned.push({ address: record.address, family });
        }
        callback(null, cleaned);
      }, () => reject(callback));
  };
}

function createPinnedAgent(
  options: UndiciTransportOptions,
  onBlocked: () => void,
): Agent {
  // Satu Agent per hop: lookup menangkap resolver/env/ipFamily hop tersebut,
  // sehingga tidak ada kebocoran konfigurasi antar hop redirect.
  // Tipe `connect.lookup` undici mengikuti Node (callback(address, family)),
  // sedangkan Bun net.connect memanggil dengan `{ all: true }` dan array;
  // bentuk array terbukti bekerja di PoC dan test integrasi lokal.
  const connect = {
    timeout: options.connectTimeoutMs ?? UNDICI_CONNECT_TIMEOUT_MS,
    autoSelectFamily: true,
    ...(options.ipFamily ? { family: options.ipFamily } : {}),
    lookup: createPinnedLookup(options, onBlocked),
  };
  return new Agent({ connect: connect as NonNullable<ConstructorParameters<typeof Agent>[0]>['connect'] });
}

/** Agent harus hidup sampai body respons selesai dibaca/di-cancel oleh safeFetch. */
const transportCleanup = new WeakMap<object, () => void>();

export function releaseTransport(response: object): void {
  const release = transportCleanup.get(response);
  if (release) {
    transportCleanup.delete(response);
    release();
  }
}

/** Eksekusi request dengan undici npm + Agent DNS-pinning; mengembalikan Response global. */
export async function undiciSafeFetch(
  url: string,
  init: RequestInit,
  options: UndiciTransportOptions,
): Promise<Response> {
  // Bun membungkus error lookup connect-time menjadi TimeoutError/fetch failed tanpa
  // cause; flag ini mengembalikan kode BLOCKED_URL yang jujur tanpa membocorkan alamat.
  let blockedAtConnect = false;
  const agent: Agent = createPinnedAgent(options, () => { blockedAtConnect = true; });
  const dispatcher = agent as unknown as Dispatcher;
  try {
    const response = await undiciFetch(url, {
      ...(init as UndiciRequestInit),
      dispatcher,
      redirect: 'manual',
    });
    // Undici Response bukan `instanceof Response` global di Bun, namun
    // `body.getReader()` / `body.cancel()` kompatibel; dibungkus ulang di safeFetch.
    const wrapped = response as unknown as Response;
    transportCleanup.set(wrapped, () => agent.destroy());
    return wrapped;
  } catch (err) {
    agent.destroy();
    // S5: error internal selalu SafeFetchError generik tanpa cause.
    throw blockedAtConnect ? blocked() : err;
  }
}
