/** Delapan enum Prisma diterjemahkan ke TS union + kolom text + CHECK SQLite. */

export const STORAGE_PROVIDER_TYPES = [
  'LOCAL',
  'S3',
  'CLOUDFLARE_R2',
  'BACKBLAZE_B2',
  'IDRIVE_E2',
  'WASABI',
  'DIGITALOCEAN_SPACES',
  'HETZNER',
  'STORJ',
  'SCALEWAY',
  'VULTR',
  'LINODE',
  'S3_COMPATIBLE',
  'MEDIALOCKER',
] as const;
export type StorageProviderType = (typeof STORAGE_PROVIDER_TYPES)[number];

export const POST_STATES = [
  'QUEUE',
  'PUBLISHED',
  'ERROR',
  'DRAFT',
  'PUBLISHING',
] as const;
export type PostState = (typeof POST_STATES)[number];

export const SUBSCRIPTION_TIERS = ['STARTER', 'PRO', 'TEAM', 'AGENCY'] as const;
export type SubscriptionTier = (typeof SUBSCRIPTION_TIERS)[number];

export const AUTH_PROVIDERS = [
  'LOCAL',
  'GITHUB',
  'GOOGLE',
  'FARCASTER',
  'WALLET',
  'GENERIC',
  'FACEBOOK',
  'X',
  'LINKEDIN',
  'APPLE',
] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export const CREATION_METHODS = [
  'UNKNOWN',
  'WEB',
  'MCP',
  'API',
  'AUTOPOST',
  'CLI',
] as const;
export type CreationMethod = (typeof CREATION_METHODS)[number];

export const SHORT_LINK_PREFERENCES = ['ASK', 'YES', 'NO'] as const;
export type ShortLinkPreference = (typeof SHORT_LINK_PREFERENCES)[number];

export const ANNOUNCEMENT_COLORS = ['INFO', 'WARNING', 'ERROR'] as const;
export type AnnouncementColor = (typeof ANNOUNCEMENT_COLORS)[number];

export const CAMPAIGN_ENTITY_TYPES = [
  'POST',
  'INTEGRATION',
  'ORG_VPN_CONFIG',
  'AI_ORG_PROVIDER_CONFIG',
  'AI_BRAND_PROFILE',
  'STORAGE_PROVIDER_CONFIG',
  'FILE',
  'SETS',
  'SIGNATURES',
] as const;
export type CampaignEntityType = (typeof CAMPAIGN_ENTITY_TYPES)[number];
