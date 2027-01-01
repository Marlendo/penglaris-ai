import { ApiError } from './client';
import {
  buildCreateIntegrationInput,
  integrationApi,
  type CreateChannelFieldErrors,
} from './integrations';

/** Identifier persis dari `bluesky-publisher.ts` (G5, 4aw). */
export const BLUESKY_PROVIDER_IDENTIFIER = 'bluesky';

export const BLUESKY_CAPABILITY_COPY =
  'Bluesky menerbitkan postingan teks hingga 300 karakter; media belum tersedia.';
export const BLUESKY_APP_PASSWORD_HELP_COPY =
  'Buat app password di pengaturan Bluesky Anda. App password disimpan terenkripsi dan hanya dipakai server untuk masuk.';
export const BLUESKY_HANDLE_REQUIRED_COPY = 'Masukkan handle Bluesky terlebih dahulu.';
export const BLUESKY_APP_PASSWORD_REQUIRED_COPY = 'Masukkan app password Bluesky terlebih dahulu.';
export const BLUESKY_CONNECTED_NOTE_COPY =
  'Kredensial tidak dapat diganti dari halaman ini pada fase ini.';

export const BLUESKY_HANDLE_MAX_CHARS = 256;
export const BLUESKY_APP_PASSWORD_MAX_CHARS = 1024;

/** Bentuk token yang diharapkan `BlueskyPublisher.parseStored` setelah dekripsi v2:. */
export interface BlueskyStoredCredentials {
  readonly identifier: string;
  readonly password: string;
}

/** Body create persis `createIntegrationSchema` 4c; `customInstanceDetails` tetap null. */
export function buildBlueskyCreateInput(handle: string, password: string) {
  const identifier = handle.trim();
  return buildCreateIntegrationInput({
    name: identifier,
    providerIdentifier: BLUESKY_PROVIDER_IDENTIFIER,
    token: buildBlueskyToken(identifier, password),
  });
}

/** Baca app password dari input tidak terkontrol lalu hapus segera dari DOM; bukan state persisten. */
export function takeBlueskyPassword(input: { value: string } | null): string {
  const password = input?.value ?? '';
  if (input) input.value = '';
  return password;
}

export function buildBlueskyToken(handle: string, password: string): string {
  const credentials: BlueskyStoredCredentials = {
    identifier: handle.trim(),
    password,
  };
  return JSON.stringify(credentials);
}

export function validateBlueskyCredentials(
  handle: string,
  password: string,
): CreateChannelFieldErrors {
  const identifier = handle.trim();
  const errors: CreateChannelFieldErrors = {};
  if (!identifier) errors.name = BLUESKY_HANDLE_REQUIRED_COPY;
  else if (identifier.length > BLUESKY_HANDLE_MAX_CHARS) {
    errors.name = 'Handle Bluesky maksimal 256 karakter.';
  }
  if (!password) errors.token = BLUESKY_APP_PASSWORD_REQUIRED_COPY;
  else if (password.length > BLUESKY_APP_PASSWORD_MAX_CHARS) {
    errors.token = 'App password maksimal 1024 karakter.';
  }
  if (buildBlueskyToken(identifier, password).length > 4096) {
    errors.token = 'Kredensial terlalu panjang untuk disimpan.';
  }
  return errors;
}

/** Hanya kode status yang dipetakan; pesan BE mentah, handle, dan password tidak dirender. */
export function mapBlueskyCreateError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 400) {
      return 'Periksa kembali handle Bluesky dan app password Anda, lalu coba lagi.';
    }
    if (err.status === 401) {
      return 'Sesi Anda berakhir. Masuk kembali lalu coba lagi.';
    }
    if (err.status === 402) {
      return 'Langganan aktif diperlukan untuk menambah channel Bluesky.';
    }
    if (err.status === 403) {
      return 'Anda tidak memiliki izin untuk menambahkan channel organisasi ini.';
    }
    if (err.status === 409) {
      return 'Channel Bluesky dengan handle ini sudah terhubung. Muat ulang daftar channel atau gunakan handle lain.';
    }
    if (err.status >= 500) {
      return 'Layanan belum dapat menyimpan channel Bluesky. Coba lagi nanti.';
    }
  }
  return 'Channel Bluesky belum dapat disimpan. Coba lagi.';
}

export const blueskyConnectApi = {
  /** Tulis kredensial lewat POST /integrations existing, bukan endpoint/OAuth baru. */
  create: (handle: string, password: string) =>
    integrationApi.create(buildBlueskyCreateInput(handle, password)),
};
