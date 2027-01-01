import { AI_PROVIDER_CATALOG } from '../lib/ai-provider-catalog';
import { CHANNEL_ENV_MAPPINGS } from '../lib/channel-env-map';
import { storageAdapterCatalog } from '../lib/storage-adapter-catalog';
import { commsCatalog, contentPackCatalog, vpnCatalog } from '../lib/extended-config-catalogs';
import { STUDIO_DESCRIPTOR_CATALOG } from '../lib/studio-descriptor-registry';
/**
 * Daftar domain otoritatif untuk path ini = kernel legacy
 * (`libraries/providers/kernel/src/identity.ts:20-35`): `shortlink` &
 * `contentpack` (tanpa tanda hubung). Catatan: `lib/provider-lifecycle.ts:6-10`
 * memakai slug `short-link` / `content-pack` untuk lifecycle config; modul itu
 * tidak diubah agar tidak mengganggu phase lain.
 */
export const CATALOG_DOMAINS = [
  'ai', 'media', 'storage', 'shortlink', 'social', 'vpn',
  'contentpack', 'email', 'auth', 'comms', 'payments',
] as const;
export type CatalogDomain = (typeof CATALOG_DOMAINS)[number];

export interface UnifiedCatalogEntry {
  providerId: string;
  domain: CatalogDomain;
  displayName?: string;
  version?: string;
  lifecycle?: string;
  status?: string;
  mediaCategories?: string[];
  featured: boolean;
  sortOrder: number | null;
}

export interface UnifiedCatalogDeps {
  featured: ReadonlyMap<string, number>;
  connectedSocialIds?: readonly string[];
}

/**
 * Katalog terpadu read-only `GET /providers/catalog?domain=` (phase 4ah).
 * Otoritas daftar domain: `PROVIDER_DOMAINS` di kernel lama
 * (`libraries/providers/kernel/src/identity.ts:20-35`), identik dengan
 * `apps/api/src/lib/provider-lifecycle.ts`. Gate auth-only
 * (`providers.controller.ts:38-41`), domain tak dikenal → 400 (`:30-36`),
 * tanpa `?domain=` → semua domain (`provider-catalog.service.ts:36`).
 *
 * Setiap field hanya diisi bila sumber katalog port menyediakannya; domain
 * tanpa sumber mengembalikan `[]` (perilaku `listManifests(domain)` lama bila
 * kernel tidak memuat manifest domain itu), TIDAK mengarang entri. Tidak ada
 * kredensial, nama env var, atau nilai env yang dikembalikan.
 */
export class UnifiedProviderCatalogService {
  constructor(private readonly catalogs = {
    ai: AI_PROVIDER_CATALOG,
    studios: STUDIO_DESCRIPTOR_CATALOG,
    storage: () => storageAdapterCatalog(),
    comms: () => commsCatalog(),
    vpn: () => vpnCatalog(),
    contentpack: () => contentPackCatalog(),
  }) {}

  build(domainFilter: CatalogDomain | undefined, deps: UnifiedCatalogDeps): UnifiedCatalogEntry[] {
    const featuredOf = (domain: CatalogDomain, providerId: string) =>
      deps.featured.has(`${domain}/${providerId}`) || deps.featured.has(providerId);
    const sortOf = (domain: CatalogDomain, providerId: string) =>
      deps.featured.get(`${domain}/${providerId}`) ?? deps.featured.get(providerId) ?? null;

    const result: UnifiedCatalogEntry[] = [];
    const emit = (domain: CatalogDomain, providerId: string, extra: Partial<UnifiedCatalogEntry> = {}) => {
      result.push({
        providerId,
        domain,
        featured: featuredOf(domain, providerId),
        sortOrder: sortOf(domain, providerId),
        ...extra,
      });
    };

    const domains = domainFilter ? [domainFilter] : CATALOG_DOMAINS;
    for (const domain of domains) {
      switch (domain) {
        case 'ai':
          // 31 provider dari metadata domain ai (lib/ai-provider-catalog.ts:54).
          for (const entry of this.catalogs.ai) {
            emit('ai', entry.providerId, {
              displayName: entry.name,
              version: entry.version,
              lifecycle: entry.lifecycle,
            });
          }
          break;

        case 'media':
          // 34 studio descriptor-driven dari registry generated 4ag.
          // 6 stock providers sengaja TIDAK masuk: di luar versioning kernel
          // (AGENTS.md; agents/providers/media.md:199-201).
          for (const studio of this.catalogs.studios) {
            emit('media', studio.provider, {
              displayName: studio.displayName,
              mediaCategories: [...studio.mediaCategories],
            });
          }
          break;

        case 'storage':
          // 14 adapter (lib/storage-adapter-catalog.ts:46).
          for (const entry of this.catalogs.storage()) {
            emit('storage', entry.providerId, { displayName: entry.label });
          }
          break;

        case 'comms':
          for (const entry of this.catalogs.comms()) {
            emit('comms', entry.identifier, { displayName: entry.name });
          }
          break;

        case 'vpn':
          for (const entry of this.catalogs.vpn()) {
            emit('vpn', entry.identifier, { displayName: entry.name });
          }
          break;

        case 'contentpack':
          for (const entry of this.catalogs.contentpack()) {
            emit('contentpack', entry.identifier, { displayName: entry.name });
          }
          break;

        case 'social':
          // Perilaku 4c/4k dipertahankan persis: featured DB + env OAuth mapping
          // + integrasi terhubung org, tanpa nilai kredensial.
          for (const [key] of deps.featured) {
            if (key.startsWith('social/')) emit('social', key.slice('social/'.length), { status: 'active' });
          }
          for (const mapping of CHANNEL_ENV_MAPPINGS) {
            emit('social', mapping.identifier, { status: 'active' });
          }
          for (const id of deps.connectedSocialIds ?? []) {
            emit('social', id, { status: 'active' });
          }
          break;

        // Domain dikenal kernel namun belum punya sumber katalog di port ini.
        case 'shortlink':
        case 'email':
        case 'auth':
        case 'payments':
          break;
      }
    }

    // Dedup per (domain, providerId), featured menang; urutan stabil.
    const unique = new Map<string, UnifiedCatalogEntry>();
    for (const entry of result) {
      const key = `${entry.domain}/${entry.providerId}`;
      const existing = unique.get(key);
      if (!existing || (entry.featured && !existing.featured)) unique.set(key, entry);
    }
    return Array.from(unique.values()).sort(
      (a, b) => (b.sortOrder ?? 0) - (a.sortOrder ?? 0) || a.providerId.localeCompare(b.providerId),
    );
  }
}
