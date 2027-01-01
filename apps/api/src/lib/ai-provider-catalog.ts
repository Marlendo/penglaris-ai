/**
 * Katalog read-only 31 provider AI, di-port dari metadata aktual paket provider:
 * - daftar 31 modul `domain=ai`: libraries/providers/PROVIDERS_INVENTORY.md:14
 * - `id`, `displayName`, `kind` ('direct'|'hub'|'action'): libraries/providers/<id>/src/v1/metadata.ts
 * - `version=v1`, `status=active`: PROVIDERS_INVENTORY.md baris tabel domain ai
 * Tidak ada provider dikarang; `kind` mengikuti metadata kode aktual (7 direct,
 * 19 hub, 5 action) — berbeda dengan ringkasan 17 direct + 14 hub di AGENTS.md.
 */
export type AiProviderKind = 'direct' | 'hub' | 'action';
export type AiLifecycleStatus = 'active' | 'deprecated' | 'retired';

export interface AiCatalogEntry {
  providerId: string;
  name: string;
  kind: AiProviderKind;
  version: string;
  lifecycle: AiLifecycleStatus;
}

const RAW: ReadonlyArray<Omit<AiCatalogEntry, 'version' | 'lifecycle'>> = [
  { providerId: 'anthropic', name: 'anthropic', kind: 'direct' },
  { providerId: 'apertus', name: 'apertus', kind: 'direct' },
  { providerId: 'azure', name: 'azure', kind: 'hub' },
  { providerId: 'bedrock', name: 'bedrock', kind: 'hub' },
  { providerId: 'bitdeer', name: 'bitdeer', kind: 'action' },
  { providerId: 'cohere', name: 'cohere', kind: 'hub' },
  { providerId: 'deepinfra', name: 'deepinfra', kind: 'hub' },
  { providerId: 'deepseek', name: 'deepseek', kind: 'hub' },
  { providerId: 'demonroute', name: 'Demon Route', kind: 'hub' },
  { providerId: 'fireworks', name: 'fireworks', kind: 'hub' },
  { providerId: 'gateway', name: 'gateway', kind: 'hub' },
  { providerId: 'gmihub', name: 'gmihub', kind: 'action' },
  { providerId: 'google', name: 'google', kind: 'hub' },
  { providerId: 'groq', name: 'groq', kind: 'hub' },
  { providerId: 'kimi', name: 'kimi', kind: 'direct' },
  { providerId: 'lightning', name: 'lightning', kind: 'action' },
  { providerId: 'meta-llama', name: 'meta-llama', kind: 'action' },
  { providerId: 'minimax', name: 'minimax', kind: 'direct' },
  { providerId: 'mistral', name: 'mistral', kind: 'hub' },
  { providerId: 'nvidia', name: 'nvidia', kind: 'direct' },
  { providerId: 'openai', name: 'OpenAI', kind: 'hub' },
  { providerId: 'openai-compatible', name: 'openai-compatible', kind: 'hub' },
  { providerId: 'openrouter', name: 'openrouter', kind: 'hub' },
  { providerId: 'perplexity', name: 'perplexity', kind: 'hub' },
  { providerId: 'qwen', name: 'qwen', kind: 'direct' },
  { providerId: 'siliconflow', name: 'siliconflow', kind: 'hub' },
  { providerId: 'togetherai', name: 'togetherai', kind: 'hub' },
  { providerId: 'vertex', name: 'vertex', kind: 'hub' },
  { providerId: 'vultr', name: 'vultr', kind: 'action' },
  { providerId: 'xai', name: 'xai', kind: 'hub' },
  { providerId: 'zai', name: 'zai', kind: 'direct' },
];

export const AI_PROVIDER_CATALOG: ReadonlyArray<AiCatalogEntry> = RAW.map((entry) => ({
  ...entry,
  version: 'v1',
  lifecycle: 'active',
}));

export const AI_CATALOG_BY_ID = new Map(AI_PROVIDER_CATALOG.map((entry) => [entry.providerId, entry]));
