import { Hono } from 'hono';
import { AppError } from '@penglaris/domain';
import { failure, type AppContext } from './lib/envelope';
import { requestIdMiddleware } from './middleware/request-id';
import { handleError } from './middleware/error-handler';
import { healthRoute } from './routes/health';
import { echoRoute } from './routes/echo';

export type ApiEnv = { Variables: { requestId: string } };

export function createApp(): Hono<ApiEnv> {
  const app = new Hono<ApiEnv>();

  app.use('*', requestIdMiddleware);
  app.route('/', healthRoute);
  app.route('/', echoRoute);

  app.notFound((c: AppContext) =>
    failure(c, 404, 'NOT_FOUND', 'Halaman atau layanan yang Anda cari tidak ditemukan.'),
  );
  app.onError(handleError);

  return app;
}
