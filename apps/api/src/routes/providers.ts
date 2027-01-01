import { Hono } from 'hono';
import { and, eq, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { featuredProviders, integrations } from '@penglaris/db';
import type { AppEnv } from '../lib/context';
import { success } from '../lib/envelope';
import { authGuard } from '../middleware/auth-guard';
import { resolveOrgContext } from '../lib/org-context';
import { CHANNEL_ENV_MAPPINGS } from '../lib/channel-env-map';
import {
  assertProviderWritable,
  PROVIDER_DOMAINS,
  type ProviderDomain,
  type ProviderStatus,
} from '../lib/provider-lifecycle';

interface CatalogEntry {
  providerId: string;
  domain: ProviderDomain;
  status: ProviderStatus;
  featured: boolean;
  sortOrder: number;
}

export function createProviderRoute(deps: { db: LocalDbClient; jwtSecret?: string }) {
  const route = new Hono<AppEnv>();
  const requireAuth = authGuard({ db: deps.db, jwtSecret: deps.jwtSecret });

  // Katalog read-only terautentikasi (AGENTS.md: GET /providers/catalog?domain=,
  // unknown domain → 400). Status lifecycle minimum: 'active' — status
  // preview/deprecated/retired hidup di paket provider lama, bukan di schema DB.
  route.get('/providers/catalog', requireAuth, async (c) => {
    const requested = c.req.query('domain');
    if (requested && !PROVIDER_DOMAINS.includes(requested as ProviderDomain)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Domain provider tidak dikenali.');
    }
    const domainFilter = requested as ProviderDomain | undefined;
    const orgId = c.get('orgId') ?? (await resolveOrgContext(c, deps.db).catch(() => undefined));

    const entries = new Map<string, CatalogEntry>();
    const upsert = (entry: CatalogEntry) => {
      const key = `${entry.domain}/${entry.providerId}`;
      const existing = entries.get(key);
      if (!existing || (entry.featured && !existing.featured)) {
        entries.set(key, entry);
      }
    };

    const featuredRows = deps.db.select().from(featuredProviders).all();
    for (const row of featuredRows) {
      if (!PROVIDER_DOMAINS.includes(row.domain as ProviderDomain)) continue;
      if (domainFilter && row.domain !== domainFilter) continue;
      upsert({
        providerId: row.providerId,
        domain: row.domain as ProviderDomain,
        status: 'active',
        featured: true,
        sortOrder: row.sortOrder,
      });
    }

    if (!domainFilter || domainFilter === 'social') {
      for (const mapping of CHANNEL_ENV_MAPPINGS) {
        upsert({
          providerId: mapping.identifier,
          domain: 'social',
          status: 'active',
          featured: false,
          sortOrder: 0,
        });
      }
      if (orgId) {
        const connected = deps.db
          .select({ providerIdentifier: integrations.providerIdentifier })
          .from(integrations)
          .where(and(eq(integrations.organizationId, orgId), isNull(integrations.deletedAt)))
          .all();
        for (const row of connected) {
          upsert({
            providerId: row.providerIdentifier,
            domain: 'social',
            status: 'active',
            featured: false,
            sortOrder: 0,
          });
        }
      }
    }

    const catalog = Array.from(entries.values())
      .filter((entry) => {
        assertProviderWritable(entry.status);
        return true;
      })
      .sort((a, b) => b.sortOrder - a.sortOrder || a.providerId.localeCompare(b.providerId));

    return success(c, { providers: catalog });
  });

  return route;
}
