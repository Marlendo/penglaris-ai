import { Hono } from 'hono';
import { z } from 'zod';
import { success, type AppContext } from '../lib/envelope';
import { parseJson } from '../lib/validation';

const echoSchema = z
  .object({
    message: z.string().min(1).max(200),
    count: z.number().int().min(1).max(10).optional(),
  })
  .strict();

export const echoRoute = new Hono<{ Variables: { requestId: string } }>();

echoRoute.post('/echo', async (c: AppContext) => {
  const body = await parseJson(c, echoSchema);
  return success(c, { message: body.message, count: body.count ?? 1 });
});
