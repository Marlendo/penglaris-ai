import { ApiError, apiRequest } from './client';

export const TUMBLR_AUTHORIZE_PATH = '/integrations/social/tumblr/authorize';
export const TUMBLR_CALLBACK_API_PATH = '/integrations/social/tumblr/callback';
export const TUMBLR_CALLBACK_PAGE_PATH = '/integrations/social/tumblr';
export const TUMBLR_CHANNELS_PATH = '/settings/channels';

export const TUMBLR_CONFIG_MISSING_COPY =
  'Konfigurasi Tumblr aktif belum tersedia. Buat konfigurasi channel Tumblr dengan kredensial organisasi terlebih dahulu.';

export const TUMBLR_AUTHORIZE_402_COPY = 'Langganan aktif diperlukan untuk menghubungkan Tumblr.';
export const TUMBLR_AUTHORIZE_403_COPY =
  'Anda tidak memiliki izin untuk menambahkan channel Tumblr organisasi ini.';
export const TUMBLR_AUTHORIZE_409_COPY =
  'Konfigurasi Tumblr belum lengkap atau alamat pengalihannya belum cocok. Periksa konfigurasi channel organisasi lalu coba lagi.';
export const TUMBLR_CALLBACK_400_COPY =
  'Penghubungan Tumblr kedaluwarsa atau sudah dipakai. Mulai lagi dari halaman channel.';
export const TUMBLR_CALLBACK_403_COPY =
  'Tautan penghubungan Tumblr tidak cocok dengan sesi ini. Mulai lagi dari halaman channel.';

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

export function mapTumblrAuthorizeError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk menghubungkan Tumblr.';
    if (err.status === 402) return TUMBLR_AUTHORIZE_402_COPY;
    if (err.status === 403) return TUMBLR_AUTHORIZE_403_COPY;
    if (err.status === 409) return TUMBLR_AUTHORIZE_409_COPY;
    if (err.status === 400) return 'Permintaan penghubungan tidak valid. Periksa konfigurasi lalu coba lagi.';
  }
  return 'Penghubungan Tumblr belum dapat dimulai. Coba lagi.';
}

export function mapTumblrCallbackError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali lalu mulai penghubungan dari halaman channel.';
    if (err.status === 402) return TUMBLR_AUTHORIZE_402_COPY;
    if (err.status === 403) return TUMBLR_CALLBACK_403_COPY;
    if (err.status === 400) return TUMBLR_CALLBACK_400_COPY;
    if (err.status === 409) return TUMBLR_AUTHORIZE_409_COPY;
    if (err.status >= 500) return 'Layanan Tumblr sementara tidak tersedia. Mulai lagi dari halaman channel.';
  }
  return 'Penghubungan Tumblr belum selesai. Mulai lagi dari halaman channel.';
}

export const tumblrOAuthApi = {
  authorize: (configId: string) =>
    apiRequest<unknown>(`${TUMBLR_AUTHORIZE_PATH}?configId=${encodeURIComponent(configId)}`)
      .then((payload): string => {
        const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
        const url = parseAuthorizeUrl(obj?.url);
        if (!url) throw new ApiError('CONFLICT', 409, 'Alamat authorize tidak tersedia.');
        return url;
      }),
  /** Body strict {code,state}; hanya status sukses yang disimpan FE. */
  callback: (code: string, state: string) =>
    apiRequest<unknown>(TUMBLR_CALLBACK_API_PATH, { method: 'POST', body: { code, state } })
      .then(() => ({ connected: true as const })),
};

/** Satu jalur aksi Hubungkan: authorize dengan configId lalu arahkan browser ke URL BE. */
export async function startTumblrConnect(
  configId: string,
  assign: (url: string) => void,
): Promise<void> {
  const url = await tumblrOAuthApi.authorize(configId);
  assign(url);
}
