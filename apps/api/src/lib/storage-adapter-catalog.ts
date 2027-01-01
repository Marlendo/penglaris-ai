import { STORAGE_PROVIDER_TYPES, type StorageProviderType } from '@penglaris/db';
import { assertProviderWritable, type ProviderStatus } from './provider-lifecycle';

/**
 * Katalog read-only adapter storage yang TERBACA dari kode & doc:
 * - `agents/providers/storage.md:88-95` (11 factory `makeS3StorageModule`
 *   + 3 bespoke: cloudflare-r2, local, medialocker)
 * - `apps/frontend/src/components/settings/storage/storage.tab.tsx:99-115`
 *   (label UI yang sudah ada)
 * - `packages/db/src/schema/enums.ts:3-18` (`STORAGE_PROVIDER_TYPES`, 14 nilai)
 * Tidak ada adapter di luar 14 ini yang didaftarkan.
 */
export interface StorageAdapterCatalogEntry {
  type: StorageProviderType;
  providerId: string;
  label: string;
  implementation: 'local' | 's3-factory' | 'bespoke';
  status: ProviderStatus;
  featured: boolean;
  sortOrder: number | null;
}

const LABELS: Record<StorageProviderType, string> = {
  LOCAL: 'Local Storage',
  S3: 'AWS S3',
  CLOUDFLARE_R2: 'Cloudflare R2',
  BACKBLAZE_B2: 'Backblaze B2',
  IDRIVE_E2: 'IDrive e2',
  WASABI: 'Wasabi',
  DIGITALOCEAN_SPACES: 'DigitalOcean Spaces',
  HETZNER: 'Hetzner Object Storage',
  STORJ: 'Storj',
  SCALEWAY: 'Scaleway',
  VULTR: 'Vultr Object Storage',
  LINODE: 'Linode / Akamai',
  S3_COMPATIBLE: 'S3-Compatible',
  MEDIALOCKER: 'MediaLocker',
};

const S3_FACTORY = new Set<StorageProviderType>([
  'S3', 'BACKBLAZE_B2', 'IDRIVE_E2', 'WASABI', 'DIGITALOCEAN_SPACES',
  'HETZNER', 'STORJ', 'SCALEWAY', 'VULTR', 'LINODE', 'S3_COMPATIBLE',
]);
const BESPOKE = new Set<StorageProviderType>(['CLOUDFLARE_R2', 'MEDIALOCKER']);

export function storageAdapterCatalog(
  featured: ReadonlyMap<string, number> = new Map(),
  status: ProviderStatus = 'active',
): StorageAdapterCatalogEntry[] {
  assertProviderWritable(status);
  return STORAGE_PROVIDER_TYPES.map((type) => ({
    type,
    // storage.service.ts:121-126 — type.toLowerCase() (underscore dipertahankan).
    providerId: type.toLowerCase(),
    label: LABELS[type],
    implementation:
      type === 'LOCAL' ? 'local' : S3_FACTORY.has(type) ? 's3-factory' : BESPOKE.has(type) ? 'bespoke' : 's3-factory',
    status,
    featured: featured.has(type.toLowerCase()) || featured.has(type),
    sortOrder: featured.get(type.toLowerCase()) ?? featured.get(type) ?? null,
  }));
}
