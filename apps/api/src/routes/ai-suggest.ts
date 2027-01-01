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
import { AiSuggestService } from '../services/ai-suggest-service';

/** DTO strict hanya `{prefix}`: caller tidak dapat menyuntik provider/model/system/tools/stream (A5). */
const suggestSchema = z.object({ prefix: z.string().min(1).max(4000) }).strict();

export interface AiSuggestRouteDeps {
  db: LocalDbClient;
  jwtSecret?: string;
  encryptionKey?: string;
  /** Satu instance bersama per aplikasi (bukan per-request) — A9. */
  service?: AiSuggestService;
  /** Test-only injeksi transport/katalog/clock; produksi memakai default aman. */
  egress?: SafeFetchDeps;
  catalogMap?: ReadonlyMap<string, AiCatalogEntry>;
  clock?: () => number;
}

/**
 * Satu-satunya permukaan AI pilot: POST /ai/suggest.
 * Gate auth+org+CSRF global tanpa RBAC/billingGuard (ratifikasi PM),
 * pagar throttle/caps/AI-off berada di dalam service (A12/A13).
 */
export function createAiSuggestRoute(deps: AiSuggestRouteDeps) {
  const route = new Hono<AppEnv>();
  const service =
    deps.service ??
    new AiSuggestService({
      db: deps.db,
      encryptionKey: deps.encryptionKey,
      egress: deps.egress,
      catalogMap: deps.catalogMap,
      clock: deps.clock,
    });
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const bindContextOrg = createMiddleware<AppEnv>(async (c, next) => {
    c.set('orgId', await resolveOrgContext(c, deps.db));
    await next();
  });

  route.post('/ai/suggest', requireAuth, bindContextOrg, async (c) => {
    const body = await parseJson(c, suggestSchema);
    return success(
      c,
      await service.suggest({
        orgId: c.get('orgId')!,
        userId: c.get('user')!.id,
        prefix: body.prefix,
      }),
    );
  });

  return route;
}
