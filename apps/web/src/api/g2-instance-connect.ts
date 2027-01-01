import { ApiError, apiRequest } from './client';
import { findIntegrationByProvider, prettifyProviderIdentifier, type IntegrationDisplay } from './integrations';
import { parseAuthorizeUrl } from './oauth2-connect';

export type G2FamilyId = 'mastodon' | 'misskey';
export const G2_MASTODON_IDENTIFIERS = ['mastodon', 'akkoma', 'friendica', 'gotosocial'] as const;
export type G2MastodonIdentifier = (typeof G2_MASTODON_IDENTIFIERS)[number];
export const G2_MISSKEY_IDENTIFIERS = ['misskey', 'sharkey'] as const;
export type G2MisskeyIdentifier = (typeof G2_MISSKEY_IDENTIFIERS)[number];
export type G2Identifier = G2MastodonIdentifier | G2MisskeyIdentifier;

export const G2_FAMILY_IDENTIFIERS: Readonly<Record<G2FamilyId, readonly G2Identifier[]>> = {
  mastodon: G2_MASTODON_IDENTIFIERS,
  misskey: G2_MISSKEY_IDENTIFIERS,
};

/** Label berasal dari identifier legacy tanpa pengarangan nama baru. */
export const G2_FAMILY_LABELS: Readonly<Record<G2Identifier, string>> = {
  mastodon: prettifyProviderIdentifier('mastodon'),
  akkoma: prettifyProviderIdentifier('akkoma'),
  friendica: prettifyProviderIdentifier('friendica'),
  gotosocial: prettifyProviderIdentifier('gotosocial'),
  misskey: prettifyProviderIdentifier('misskey'),
  sharkey: prettifyProviderIdentifier('sharkey'),
};

export const G2_INSTANCE_HELP_COPY = 'Masukkan alamat instance Anda, misalnya mastodon.social';
export const G2_INSTANCE_REQUIRED_COPY = 'Masukkan alamat instance terlebih dahulu.';
export const G2_INSTANCE_INVALID_COPY =
  'Alamat instance tidak valid. Periksa kembali alamatnya, misalnya mastodon.social.';
export const G2_AUTHORIZE_402_COPY = 'Langganan aktif diperlukan untuk menghubungkan instance ini.';
export const G2_AUTHORIZE_403_COPY =
  'Anda tidak memiliki izin untuk menambahkan channel organisasi ini.';
export const G2_UPSTREAM_COPY = 'Layanan instance sementara tidak tersedia. Coba lagi nanti.';

export const G2_INSTANCE_MAX_CHARS = 270;

export interface G2FamilySpec {
  id: G2FamilyId;
  title: string;
  capabilityCopy: string;
  /** Nama query callback yang dikembalikan instance: MiAuth memakai `session`. */
  callbackQuery: 'session' | 'code';
}

export const G2_FAMILY_SPECS: Readonly<Record<G2FamilyId, G2FamilySpec>> = {
  mastodon: {
    id: 'mastodon',
    title: 'Keluarga Mastodon',
    capabilityCopy:
      'Mastodon menerbitkan teks ke instance yang Anda pilih; media belum tersedia; instance yang dipilih menentukan ke mana postingan dikirim.',
    callbackQuery: 'code',
  },
  misskey: {
    id: 'misskey',
    title: 'Keluarga Misskey',
    capabilityCopy:
      'Misskey menerbitkan catatan teks ke instance yang Anda pilih; media belum tersedia; instance yang dipilih menentukan tujuan postingan.',
    callbackQuery: 'session',
  },
};

export function isG2Identifier(value: unknown): value is G2Identifier {
  return typeof value === 'string' && value in G2_FAMILY_LABELS;
}

export function isG2FamilyIdentifier(
  family: G2FamilyId,
  value: unknown,
): value is G2Identifier {
  return typeof value === 'string' &&
    (G2_FAMILY_IDENTIFIERS[family] as readonly string[]).includes(value);
}

export function isG2MastodonIdentifier(value: unknown): value is G2MastodonIdentifier {
  return isG2FamilyIdentifier('mastodon', value);
}

export function isG2MisskeyIdentifier(value: unknown): value is G2MisskeyIdentifier {
  return isG2FamilyIdentifier('misskey', value);
}

/** Kirim teks yang diketik user setelah trim apa adanya, tanpa kanonikalisasi/punycode di klien. */
export function buildG2InstanceInput(raw: string): string | null {
  const value = raw.trim();
  return value && value.length <= G2_INSTANCE_MAX_CHARS ? value : null;
}

export function findG2ConnectedChannels(
  family: G2FamilyId,
  channels: readonly IntegrationDisplay[],
): IntegrationDisplay[] {
  return channels.filter((channel) => isG2FamilyIdentifier(family, channel.providerIdentifier));
}

export function mapG2AuthorizeError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 400) return G2_INSTANCE_INVALID_COPY;
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk menghubungkan instance.';
    if (err.status === 402) return G2_AUTHORIZE_402_COPY;
    if (err.status === 403) return G2_AUTHORIZE_403_COPY;
    if (err.status >= 500) return G2_UPSTREAM_COPY;
  }
  return 'Penghubungan instance belum dapat dimulai. Coba lagi.';
}

export function mapG2CallbackError(err: unknown, identifier: G2Identifier): string {
  const label = G2_FAMILY_LABELS[identifier];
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

export const g2InstanceApi = {
  /** POST strict {instance} ke identifier terpilih; tanpa configId/clientId/secret FE. */
  authorize: (identifier: G2Identifier, instance: string) =>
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
  callback: (identifier: G2Identifier, code: string, state: string) =>
    apiRequest<unknown>(`/integrations/social/${identifier}/callback`, {
      method: 'POST',
      body: { code, state },
    }).then(() => ({ connected: true as const })),
};

export async function startG2InstanceConnect(
  identifier: G2Identifier,
  instance: string,
  assign: (url: string) => void,
): Promise<void> {
  const url = await g2InstanceApi.authorize(identifier, instance);
  assign(url);
}

export { findIntegrationByProvider };
