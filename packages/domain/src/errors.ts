export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'PAYMENT_REQUIRED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

/** Envelope sukses yang dikonsumsi klien. */
export interface SuccessEnvelope<T> {
  success: true;
  data: T;
  message?: string;
  requestId: string;
}

/** Envelope error: hanya pesan bahasa pengguna, tanpa detail internal. */
export interface ErrorEnvelope {
  success: false;
  code: ApiErrorCode;
  message: string;
  requestId: string;
}

export type ApiEnvelope<T> = SuccessEnvelope<T> | ErrorEnvelope;

/** Error domain dengan status HTTP dan pesan aman untuk pengguna akhir. */
export class AppError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;

  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}
