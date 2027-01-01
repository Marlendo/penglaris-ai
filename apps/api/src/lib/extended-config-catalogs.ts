import { assertProviderWritable, type ProviderStatus } from './provider-lifecycle';

/** Katalog provider read-only yang TERBACA dari kode lama (tanpa karangan). */

export interface CommsCatalogEntry {
  identifier: string;
  name: string;
  platformConnect: 'oauth' | 'env' | null;
  /** Nama env var sahaja (nilai TIDAK pernah dibaca/dikembalikan di phase config-only). */
  platformEnvVars: string[];
  platformConfigured: boolean;
  status: ProviderStatus;
}

// agents/providers/comms.md:11 + libraries/nestjs-libraries/src/comms/comms-platform-env.ts:20-62
const COMMS_ENTRIES: ReadonlyArray<Omit<CommsCatalogEntry, 'platformConfigured' | 'status'>> = [
  { identifier: 'slack', name: 'Slack', platformConnect: 'oauth', platformEnvVars: ['SLACK_ID', 'SLACK_SECRET', 'SLACK_SIGNING_SECRET'] },
  { identifier: 'discord', name: 'Discord', platformConnect: 'env', platformEnvVars: ['DISCORD_CLIENT_ID', 'DISCORD_BOT_TOKEN', 'DISCORD_PUBLIC_KEY'] },
  { identifier: 'telegram', name: 'Telegram', platformConnect: 'env', platformEnvVars: ['TELEGRAM_TOKEN'] },
  { identifier: 'line', name: 'LINE', platformConnect: 'env', platformEnvVars: ['LINE_CHANNEL_ACCESS_TOKEN', 'LINE_CHANNEL_SECRET'] },
  { identifier: 'matrix', name: 'Matrix', platformConnect: null, platformEnvVars: [] },
];

export function commsCatalog(status: ProviderStatus = 'active'): CommsCatalogEntry[] {
  assertProviderWritable(status);
  return COMMS_ENTRIES.map((entry) => ({
    ...entry,
    // Presence-based (comms-platform-env.ts:71-79), nilai env tidak pernah diekspos.
    platformConfigured:
      entry.platformEnvVars.length > 0 &&
      entry.platformEnvVars.every((name) => Boolean(process.env[name])),
    status,
  }));
}

export interface VpnCatalogEntry {
  identifier: string;
  name: string;
  regionModel: 'static' | 'dynamic';
  status: ProviderStatus;
}

// agents/providers/vpn.md:4,80 + libraries/providers/nordvpn & custom-proxy
const VPN_ENTRIES: ReadonlyArray<Omit<VpnCatalogEntry, 'status'>> = [
  { identifier: 'nordvpn', name: 'NordVPN', regionModel: 'static' },
  { identifier: 'custom', name: 'Custom VPN / Proxy', regionModel: 'dynamic' },
];

export function vpnCatalog(status: ProviderStatus = 'active'): VpnCatalogEntry[] {
  assertProviderWritable(status);
  return VPN_ENTRIES.map((entry) => ({ ...entry, status }));
}

export interface ContentPackCatalogEntry {
  identifier: string;
  name: string;
  status: ProviderStatus;
}

// agents/providers/contentpack.md:6 + libraries/providers/{envato,vecteezy,magnific,adobe-stock}
const CONTENT_PACK_ENTRIES: ReadonlyArray<{ identifier: string; name: string }> = [
  { identifier: 'envato', name: 'Envato' },
  { identifier: 'vecteezy', name: 'Vecteezy' },
  { identifier: 'magnific', name: 'Magnific' },
  { identifier: 'adobe-stock', name: 'Adobe Stock' },
];

export function contentPackCatalog(status: ProviderStatus = 'active'): ContentPackCatalogEntry[] {
  assertProviderWritable(status);
  return CONTENT_PACK_ENTRIES.map((entry) => ({ ...entry, status }));
}
