import { ApiError, apiRequest } from './client';
import type { ChannelConfigMetadata } from './channel-configs';
import { parseAuthorizeUrl } from './oauth2-connect';

export const FACEBOOK_CALLBACK_PATH = '/integrations/social/facebook';
export const FACEBOOK_CHANNELS_PATH = '/settings/channels';
export const FACEBOOK_CAPABILITY_COPY =
  'Facebook menerbitkan teks ke Page yang dipilih; media belum tersedia.';
export const FACEBOOK_AUTHORIZE_402_COPY =
  'Langganan aktif diperlukan untuk menghubungkan Facebook.';
export const FACEBOOK_AUTHORIZE_403_COPY =
  'Anda tidak memiliki izin untuk menambahkan channel Facebook organisasi ini.';
export const FACEBOOK_AUTHORIZE_409_COPY =
  'Konfigurasi Facebook belum lengkap atau alamat pengalihannya belum cocok. Periksa konfigurasi channel organisasi lalu coba lagi.';
export const FACEBOOK_AUTH_INVALID_COPY =
  'Tautan penghubungan Facebook tidak valid atau kedaluwarsa. Mulai lagi dari halaman channel.';
export const FACEBOOK_SELECT_FAILED_COPY =
  'Pilihan Page tidak dapat diproses atau sudah kedaluwarsa. Mulai lagi dari halaman channel.';
export const FACEBOOK_NO_PAGES_COPY =
  'Tidak ada Page yang dapat dipilih dari akun Facebook ini. Periksa izin Page pada aplikasi Facebook lalu coba lagi.';
export const FACEBOOK_UPSTREAM_COPY =
  'Layanan Facebook sementara tidak tersedia. Mulai lagi dari halaman channel.';

export interface FacebookPageOption {
  readonly id: string;
  readonly name: string;
  readonly picture: string | null;
}

export interface FacebookCallbackResult {
  /** Hanya ada di memori komponen; dikirim di body /select, tidak pernah dirender. */
  readonly intermediateState: string;
  readonly pages: readonly FacebookPageOption[];
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function safePicture(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('https://') || value.length > 2048) {
    return null;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** Whitelist ketat T6/T14: hanya {intermediateState, pages:[{id,name,picture?}]}; field token dibuang. */
export function normalizeFacebookCallback(payload: unknown): FacebookCallbackResult | null {
  const r = record(payload);
  const state = typeof r?.intermediateState === 'string' && /^[a-f0-9]{32}$/.test(r.intermediateState)
    ? r.intermediateState
    : null;
  if (!state) return null;
  const rawPages = Array.isArray(r?.pages) ? r.pages : [];
  const pages: FacebookPageOption[] = [];
  for (const item of rawPages) {
    const p = record(item);
    if (!p || typeof p.id !== 'string' || !/^[0-9]{1,32}$/.test(p.id)) continue;
    if (typeof p.name !== 'string' || !p.name.trim()) continue;
    pages.push({
      id: p.id,
      name: p.name.trim().slice(0, 128),
      picture: safePicture(p.picture),
    });
  }
  return { intermediateState: state, pages };
}

/** Satu config BYO org aktif dengan kredensial lengkap untuk Facebook. */
export function findFacebookConfig(
  metadata: readonly ChannelConfigMetadata[],
): ChannelConfigMetadata | null {
  return metadata.find(
    (item) => item.identifier === 'facebook' && item.enabled &&
      item.hasClientId && item.hasClientSecret,
  ) ?? null;
}

/** T14/P1-8: segera buang code+state dari URL via history.replaceState. */
export function scrubFacebookCallbackParams(
  hasCallbackParams: boolean,
  replaceSearch: () => void,
): void {
  if (!hasCallbackParams) return;
  if (typeof window !== 'undefined') {
    window.history.replaceState(null, '', window.location.pathname);
  }
  replaceSearch();
}

function mapStatusError(err: unknown, copy: {
  invalid: string;
  session: string;
  payment: string;
  forbidden: string;
  upstream: string;
  fallback: string;
}): string {
  if (err instanceof ApiError) {
    if (err.status === 400) return copy.invalid;
    if (err.status === 401) return copy.session;
    if (err.status === 402) return copy.payment;
    if (err.status === 403) return copy.forbidden;
    if (err.status >= 500) return copy.upstream;
  }
  return copy.fallback;
}

export const mapFacebookAuthorizeError = (err: unknown) => {
  if (err instanceof ApiError && err.status === 409) return FACEBOOK_AUTHORIZE_409_COPY;
  return mapStatusError(err, {
  invalid: 'Permintaan penghubungan tidak valid. Periksa konfigurasi lalu coba lagi.',
  session: 'Sesi Anda berakhir. Masuk kembali untuk menghubungkan Facebook.',
  payment: FACEBOOK_AUTHORIZE_402_COPY,
  forbidden: FACEBOOK_AUTHORIZE_403_COPY,
  upstream: FACEBOOK_UPSTREAM_COPY,
  fallback: 'Penghubungan Facebook belum dapat dimulai. Coba lagi.',
  });
};

export const mapFacebookCallbackError = (err: unknown) => mapStatusError(err, {
  invalid: FACEBOOK_AUTH_INVALID_COPY,
  session: 'Sesi Anda berakhir. Masuk kembali lalu mulai penghubungan dari halaman channel.',
  payment: FACEBOOK_AUTHORIZE_402_COPY,
  forbidden: 'Tautan penghubungan Facebook tidak cocok dengan sesi ini. Mulai lagi dari halaman channel.',
  upstream: FACEBOOK_UPSTREAM_COPY,
  fallback: 'Daftar Page belum dapat dimuat. Mulai lagi dari halaman channel.',
});

export const mapFacebookSelectError = (err: unknown) => mapStatusError(err, {
  invalid: FACEBOOK_SELECT_FAILED_COPY,
  session: 'Sesi Anda berakhir. Masuk kembali lalu mulai penghubungan dari halaman channel.',
  payment: FACEBOOK_AUTHORIZE_402_COPY,
  forbidden: 'Pilihan Page tidak cocok dengan sesi ini. Mulai lagi dari halaman channel.',
  upstream: FACEBOOK_UPSTREAM_COPY,
  fallback: 'Page belum dapat dipilih. Mulai lagi dari halaman channel.',
});

export const facebookTwoStepApi = {
  authorize: (configId: string) =>
    apiRequest<unknown>(`${FACEBOOK_CALLBACK_PATH}/authorize?configId=${encodeURIComponent(configId)}`)
      .then((payload): string => {
        const obj = record(payload);
        const url = parseAuthorizeUrl(obj?.url);
        if (!url) throw new ApiError('CONFLICT', 409, 'Alamat authorize tidak tersedia.');
        return url;
      }),
  callback: (code: string, state: string) =>
    apiRequest<unknown>(`${FACEBOOK_CALLBACK_PATH}/callback`, {
      method: 'POST',
      body: { code, state },
    }).then((payload) => {
      const result = normalizeFacebookCallback(payload);
      if (!result) throw new ApiError('INTERNAL_ERROR', 502, 'Daftar Page tidak tersedia.');
      return result;
    }),
  select: (state: string, pageId: string) =>
    apiRequest<unknown>(`${FACEBOOK_CALLBACK_PATH}/select`, {
      method: 'POST',
      body: { state, pageId },
    }).then(() => ({ connected: true as const })),
};

export async function startFacebookConnect(
  configId: string,
  assign: (url: string) => void,
): Promise<void> {
  const url = await facebookTwoStepApi.authorize(configId);
  assign(url);
}
