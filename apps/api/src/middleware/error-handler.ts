import { HTTPException } from 'hono/http-exception';
import { ZodError } from 'zod';
import { AppError, type ApiErrorCode } from '@penglaris/domain';
import { failure, getRequestId, type AppContext } from '../lib/envelope';

const GENERIC_MESSAGES: Record<ApiErrorCode, string> = {
  VALIDATION_ERROR: 'Data yang dikirim tidak valid. Periksa kembali isian Anda.',
  UNAUTHORIZED: 'Silakan masuk terlebih dahulu untuk melanjutkan.',
  FORBIDDEN: 'Anda tidak memiliki izin untuk melakukan tindakan ini.',
  PAYMENT_REQUIRED: 'Langganan aktif diperlukan untuk memakai fitur ini.',
  NOT_FOUND: 'Data yang Anda cari tidak ditemukan.',
  CONFLICT: 'Data tersebut sudah ada atau bentrok dengan catatan lain.',
  RATE_LIMITED: 'Terlalu banyak permintaan. Silakan coba beberapa saat lagi.',
  INTERNAL_ERROR: 'Terjadi kesalahan pada server. Silakan coba lagi nanti.',
};

/** Titik terpusat untuk mengubah error menjadi envelope yang aman bagi pengguna. */
export function handleError(error: Error, c: AppContext): Response {
  if (error instanceof AppError) {
    return failure(c, error.status, error.code, error.message);
  }

  if (error instanceof ZodError) {
    return failure(c, 400, 'VALIDATION_ERROR', GENERIC_MESSAGES.VALIDATION_ERROR);
  }

  if (error instanceof HTTPException) {
    const code: ApiErrorCode =
      error.status === 401
        ? 'UNAUTHORIZED'
        : error.status === 403
          ? 'FORBIDDEN'
          : error.status === 402
            ? 'PAYMENT_REQUIRED'
            : error.status === 404
              ? 'NOT_FOUND'
              : error.status === 409
                ? 'CONFLICT'
                : error.status === 429
                  ? 'RATE_LIMITED'
                  : 'INTERNAL_ERROR';
    return failure(c, error.status, code, GENERIC_MESSAGES[code]);
  }

  // Detail teknis hanya dicatat di sisi server (tanpa body/secret/PII).
  console.error(`[${getRequestId(c)}] ${error.name}`);
  return failure(c, 500, 'INTERNAL_ERROR', GENERIC_MESSAGES.INTERNAL_ERROR);
}
