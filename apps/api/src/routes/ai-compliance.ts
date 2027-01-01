import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { LocalDbClient } from '@penglaris/db';
import type { AiCatalogEntry } from '../lib/ai-provider-catalog';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { resolveOrgContext } from '../lib/org-context';
import type { SafeFetchDeps } from '../lib/safe-fetch';
import { parseJson } from '../lib/validation';
import { authGuard } from '../middleware/auth-guard';
import { AiComplianceService } from '../services/ai-compliance-service';

/**
 * DTO strict `{content}` (B4): trim adalah transformasi nilai yang dikirim,
 * batas 1..4000 diukur PASCA-trim. Field asing → 400 generik tanpa refleksi.
 */
const complianceSchema = z.object({
  content: z.string().transform((value) => value.trim()).pipe(z.string().min(1).max(4000)),
}).strict();

export interface AiComplianceRouteDeps {
  db: LocalDbClient;
  jwtSecret?: string;
  encryptionKey?: string;
  /** Satu instance bersama per aplikasi (bukan per-request) — B7. */
  service?: AiComplianceService;
  /** Test-only injeksi transport/katalog/clock/himpunan aktivasi B14. */
  egress?: SafeFetchDeps;
  catalogMap?: ReadonlyMap<string, AiCatalogEntry>;
  clock?: () => number;
  liveProviders?: ConstructorParameters<typeof AiComplianceService>[0]['liveProviders'];
}

/**
 * Satu-satunya permukaan template pilot: POST /ai/compliance.
 * Gate auth+org+CSRF global tanpa RBAC/billingGuard (ratifikasi PM B12/§7);
 * pagar throttle/caps/AI-off/error jujur berada di dalam service (B6/B7/B8).
 */
export function createAiComplianceRoute(deps: AiComplianceRouteDeps) {
  const route = new Hono<AppEnv>();
  const service =
    deps.service ??
    new AiComplianceService({
      db: deps.db,
      encryptionKey: deps.encryptionKey,
      egress: deps.egress,
      catalogMap: deps.catalogMap,
      clock: deps.clock,
      liveProviders: deps.liveProviders,
    });
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });

  route.post('/ai/compliance', requireAuth, bindContextOrg, async (c) => {
    const body = await parseJson(c, complianceSchema);
    return success(
      c,
      await service.checkCompliance({
        orgId: c.get('orgId')!,
        userId: c.get('user')!.id,
        content: body.content,
      }),
    );
  });

  return route;
}
