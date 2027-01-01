import { Hono } from 'hono';
import { success, type AppContext } from '../lib/envelope';

export const healthRoute = new Hono<{ Variables: { requestId: string } }>();

healthRoute.get('/health', (c: AppContext) => success(c, { status: 'ok', service: 'penglaris-api' }));
