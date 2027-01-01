import { AppError } from '@penglaris/domain';
import { STUDIO_DESCRIPTOR_CATALOG } from '../lib/studio-descriptor-registry';

export interface StudioCatalogQuery {
  query?: string;
  category?: string;
  operation?: 'video' | 'image' | 'audio';
}

/**
 * Katalog metadata studio read-only (phase 4ag), sumber tunggal
 * `STUDIO_DESCRIPTOR_CATALOG` (`lib/studio-descriptor-registry.ts`) yang
 * diturunkan persis dari `STUDIO_DESCRIPTOR_REGISTRY` generated
 * (`studio-descriptor-fields.generated.ts:21`) + `metadata.ts` tiap provider.
 *
 * Field descriptor yang tersedia di artefak generated hanya `{ name, type }`
 * (label/required/default/opsi hidup di `descriptor.ts` frontend, bukan di
 * registry BE). Tidak ada kredensial, model dynamic, atau eksekusi/generasi.
 */
export class StudioCatalogService {
  list(filters: StudioCatalogQuery = {}) {
    const term = filters.query?.trim().toLowerCase() ?? '';
    const studios = STUDIO_DESCRIPTOR_CATALOG.filter((entry) => {
      if (term && !entry.provider.toLowerCase().includes(term)
        && !entry.displayName.toLowerCase().includes(term)) return false;
      if (filters.category && !entry.mediaCategories.includes(filters.category)) return false;
      if (filters.operation && !entry.tabs.some((tab) => tab.operation === filters.operation)) return false;
      return true;
    });
    return { studios, total: studios.length };
  }

  get(id: string) {
    const entry = STUDIO_DESCRIPTOR_CATALOG.find((s) => s.provider === id);
    if (!entry) throw new AppError(404, 'NOT_FOUND', 'Studio tidak ditemukan.');
    return entry;
  }
}
