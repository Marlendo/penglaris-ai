import { apiRequest, ApiError } from './client';

/**
 * Kontrak BE 4c (apps/api/src/routes/integrations.ts + channel-credentials-service.ts):
 * GET /channels/config → { configs: [metadata] } (tanpa clientId/clientSecret mentah)
 * POST /channels/config strict: { identifier, name, clientId?, clientSecret?,
 *         additionalConfig?, enabled?, redirectUri?, scopes?, setupNotes?, version? }
 */
export interface ChannelConfig {
  id: string;
  identifier: string;
  name: string;
  enabled?: boolean;
  version?: string;
  redirectUri?: string;
  scopes?: string;
  setupNotes?: string;
  hasClientId?: boolean;
  hasClientSecret?: boolean;
  hasAdditionalConfig?: boolean;
}

export interface ChannelConfigDisplay {
  name: string;
  statusText: 'Aktif' | 'Nonaktif';
  credentialText: string;
}

/** Metadata aman untuk kebutuhan OAuth org (tanpa clientId/clientSecret/additionalConfig). */
export interface ChannelConfigMetadata {
  id: string;
  identifier: string;
  name: string;
  enabled: boolean;
  redirectUri: string | null;
  hasClientId: boolean;
  hasClientSecret: boolean;
}

/** Bentuk aman untuk tampilan: tanpa id, identifier internal, clientId, clientSecret, atau additionalConfig. */
export function toConfigDisplay(raw: ChannelConfig): ChannelConfigDisplay {
  const stored: string[] = [];
  if (raw.hasClientId) stored.push('ID klien tersimpan');
  if (raw.hasClientSecret) stored.push('Kunci rahasia tersimpan');
  return {
    name: raw.name,
    statusText: raw.enabled ? 'Aktif' : 'Nonaktif',
    credentialText: stored.length ? stored.join(' · ') : 'Belum ada kredensial tersimpan',
  };
}

function extractRawConfigs(payload: unknown): ChannelConfig[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  if (obj && !Array.isArray(obj.configs) && obj.data) {
    return extractRawConfigs(obj.data);
  }
  const raw = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.configs)
      ? obj.configs
      : [];
  return raw.filter(
    (item): item is ChannelConfig =>
      !!item &&
      typeof item === 'object' &&
      typeof (item as ChannelConfig).name === 'string' &&
      typeof (item as ChannelConfig).identifier === 'string',
  );
}

/** Metadata config org untuk pencocokan provider OAuth; id hanya dipakai sebagai configId. */
export function normalizeConfigMetadata(payload: unknown): ChannelConfigMetadata[] {
  return extractRawConfigs(payload).map((raw) => ({
    id: raw.id,
    identifier: raw.identifier,
    name: raw.name,
    enabled: Boolean(raw.enabled),
    redirectUri: typeof raw.redirectUri === 'string' && raw.redirectUri.trim()
      ? raw.redirectUri.trim()
      : null,
    hasClientId: Boolean(raw.hasClientId),
    hasClientSecret: Boolean(raw.hasClientSecret),
  }));
}

/** Satu config Tumblr org aktif dengan kredensial lengkap untuk authorize (jangan buat form baru). */
export function findTumblrOAuthConfig(
  metadata: readonly ChannelConfigMetadata[],
): ChannelConfigMetadata | null {
  return metadata.find(
    (config) =>
      config.identifier === 'tumblr' &&
      config.enabled &&
      config.hasClientId &&
      config.hasClientSecret,
  ) ?? null;
}

export function normalizeConfigs(payload: unknown): ChannelConfigDisplay[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  if (obj && !Array.isArray(obj.configs) && obj.data) {
    return normalizeConfigs(obj.data);
  }
  const raw = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.configs)
      ? obj.configs
      : [];
  return raw
    .filter(
      (item): item is ChannelConfig =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as ChannelConfig).name === 'string' &&
        typeof (item as ChannelConfig).identifier === 'string',
    )
    .map(toConfigDisplay);
}

export interface CreateConfigFormValues {
  identifier: string;
  name: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface CreateConfigFieldErrors {
  identifier?: string;
  name?: string;
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
}

export function validateCreateConfig(
  values: CreateConfigFormValues,
): CreateConfigFieldErrors {
  const errors: CreateConfigFieldErrors = {};
  const identifier = values.identifier.trim();
  const name = values.name.trim();
  if (!identifier) errors.identifier = 'Identitas konfigurasi wajib diisi.';
  else if (identifier.length > 128) errors.identifier = 'Identitas maksimal 128 karakter.';
  if (!name) errors.name = 'Nama konfigurasi wajib diisi.';
  else if (name.length > 128) errors.name = 'Nama maksimal 128 karakter.';
  if (values.clientId.length > 4096) errors.clientId = 'ID klien maksimal 4096 karakter.';
  if (values.clientSecret.length > 4096) {
    errors.clientSecret = 'Kunci rahasia maksimal 4096 karakter.';
  }
  if (values.redirectUri.length > 2048) {
    errors.redirectUri = 'Alamat pengalihan maksimal 2048 karakter.';
  }
  return errors;
}

/** Body create persis sesuai createConfigSchema BE (strict). */
export function buildCreateConfigInput(values: CreateConfigFormValues) {
  return {
    identifier: values.identifier.trim(),
    name: values.name.trim(),
    ...(values.clientId.trim() ? { clientId: values.clientId.trim() } : {}),
    ...(values.clientSecret.trim() ? { clientSecret: values.clientSecret.trim() } : {}),
    ...(values.redirectUri.trim() ? { redirectUri: values.redirectUri.trim() } : {}),
  };
}

export function mapConfigFieldError(error: ApiError): CreateConfigFieldErrors | null {
  if (error.code === 'CONFLICT' || error.status === 409) {
    return { identifier: error.message };
  }
  return null;
}

export const channelConfigApi = {
  list: () => apiRequest<unknown>('/channels/config').then(normalizeConfigs),
  /** Satu permintaan /channels/config menghasilkan tampilan & metadata aman. */
  listWithMetadata: (): Promise<{
    configs: ChannelConfigDisplay[];
    metadata: ChannelConfigMetadata[];
  }> => apiRequest<unknown>('/channels/config').then((payload) => ({
    configs: normalizeConfigs(payload),
    metadata: normalizeConfigMetadata(payload),
  })),
  create: (input: ReturnType<typeof buildCreateConfigInput>) =>
    apiRequest<unknown>('/channels/config', { method: 'POST', body: input }),
};
