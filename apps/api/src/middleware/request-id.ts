import { createMiddleware } from 'hono/factory';

/** Menyediakan ID korelasi untuk setiap permintaan memakai Web Standards. */
export const requestIdMiddleware = createMiddleware<{
  Variables: { requestId: string };
}>(async (c, next) => {
  const incoming = c.req.header('X-Request-Id');
  const requestId =
    incoming && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming)
      ? incoming
      : crypto.randomUUID();

  c.set('requestId', requestId);
  c.header('X-Request-Id', requestId);
  await next();
});
