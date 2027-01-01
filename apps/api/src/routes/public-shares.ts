import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { LocalDbClient } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { PublicShareRateLimiter } from '../lib/public-rate-limit';
import { PublicShareService } from '../services/public-share-service';

function safeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._ -]/g, '_').replace(/["\\\r\n]/g, '_').slice(0, 120) || 'preview';
}

function clientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return (
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    c.req.header('x-real-ip') ||
    'local'
  );
}

/**
 * Endpoint publik token-scoped: tanpa auth, rate-limit in-memory per token+IP,
 * Cache-Control private/no-store, log hanya status + nama endpoint (tanpa token).
 * Respons sukses adalah JSON whitelist mentah agar sesuai hook FE & controller lama;
 * error memakai envelope existing lewat handleError.
 */
export function createPublicShareRoute(deps: {
  db: LocalDbClient;
  rateLimiter?: PublicShareRateLimiter;
}) {
  const route = new Hono<AppEnv>();
  const service = new PublicShareService(deps.db);
  const limiter = deps.rateLimiter ?? new PublicShareRateLimiter();

  const guard = (endpoint: string) =>
    createMiddleware<AppEnv>(async (c, next) => {
      c.header('Cache-Control', 'private, no-store');
      await next();
      // Token tidak pernah dicatat di log; hanya nama endpoint + status.
      console.info(`[public-share] endpoint=${endpoint} status=${c.res.status}`);
    });

  const throttle = (endpoint: string) =>
    createMiddleware<AppEnv>(async (c, next) => {
      limiter.assertAllowed(endpoint, c.req.param('token') ?? '', clientIp(c));
      await next();
    });

  route.get(
    '/public/analytics-report/:token',
    guard('analytics-report'),
    throttle('analytics-report'),
    (c) => c.json(service.analyticsReport(c.req.param('token') ?? '')),
  );

  route.get(
    '/public/campaign-report/:token',
    guard('campaign-report'),
    throttle('campaign-report'),
    (c) => c.json(service.campaignReport(c.req.param('token') ?? '')),
  );

  route.get(
    '/public/design-share/:token',
    guard('design-share'),
    throttle('design-share'),
    (c) => c.json(service.designMetadata(c.req.param('token') ?? '')),
  );

  route.get(
    '/public/design-share/:token/preview',
    guard('design-share-preview'),
    throttle('design-share-preview'),
    async (c) => {
      const result = await service.designPreviewBlob(c.req.param('token') ?? '');
      return new Response(new Uint8Array(result.bytes), {
        headers: {
          'Content-Type': result.mimeType,
          'Content-Length': String(result.bytes.byteLength),
          'Content-Disposition': `inline; filename="${safeFilename(result.name)}"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store',
        },
      });
    },
  );

  return route;
}
