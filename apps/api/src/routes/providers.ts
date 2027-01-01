import { Hono } from 'hono';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { featuredProviders, integrations } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { authGuard } from '../middleware/auth-guard';
import { resolveOrgContext } from '../lib/org-context';
import {
  CATALOG_DOMAINS,
  UnifiedProviderCatalogService,
  type CatalogDomain,
} from '../services/unified-provider-catalog-service';

const querySchema = z.object({
  // `?domain=` (kosong) diperlakukan sama seperti tanpa domain (controller :30).
  domain: z.enum(CATALOG_DOMAINS).or(z.literal('')).optional()
    .transform((value) => (value ? (value as CatalogDomain) : undefined)),
}).strict();

/**
 * Katalog terpadu read-only (phase 4ah). Gate auth-only mengikuti
 * `ProvidersController.catalog` (`providers.controller.ts:38-41`), domain tak
 * dikenal → 400 (`:30-36`), tanpa `?domain=` → semua domain
 * (`provider-catalog.service.ts:36`). Tanpa RBAC/billing, tanpa outbound,
 * tanpa kredensial.
 */
export function createProviderRoute(deps: {
  db: LocalDbClient;
  jwtSecret?: string;
  catalogService?: UnifiedProviderCatalogService;
}) {
  const route = new Hono<AppEnv>();
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });
  const catalog = deps.catalogService ?? new UnifiedProviderCatalogService();

  route.get('/providers/catalog', requireAuth, async (c) => {
    const parsed = querySchema.safeParse(c.req.query());
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Domain provider tidak dikenali.');
    }
    const orgId = c.get('orgId') ?? (await resolveOrgContext(c, deps.db).catch(() => undefined));
    const featured = new Map<string, number>();
    for (const row of deps.db.select().from(featuredProviders).all()) {
      if ((CATALOG_DOMAINS as readonly string[]).includes(row.domain)) {
        featured.set(`${row.domain}/${row.providerId}`, row.sortOrder);
      }
    }
    const connectedSocialIds = orgId
      ? deps.db
        .select({ providerIdentifier: integrations.providerIdentifier })
        .from(integrations)
        .where(and(eq(integrations.organizationId, orgId), isNull(integrations.deletedAt)))
        .all()
        .map((row) => row.providerIdentifier)
      : [];

    return success(c, {
      providers: catalog.build(parsed.data.domain, { featured, connectedSocialIds }),
    });
  });

  return route;
}
