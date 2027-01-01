import type { Context } from 'hono';
import type { ApiErrorCode, ErrorEnvelope, SuccessEnvelope } from '@penglaris/domain';

export type AppContext = Context<{ Variables: { requestId: string } }>;

export function getRequestId(c: AppContext): string {
  return c.get('requestId') ?? 'unknown';
}

/** Membungkus respons sukses secara konsisten; tidak membocorkan detail internal. */
export function success<T>(
  c: AppContext,
  data: T,
  options: { status?: 200 | 201 | 202; message?: string } = {},
): Response {
  const body: SuccessEnvelope<T> = {
    success: true,
    data,
    ...(options.message ? { message: options.message } : {}),
    requestId: getRequestId(c),
  };
  return c.json(body, options.status ?? 200);
}

/** Membungkus respons error dengan pesan bahasa pengguna saja. */
export function failure(
  c: AppContext,
  status: number,
  code: ApiErrorCode,
  message: string,
): Response {
  const body: ErrorEnvelope = {
    success: false,
    code,
    message,
    requestId: getRequestId(c),
  };
  return c.json(body, status as 400);
}
