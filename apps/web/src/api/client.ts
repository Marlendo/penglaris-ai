/**
 * API client tipis untuk backend baru lewat proxy Vite `/api`.
 * - selalu credentials: 'include' (cookie first-party)
 * - unwrap envelope { success, data | code + message, requestId }
 * - pesan backend tidak pernah diteruskan ke UI: kode dipetakan ke pesan kerja
 */

export const API_BASE = '/api';
export const CSRF_COOKIE_NAME = 'csrf_token';
/** Asumsi sementara: nama header CSRF mengikuti konvensi FE lama, perlu rekonsiliasi dengan BE 4a. */
export const CSRF_HEADER_NAME = 'x-csrf-token';

export interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  code?: string;
  message?: string;
  requestId?: string;
}

export type AuthField = 'email' | 'password' | 'name';
export type MappedField = AuthField | 'content' | 'publishDate' | 'title' | 'integrationId';

export function isAuthField(field: MappedField | undefined): field is AuthField {
  return field === 'email' || field === 'password' || field === 'name';
}

export interface MappedError {
  message: string;
  field?: MappedField;
  kind: 'network' | 'unauthorized' | 'validation' | 'not-activated' | 'server';
}

const ERROR_MAP: Record<string, MappedError> = {
  INVALID_CREDENTIALS: {
    message: 'Email atau kata sandi tidak sesuai. Periksa kembali lalu coba lagi.',
    field: 'password',
    kind: 'validation',
  },
  INVALID_EMAIL_OR_PASSWORD: {
    message: 'Email atau kata sandi tidak sesuai. Periksa kembali lalu coba lagi.',
    field: 'password',
    kind: 'validation',
  },
  EMAIL_ALREADY_EXISTS: {
    message: 'Email ini sudah terdaftar. Masuk ke akun Anda atau gunakan email lain.',
    field: 'email',
    kind: 'validation',
  },
  USER_ALREADY_EXISTS: {
    message: 'Email ini sudah terdaftar. Masuk ke akun Anda atau gunakan email lain.',
    field: 'email',
    kind: 'validation',
  },
  VALIDATION_ERROR: {
    message: 'Periksa kembali data yang Anda isi, lalu coba lagi.',
    kind: 'validation',
  },
  PAYMENT_REQUIRED: {
    message:
      'Langganan aktif diperlukan untuk menambah channel. Aktifkan langganan organisasi Anda lalu coba lagi.',
    kind: 'server',
  },
  CONFLICT: {
    message:
      'Perubahan ini bertentangan dengan aturan organisasi, misalnya harus ada setidaknya satu pemilik aktif.',
    kind: 'validation',
  },
  INVALID_INPUT: {
    message: 'Periksa kembali data yang Anda isi, lalu coba lagi.',
    kind: 'validation',
  },
  WEAK_PASSWORD: {
    message: 'Kata sandi terlalu lemah. Gunakan minimal 8 karakter dengan kombinasi huruf dan angka.',
    field: 'password',
    kind: 'validation',
  },
  PASSWORD_TOO_SHORT: {
    message: 'Kata sandi terlalu pendek. Gunakan minimal 8 karakter.',
    field: 'password',
    kind: 'validation',
  },
  INVALID_EMAIL: {
    message: 'Format email belum benar. Periksa kembali lalu coba lagi.',
    field: 'email',
    kind: 'validation',
  },
  ORG_NAME_REQUIRED: {
    message: 'Nama organisasi wajib diisi.',
    field: 'name',
    kind: 'validation',
  },
  ORGANIZATION_NAME_INVALID: {
    message: 'Nama organisasi belum valid. Gunakan nama lain.',
    field: 'name',
    kind: 'validation',
  },
  ORGANIZATION_EXISTS: {
    message: 'Organisasi dengan nama itu sudah ada. Pilih nama lain.',
    field: 'name',
    kind: 'validation',
  },
  POST_CONTENT_REQUIRED: {
    message: 'Isi konten postingan terlebih dahulu.',
    field: 'content',
    kind: 'validation',
  },
  POST_TITLE_TOO_LONG: {
    message: 'Judul terlalu panjang. Gunakan maksimal 255 karakter.',
    field: 'title',
    kind: 'validation',
  },
  POST_PUBLISH_DATE_REQUIRED: {
    message: 'Tentukan waktu terbit untuk postingan yang dijadwalkan.',
    field: 'publishDate',
    kind: 'validation',
  },
  INVALID_PUBLISH_DATE: {
    message: 'Waktu terbit belum valid. Pilih tanggal dan jam yang benar.',
    field: 'publishDate',
    kind: 'validation',
  },
  POST_INTEGRATION_REQUIRED: {
    message: 'Pilih channel terlebih dahulu sebelum menyimpan postingan.',
    field: 'integrationId',
    kind: 'validation',
  },
  INVALID_POST_STATE: {
    message: 'Status postingan tidak dikenali. Pilih status lain lalu coba lagi.',
    kind: 'validation',
  },
  AUTH_TOKEN_INVALID: {
    message:
      'Tautan atau kode tidak valid atau sudah kedaluwarsa. Minta tautan baru lalu coba lagi.',
    kind: 'validation',
  },
  ACCOUNT_NOT_ACTIVATED: {
    message: 'Akun Anda belum diaktifkan. Periksa email untuk tautan aktivasi.',
    kind: 'not-activated',
  },
  USER_NOT_ACTIVATED: {
    message: 'Akun Anda belum diaktifkan. Periksa email untuk tautan aktivasi.',
    kind: 'not-activated',
  },
  NOT_AUTHENTICATED: {
    message: 'Sesi Anda belum aktif. Silakan masuk terlebih dahulu.',
    kind: 'unauthorized',
  },
  UNAUTHENTICATED: {
    message: 'Sesi Anda belum aktif. Silakan masuk terlebih dahulu.',
    kind: 'unauthorized',
  },
  SESSION_EXPIRED: {
    message: 'Sesi Anda telah berakhir. Silakan masuk kembali.',
    kind: 'unauthorized',
  },
  CSRF_INVALID: {
    message: 'Sesi keamanan berakhir. Muat ulang halaman lalu coba lagi.',
    kind: 'validation',
  },
  FORBIDDEN: {
    message: 'Anda tidak memiliki izin untuk mengubah data ini. Hanya pembuat catatan yang dapat mengubah atau menghapusnya.',
    kind: 'validation',
  },
  CSRF_MISSING: {
    message: 'Sesi keamanan berakhir. Muat ulang halaman lalu coba lagi.',
    kind: 'validation',
  },
  RATE_LIMITED: {
    message: 'Terlalu banyak percobaan. Tunggu beberapa saat lalu coba lagi.',
    kind: 'server',
  },
  TOO_MANY_REQUESTS: {
    message: 'Terlalu banyak percobaan. Tunggu beberapa saat lalu coba lagi.',
    kind: 'server',
  },
  NETWORK_ERROR: {
    message: 'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.',
    kind: 'network',
  },
  NOT_FOUND: {
    message: 'Data yang Anda cari tidak ditemukan atau sudah tidak tersedia. Muat ulang lalu coba lagi.',
    kind: 'server',
  },
  SERVER_ERROR: {
    message: 'Layanan sedang tidak dapat diproses. Coba lagi beberapa saat.',
    kind: 'server',
  },
};

const FALLBACK_ERROR: MappedError = {
  message: 'Permintaan belum berhasil diproses. Coba lagi beberapa saat.',
  kind: 'server',
};

/**
 * Memetakan kode envelope (dan status HTTP) ke pesan bahasa pengguna.
 * `message` backend sengaja diabaikan agar tidak pernah tampil mentah di UI.
 */
export function mapApiError(
  code: string | undefined | null,
  status: number,
): MappedError {
  if (code && ERROR_MAP[code]) return ERROR_MAP[code];
  if (status === 401) return ERROR_MAP.NOT_AUTHENTICATED;
  if (status === 402) return ERROR_MAP.PAYMENT_REQUIRED;
  if (status === 403) return ERROR_MAP.CSRF_INVALID;
  if (status === 404) return ERROR_MAP.NOT_FOUND;
  if (status === 409) return ERROR_MAP.CONFLICT;
  if (status === 400 || status === 422) return ERROR_MAP.VALIDATION_ERROR;
  if (status === 429) return ERROR_MAP.RATE_LIMITED;
  if (status >= 500) return ERROR_MAP.SERVER_ERROR;
  return FALLBACK_ERROR;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly field?: MappedError['field'];
  readonly kind: MappedError['kind'];
  /** Hanya untuk percabangan perilaku (mis. konfirmasi kedua), TIDAK pernah dirender. */
  readonly rawMessage?: string;

  constructor(code: string | undefined, status: number, rawMessage?: string) {
    const mapped = mapApiError(code, status);
    super(mapped.message);
    this.name = 'ApiError';
    this.code = code || 'UNKNOWN_ERROR';
    this.status = status;
    this.field = mapped.field;
    this.kind = mapped.kind;
    this.rawMessage = rawMessage;
  }
}

export function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : undefined;
}

/** Penunjuk org aktif dari OrgProvider (bukan store data kedua). */
export const ORG_HEADER_NAME = 'X-Org-Id';
let activeOrgId: string | null = null;

export function setActiveOrgHeader(id: string | null): void {
  activeOrgId = id;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

/** Satu jalur fetch envelope; pemanggil yang butuh `data` mentah dapat membuka envelope sendiri. */
export async function apiFetchEnvelope<T>(
  path: string,
  options: RequestOptions = {},
): Promise<{ status: number; payload: ApiEnvelope<T> | undefined }> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (activeOrgId) headers[ORG_HEADER_NAME] = activeOrgId;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') {
    const csrf = readCookie(CSRF_COOKIE_NAME);
    if (csrf) headers[CSRF_HEADER_NAME] = csrf;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: 'include',
      headers,
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', 0);
  }

  let payload: ApiEnvelope<T> | undefined;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError(undefined, response.status);
  }
  return { status: response.status, payload };
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { status, payload } = await apiFetchEnvelope<T>(path, options);
  if (payload?.success === true || (status >= 200 && status < 300 && payload && 'data' in payload)) {
    return payload.data as T;
  }
  throw new ApiError(payload?.code, status, payload?.message);
}

/**
 * Unggahan multipart: Content-Type boundary ditetapkan browser, bukan di sini.
 * Cookie + CSRF dan pemetaan error mengikuti apiRequest.
 */
export async function apiUpload<T>(path: string, formData: FormData): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (activeOrgId) headers[ORG_HEADER_NAME] = activeOrgId;
  const csrf = readCookie(CSRF_COOKIE_NAME);
  if (csrf) headers[CSRF_HEADER_NAME] = csrf;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: formData,
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', 0);
  }

  let payload: ApiEnvelope<T> | undefined;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError(undefined, response.status);
  }
  if (payload?.success === true || (response.ok && payload && 'data' in payload)) {
    return payload.data as T;
  }
  throw new ApiError(payload?.code, response.status, payload?.message);
}
