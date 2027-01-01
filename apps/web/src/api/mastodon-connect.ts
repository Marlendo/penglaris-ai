import { ApiError, apiRequest } from './client';
import { prettifyProviderIdentifier } from './integrations';
import { parseAuthorizeUrl } from './oauth2-connect';

/** Empat identifier keluarga Mastodon-API dari `g2-mastodon.ts` BE. */
export const G2_MASTODON_IDENTIFIERS = ['mastodon', 'akkoma', 'friendica', 'gotosocial'] as const;
export type G2MastodonIdentifier = (typeof G2_MASTODON_IDENTIFIERS)[number];

/** Label berasal dari identifier legacy (tanpa pengarangan nama baru). */
export const G2_MASTODON_LABELS: Readonly<Record<G2MastodonIdentifier, string>> = {
  mastodon: prettifyProviderIdentifier('mastodon'),
  akkoma: prettifyProviderIdentifier('akkoma'),
  friendica: prettifyProviderIdentifier('friendica'),
  gotosocial: prettifyProviderIdentifier('gotosocial'),
};

export const G2_INSTANCE_HELP_COPY = 'Masukkan alamat instance Anda, misalnya mastodon.social';
export const G2_CAPABILITY_COPY =
  'Mastodon menerbitkan teks ke instance yang Anda pilih; media belum tersedia; instance yang dipilih menentukan ke mana postingan dikirim.';
export const G2_INSTANCE_REQUIRED_COPY = 'Masukkan alamat instance terlebih dahulu.';
export const G2_INSTANCE_INVALID_COPY =
  'Alamat instance tidak valid. Periksa kembali alamatnya, misalnya mastodon.social.';
export const G2_AUTHORIZE_402_COPY = 'Langganan aktif diperlukan untuk menghubungkan instance ini.';
export const G2_AUTHORIZE_403_COPY =
  'Anda tidak memiliki izin untuk menambahkan channel organisasi ini.';
export const G2_UPSTREAM_COPY = 'Layanan instance sementara tidak tersedia. Coba lagi nanti.';

export const G2_INSTANCE_MAX_CHARS = 270;

export function isG2MastodonIdentifier(value: unknown): value is G2MastodonIdentifier {
  return typeof value === 'string' &&
    (G2_MASTODON_IDENTIFIERS as readonly string[]).includes(value);
}

/** Kirim teks yang diketik user setelah trim apa adanya, tanpa kanonikalisasi/punycode di klien. */
export function buildG2InstanceInput(raw: string): string | null {
  const value = raw.trim();
  return value && value.length <= G2_INSTANCE_MAX_CHARS ? value : null;
}

export function mapG2MastodonAuthorizeError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 400) return G2_INSTANCE_INVALID_COPY;
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk menghubungkan instance.';
    if (err.status === 402) return G2_AUTHORIZE_402_COPY;
    if (err.status === 403) return G2_AUTHORIZE_403_COPY;
    if (err.status >= 500) return G2_UPSTREAM_COPY;
  }
  return 'Penghubungan instance belum dapat dimulai. Coba lagi.';
}

export function mapG2MastodonCallbackError(err: unknown, identifier: G2MastodonIdentifier): string {
  const label = G2_MASTODON_LABELS[identifier];
  if (err instanceof ApiError) {
    if (err.status === 400) {
      return `Penghubungan ${label} kedaluwarsa atau tidak valid. Mulai lagi dari halaman channel.`;
    }
    if (err.status === 401) {
      return 'Sesi Anda berakhir. Masuk kembali lalu mulai penghubungan dari halaman channel.';
    }
    if (err.status === 402) return G2_AUTHORIZE_402_COPY;
    if (err.status === 403) {
      return `Tautan penghubungan ${label} tidak cocok dengan sesi ini. Mulai lagi dari halaman channel.`;
    }
    if (err.status >= 500) return G2_UPSTREAM_COPY;
  }
  return `Penghubungan ${label} belum selesai. Mulai lagi dari halaman channel.`;
}

export const mastodonConnectApi = {
  /** POST strict {instance} ke identifier terpilih; tanpa configId/clientId/secret FE. */
  authorize: (identifier: G2MastodonIdentifier, instance: string) =>
    apiRequest<unknown>(`/integrations/social/${identifier}/authorize`, {
      method: 'POST',
      body: { instance },
    }).then((payload): string => {
      const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
      const url = parseAuthorizeUrl(obj?.url);
      if (!url) throw new ApiError('CONFLICT', 409, 'Alamat authorize tidak tersedia.');
      return url;
    }),
  /** POST strict {code,state}; hanya status sukses yang disimpan FE. */
  callback: (identifier: G2MastodonIdentifier, code: string, state: string) =>
    apiRequest<unknown>(`/integrations/social/${identifier}/callback`, {
      method: 'POST',
      body: { code, state },
    }).then(() => ({ connected: true as const })),
};

export async function startMastodonConnect(
  identifier: G2MastodonIdentifier,
  instance: string,
  assign: (url: string) => void,
): Promise<void> {
  const url = await mastodonConnectApi.authorize(identifier, instance);
  assign(url);
}
