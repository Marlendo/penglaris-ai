import { ApiError, apiRequest } from './client';
import type { ChannelConfigMetadata } from './channel-configs';
import { findIntegrationByProvider, type IntegrationDisplay } from './integrations';

/** Hanya provider host-tetap yang terdaftar di BE (tanpa handler provider lain). */
export const OAUTH2_PROVIDER_IDS = ['tumblr', 'kick', 'reddit', 'slack'] as const;
export type OAuth2ProviderId = (typeof OAUTH2_PROVIDER_IDS)[number];

export interface OAuth2ConnectSpec {
  identifier: OAuth2ProviderId;
  displayName: string;
  callbackPath: string;
  authorizePath: string;
  callbackApiPath: string;
  channelsPath: string;
  authorize402Copy: string;
  authorize403Copy: string;
  authorize409Copy: string;
  callback400Copy: string;
  callback403Copy: string;
  configMissingCopy: string;
  /** Catatan batasan kemampuan publisher yang jujur (bila ada). */
  capabilityNote: string | null;
}

export const OAUTH2_CONNECT_SPECS: Readonly<Record<OAuth2ProviderId, OAuth2ConnectSpec>> = {
  tumblr: {
    identifier: 'tumblr',
    displayName: 'Tumblr',
    callbackPath: '/integrations/social/tumblr',
    authorizePath: '/integrations/social/tumblr/authorize',
    callbackApiPath: '/integrations/social/tumblr/callback',
    channelsPath: '/settings/channels',
    authorize402Copy: 'Langganan aktif diperlukan untuk menghubungkan Tumblr.',
    authorize403Copy: 'Anda tidak memiliki izin untuk menambahkan channel Tumblr organisasi ini.',
    authorize409Copy:
      'Konfigurasi Tumblr belum lengkap atau alamat pengalihannya belum cocok. Periksa konfigurasi channel organisasi lalu coba lagi.',
    callback400Copy:
      'Penghubungan Tumblr kedaluwarsa atau sudah dipakai. Mulai lagi dari halaman channel.',
    callback403Copy:
      'Tautan penghubungan Tumblr tidak cocok dengan sesi ini. Mulai lagi dari halaman channel.',
    configMissingCopy:
      'Konfigurasi Tumblr aktif belum tersedia. Buat konfigurasi channel Tumblr dengan kredensial organisasi terlebih dahulu.',
    capabilityNote: null,
  },
  kick: {
    identifier: 'kick',
    displayName: 'Kick',
    callbackPath: '/integrations/social/kick',
    authorizePath: '/integrations/social/kick/authorize',
    callbackApiPath: '/integrations/social/kick/callback',
    channelsPath: '/settings/channels',
    authorize402Copy: 'Langganan aktif diperlukan untuk menghubungkan Kick.',
    authorize403Copy: 'Anda tidak memiliki izin untuk menambahkan channel Kick organisasi ini.',
    authorize409Copy:
      'Konfigurasi Kick belum lengkap atau alamat pengalihannya belum cocok. Periksa konfigurasi channel organisasi lalu coba lagi.',
    callback400Copy:
      'Penghubungan Kick kedaluwarsa atau sudah dipakai. Mulai lagi dari halaman channel.',
    callback403Copy:
      'Tautan penghubungan Kick tidak cocok dengan sesi ini. Mulai lagi dari halaman channel.',
    configMissingCopy:
      'Konfigurasi Kick aktif belum tersedia. Buat konfigurasi channel Kick dengan kredensial organisasi terlebih dahulu.',
    // Kick publisher menolak lampiran media di BE; jangan menjanjikan kirim media.
    capabilityNote: 'Kick hanya mendukung pesan teks; pengiriman media tidak tersedia.',
  },
  reddit: {
    identifier: 'reddit',
    displayName: 'Reddit',
    callbackPath: '/integrations/social/reddit',
    authorizePath: '/integrations/social/reddit/authorize',
    callbackApiPath: '/integrations/social/reddit/callback',
    channelsPath: '/settings/channels',
    authorize402Copy: 'Langganan aktif diperlukan untuk menghubungkan Reddit.',
    authorize403Copy: 'Anda tidak memiliki izin untuk menambahkan channel Reddit organisasi ini.',
    authorize409Copy:
      'Konfigurasi Reddit belum lengkap atau alamat pengalihannya belum cocok. Periksa konfigurasi channel organisasi lalu coba lagi.',
    callback400Copy:
      'Penghubungan Reddit kedaluwarsa atau sudah dipakai. Mulai lagi dari halaman channel.',
    callback403Copy:
      'Tautan penghubungan Reddit tidak cocok dengan sesi ini. Mulai lagi dari halaman channel.',
    configMissingCopy:
      'Konfigurasi Reddit aktif belum tersedia. Buat konfigurasi channel Reddit dengan kredensial organisasi terlebih dahulu.',
    // Reddit publisher menerima self-post teks saja dengan judul & subreddit; media/link ditolak.
    capabilityNote:
      'Reddit mendukung posting teks (self-post) yang memerlukan judul dan subreddit pada postingan; media belum tersedia.',
  },
  slack: {
    identifier: 'slack',
    displayName: 'Slack',
    callbackPath: '/integrations/social/slack',
    authorizePath: '/integrations/social/slack/authorize',
    callbackApiPath: '/integrations/social/slack/callback',
    channelsPath: '/settings/channels',
    authorize402Copy: 'Langganan aktif diperlukan untuk menghubungkan Slack.',
    authorize403Copy: 'Anda tidak memiliki izin untuk menambahkan channel Slack organisasi ini.',
    authorize409Copy:
      'Konfigurasi Slack belum lengkap atau alamat pengalihannya belum cocok. Periksa konfigurasi channel organisasi lalu coba lagi.',
    callback400Copy:
      'Penghubungan Slack kedaluwarsa atau sudah dipakai. Mulai lagi dari halaman channel.',
    callback403Copy:
      'Tautan penghubungan Slack tidak cocok dengan sesi ini. Mulai lagi dari halaman channel.',
    configMissingCopy:
      'Konfigurasi Slack aktif belum tersedia. Buat konfigurasi channel Slack dengan kredensial organisasi terlebih dahulu.',
    // Slack publisher mengirim teks mrkdwn ke settings.channel; media ditolak di BE.
    capabilityNote:
      'Slack mengirim pesan teks ke kanal yang dipilih pada postingan; media belum tersedia.',
  },
};

export function isOAuth2ProviderId(value: unknown): value is OAuth2ProviderId {
  return typeof value === 'string' && OAUTH2_PROVIDER_IDS.includes(value as OAuth2ProviderId);
}

/** Satu config BYO org aktif dengan kredensial lengkap untuk provider ini. */
export function findOAuth2Config(
  metadata: readonly ChannelConfigMetadata[],
  providerId: OAuth2ProviderId,
): ChannelConfigMetadata | null {
  return metadata.find(
    (config) =>
      config.identifier === providerId &&
      config.enabled &&
      config.hasClientId &&
      config.hasClientSecret,
  ) ?? null;
}

/** Status terhubung murni dari metadata integrations 4c (tanpa indikator karangan). */
export function findOAuth2ConnectedChannel(
  channels: readonly IntegrationDisplay[],
  providerId: OAuth2ProviderId,
): IntegrationDisplay | null {
  return findIntegrationByProvider(channels, providerId);
}

/** Hanya menerima URL https dari BE, bukan URL karangan FE. */
export function parseAuthorizeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^https:\/\//i.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function mapOAuth2AuthorizeError(
  providerId: OAuth2ProviderId,
  err: unknown,
): string {
  const spec = OAUTH2_CONNECT_SPECS[providerId];
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return `Sesi Anda berakhir. Masuk kembali untuk menghubungkan ${spec.displayName}.`;
    }
    if (err.status === 402) return spec.authorize402Copy;
    if (err.status === 403) return spec.authorize403Copy;
    if (err.status === 409) return spec.authorize409Copy;
    if (err.status === 400) {
      return 'Permintaan penghubungan tidak valid. Periksa konfigurasi lalu coba lagi.';
    }
  }
  return `Penghubungan ${spec.displayName} belum dapat dimulai. Coba lagi.`;
}

export function mapOAuth2CallbackError(
  providerId: OAuth2ProviderId,
  err: unknown,
): string {
  const spec = OAUTH2_CONNECT_SPECS[providerId];
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return 'Sesi Anda berakhir. Masuk kembali lalu mulai penghubungan dari halaman channel.';
    }
    if (err.status === 402) return spec.authorize402Copy;
    if (err.status === 403) return spec.callback403Copy;
    if (err.status === 400) return spec.callback400Copy;
    if (err.status === 409) return spec.authorize409Copy;
    if (err.status >= 500) {
      return `Layanan ${spec.displayName} sementara tidak tersedia. Mulai lagi dari halaman channel.`;
    }
  }
  return `Penghubungan ${spec.displayName} belum selesai. Mulai lagi dari halaman channel.`;
}

export const oauth2ConnectApi = {
  authorize: (providerId: OAuth2ProviderId, configId: string) =>
    apiRequest<unknown>(
      `${OAUTH2_CONNECT_SPECS[providerId].authorizePath}?configId=${encodeURIComponent(configId)}`,
    ).then((payload): string => {
      const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
      const url = parseAuthorizeUrl(obj?.url);
      if (!url) throw new ApiError('CONFLICT', 409, 'Alamat authorize tidak tersedia.');
      return url;
    }),
  /** Body strict {code,state}; hanya status sukses yang disimpan FE. */
  callback: (providerId: OAuth2ProviderId, code: string, state: string) =>
    apiRequest<unknown>(OAUTH2_CONNECT_SPECS[providerId].callbackApiPath, {
      method: 'POST',
      body: { code, state },
    }).then(() => ({ connected: true as const })),
};

/** Satu jalur aksi Hubungkan: authorize dengan configId lalu arahkan browser ke URL BE. */
export async function startOAuth2Connect(
  providerId: OAuth2ProviderId,
  configId: string,
  assign: (url: string) => void,
): Promise<void> {
  const url = await oauth2ConnectApi.authorize(providerId, configId);
  assign(url);
}
