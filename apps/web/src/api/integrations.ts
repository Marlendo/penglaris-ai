import { apiRequest, ApiError } from './client';

/**
 * Kontrak BE 4c (apps/api/src/routes/integrations.ts + integration-service.ts):
 * GET /integrations → { success: true, data: { integrations: [...] } }
 * Item: { id, name, providerIdentifier, type, picture?, profile?, disabled,
 *         hasToken, hasRefreshToken, ... } — token/refreshToken tidak pernah ada.
 * POST /integrations strict: { internalId, name, providerIdentifier, token,
 *         type?='social', providerConfigId?, ... } (billing gate → 402).
 */
export interface Integration {
  id: string;
  internalId?: string;
  name?: string | null;
  providerIdentifier?: string | null;
  type?: string;
  disabled?: boolean;
  hasToken?: boolean;
  hasRefreshToken?: boolean;
}

/** Bentuk aman untuk tampilan: label/status teks kerja + id internal untuk value option. */
export interface IntegrationDisplay {
  id: string;
  label: string;
  statusText: 'Aktif' | 'Nonaktif';
  tokenText: 'Token tersimpan' | 'Token belum tersimpan';
  /** Hanya untuk pencocokan penyedia (mis. tumblr), bukan judul tampilan. */
  providerIdentifier?: string;
}

const KNOWN_PROVIDERS: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  discord: 'Discord',
  slack: 'Slack',
  x: 'X',
  twitter: 'X',
};

/** Merapikan providerIdentifier menjadi label manusiawi tanpa id/token mentah. */
export function prettifyProviderIdentifier(raw: string): string {
  const cleaned = raw.trim().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
  if (!cleaned) return 'Channel';
  const key = cleaned.toLowerCase();
  if (KNOWN_PROVIDERS[key]) return KNOWN_PROVIDERS[key];
  return cleaned
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function toIntegrationDisplay(raw: Integration): IntegrationDisplay {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const identifier =
    typeof raw.providerIdentifier === 'string' ? raw.providerIdentifier.trim() : '';
  return {
    id: raw.id,
    label: name || (identifier ? prettifyProviderIdentifier(identifier) : 'Channel'),
    statusText: raw.disabled ? 'Nonaktif' : 'Aktif',
    tokenText: raw.hasToken ? 'Token tersimpan' : 'Token belum tersimpan',
    ...(identifier ? { providerIdentifier: identifier } : {}),
  };
}

/** Toleran terhadap {integrations}, {data:{integrations}}, dan array langsung. */
export function normalizeIntegrations(payload: unknown): IntegrationDisplay[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  if (obj && !Array.isArray(obj.integrations) && obj.data) {
    return normalizeIntegrations(obj.data);
  }
  const raw = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.integrations)
      ? obj.integrations
      : [];
  return raw
    .filter(
      (item): item is Integration =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as Integration).id === 'string' &&
        (item as Integration).id.length > 0,
    )
    .map(toIntegrationDisplay);
}

export interface ProviderCatalogEntry {
  providerId: string;
  domain: string;
  status?: string;
  featured?: boolean;
}

/** GET /providers/catalog?domain=social → daftar providerId aktif. */
export function normalizeProviderCatalog(payload: unknown): string[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  if (obj && !Array.isArray(obj.providers) && obj.data) {
    return normalizeProviderCatalog(obj.data);
  }
  const raw = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.providers)
      ? obj.providers
      : [];
  const ids: string[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as ProviderCatalogEntry;
    if (typeof entry.providerId !== 'string' || !entry.providerId.trim()) continue;
    if (entry.status && entry.status !== 'active') continue;
    if (!ids.includes(entry.providerId)) ids.push(entry.providerId);
  }
  return ids;
}

/** internalId dibuat dari slug nama + 8 karakter acak CSPRNG (≤128 karakter). */
export function makeInternalId(name: string, randomSuffix?: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  let suffix = randomSuffix;
  if (!suffix) {
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${slug || 'channel'}-${suffix}`.slice(0, 128);
}

/** Status terhubung murni dari metadata integrations 4c (tanpa indikator karangan). */
export function findIntegrationByProvider(
  channels: readonly IntegrationDisplay[],
  providerIdentifier: string,
): IntegrationDisplay | null {
  return channels.find((channel) => channel.providerIdentifier === providerIdentifier) ?? null;
}

export interface CreateChannelFormValues {
  name: string;
  providerIdentifier: string;
  token: string;
  providerConfigId?: string;
}

export interface CreateChannelFieldErrors {
  name?: string;
  providerIdentifier?: string;
  token?: string;
}

/** Body create persis sesuai createIntegrationSchema BE (strict). */
export function buildCreateIntegrationInput(
  values: CreateChannelFormValues,
  internalId: string = makeInternalId(values.name),
) {
  return {
    internalId,
    name: values.name.trim(),
    providerIdentifier: values.providerIdentifier.trim(),
    token: values.token,
    type: 'social',
    ...(values.providerConfigId?.trim() ? { providerConfigId: values.providerConfigId.trim() } : {}),
  };
}

export function validateCreateIntegration(
  values: CreateChannelFormValues,
): CreateChannelFieldErrors {
  const errors: CreateChannelFieldErrors = {};
  const name = values.name.trim();
  const providerIdentifier = values.providerIdentifier.trim();
  if (!name) errors.name = 'Nama channel wajib diisi.';
  else if (name.length > 128) errors.name = 'Nama channel maksimal 128 karakter.';
  if (!providerIdentifier) errors.providerIdentifier = 'Pilih atau isi identitas penyedia.';
  else if (providerIdentifier.length > 128) {
    errors.providerIdentifier = 'Identitas penyedia maksimal 128 karakter.';
  }
  if (!values.token.trim()) errors.token = 'Token akses wajib diisi.';
  else if (values.token.length > 4096) errors.token = 'Token akses maksimal 4096 karakter.';
  return errors;
}

/** Memetakan ApiError channels ke field form tanpa menampilkan pesan backend mentah. */
export function mapChannelFieldError(error: ApiError): CreateChannelFieldErrors | null {
  if (error.code === 'CONFLICT' || error.status === 409) {
    return { name: error.message };
  }
  return null;
}

export const integrationApi = {
  list: () => apiRequest<unknown>('/integrations').then(normalizeIntegrations),
  create: (input: ReturnType<typeof buildCreateIntegrationInput>) =>
    apiRequest<unknown>('/integrations', { method: 'POST', body: input }),
};

export const providerCatalogApi = {
  list: (domain: 'social' = 'social') =>
    apiRequest<unknown>(`/providers/catalog?domain=${encodeURIComponent(domain)}`).then(
      normalizeProviderCatalog,
    ),
};
