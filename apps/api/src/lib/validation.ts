import type { ZodType } from 'zod';
import { AppError } from '@penglaris/domain';
import type { AppContext } from './envelope';

/**
 * Memvalidasi JSON body dengan Zod. `.strict()` menolak field tak dikenal
 * (padanan forbidNonWhitelisted), lalu mengembalikan pesan generik aman.
 */
export async function parseJson<T>(c: AppContext, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data yang dikirim tidak valid. Periksa kembali isian Anda.');
  }

  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Data yang dikirim tidak valid. Periksa kembali isian Anda.');
  }
  return result.data;
}
