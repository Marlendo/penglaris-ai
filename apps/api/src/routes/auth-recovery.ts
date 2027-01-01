import { Hono } from 'hono';
import { z } from 'zod';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { parseJson } from '../lib/validation';
import { AuthRecoveryService } from '../services/auth-recovery-service';

const emailSchema = z.object({ email: z.string().trim().email().max(255) }).strict();
const resetSchema = z
  .object({
    token: z.string().min(5).max(512),
    password: z.string().min(3).max(256),
    repeatPassword: z.string().min(3).max(256).optional(),
  })
  .strict();
const activateSchema = z.object({ code: z.string().min(5).max(512) }).strict();

function clientIp(c: Parameters<typeof success>[0]): string | undefined {
  const forwarded = c.req.header('x-forwarded-for');
  return forwarded?.split(',')[0]?.trim() || c.req.header('x-real-ip') || undefined;
}

export function createAuthRecoveryRoute(deps: {
  db: LocalDbClient;
  service?: AuthRecoveryService;
}) {
  const route = new Hono<AppEnv>();
  const service = deps.service ?? new AuthRecoveryService(deps.db);

  // Anti-enumerasi: selalu 200 + pesan generik, baik email terdaftar maupun tidak.
  route.post('/auth/forgot', async (c) => {
    const body = await parseJson(c, emailSchema);
    const { message } = await service.forgot(body.email, clientIp(c));
    return success(c, { success: true, message });
  });

  route.post('/auth/reset-password', async (c) => {
    const body = await parseJson(c, resetSchema);
    if (body.repeatPassword !== undefined && body.repeatPassword !== body.password) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Konfirmasi kata sandi tidak sesuai.');
    }
    return success(c, await service.resetPassword(body.token, body.password));
  });

  route.post('/auth/resend-activation', async (c) => {
    const body = await parseJson(c, emailSchema);
    const { message } = await service.resendActivation(body.email, clientIp(c));
    return success(c, { success: true, message });
  });

  route.post('/auth/activate', async (c) => {
    const body = await parseJson(c, activateSchema);
    return success(c, await service.activate(body.code));
  });

  return route;
}
