import { AppError } from '@penglaris/domain';
import { CAMPAIGN_ENTITY_TYPES, type CampaignEntityType } from '@penglaris/db';

/** Slug FE ↔ enum Prisma/Drizzle (campaign-entity.types.ts:7-27). */
export const ENTITY_SLUG_TO_ENUM: Record<string, CampaignEntityType> = {
  post: 'POST',
  channel: 'INTEGRATION',
  vpn: 'ORG_VPN_CONFIG',
  llm: 'AI_ORG_PROVIDER_CONFIG',
  brand: 'AI_BRAND_PROFILE',
  storage: 'STORAGE_PROVIDER_CONFIG',
  file: 'FILE',
  set: 'SETS',
  signature: 'SIGNATURES',
};

export const ENTITY_ENUM_TO_SLUG: Record<CampaignEntityType, string> = {
  POST: 'post',
  INTEGRATION: 'channel',
  ORG_VPN_CONFIG: 'vpn',
  AI_ORG_PROVIDER_CONFIG: 'llm',
  AI_BRAND_PROFILE: 'brand',
  STORAGE_PROVIDER_CONFIG: 'storage',
  FILE: 'file',
  SETS: 'set',
  SIGNATURES: 'signature',
};

export const ENTITY_SLUGS = Object.keys(ENTITY_SLUG_TO_ENUM);

export function slugToEntityType(slug: string): CampaignEntityType {
  const value = ENTITY_SLUG_TO_ENUM[slug];
  if (!value || !CAMPAIGN_ENTITY_TYPES.includes(value)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Jenis item kampanye tidak dikenali.');
  }
  return value;
}
