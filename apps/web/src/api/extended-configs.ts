import { ApiError, apiRequest } from './client';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function dateLabel(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Tanggal tidak tersedia'
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export interface CredentialEntry {
  key: string;
  value: string;
}

export const EMPTY_CREDENTIALS: CredentialEntry[] = [];

export function validateCredentials(entries: readonly CredentialEntry[]): Record<number, string> {
  const errors: Record<number, string> = {};
  if (entries.length > 50) {
    errors[0] = 'Maksimal 50 kredensial.';
    return errors;
  }
  entries.forEach((entry, index) => {
    if (entry.key.trim() && !entry.value.trim()) {
      errors[index] = 'Nilai kredensial wajib diisi.';
    }
    if (entry.value.length > 2048) {
      errors[index] = 'Nilai kredensial maksimal 2048 karakter.';
    }
  });
  return errors;
}

/** Kredensial kosong tidak masuk body (semantics BE: kosong = tidak diubah). */
export function buildCredentials(entries: readonly CredentialEntry[]): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const entry of entries) {
    const key = entry.key.trim();
    if (key && entry.value.trim()) out[key] = entry.value.trim();
  }
  return Object.keys(out).length ? out : undefined;
}

export function parseExtraConfigJson(raw: string): { value?: Record<string, unknown>; error?: string } {
  if (!raw.trim()) return { value: undefined };
  try {
    const parsed: unknown = JSON.parse(raw);
    const obj = record(parsed);
    if (!obj) return { error: 'Konfigurasi tambahan harus berupa objek JSON yang valid.' };
    if (Object.keys(obj).length > 50) return { error: 'Konfigurasi tambahan maksimal 50 entri.' };
    return { value: obj };
  } catch {
    return { error: 'Konfigurasi tambahan harus berupa JSON yang valid.' };
  }
}

export function mapExtendedConfigError(
  err: unknown,
  fallback: string,
  resource: 'comms' | 'vpn' | 'content-packs',
  action: 'read' | 'write' | 'activate' = 'write',
): string {
  if (err instanceof ApiError) {
    if (err.status === 403) {
      if (resource === 'comms') return 'Anda tidak memiliki izin untuk mengelola pengaturan penghubung pesan ini.';
      if (resource === 'vpn') return 'Anda tidak memiliki izin untuk mengelola pengaturan VPN ini.';
      return 'Anda tidak memiliki izin untuk mengelola pengaturan paket konten ini.';
    }
    if (err.status === 404) return 'Konfigurasi tidak ditemukan atau telah dihapus.';
    if (err.status === 402) return 'Langganan aktif diperlukan untuk memakai fitur ini. Periksa halaman langganan organisasi.';
    if (err.status === 400) {
      if (resource === 'content-packs' && action === 'activate') {
        return 'Kredensial content pack belum lengkap. Simpan kunci API terlebih dahulu sebelum menjadikannya aktif.';
      }
      if (resource === 'comms') return 'Periksa kembali isian penghubung pesan, lalu coba lagi.';
      if (resource === 'vpn') return 'Periksa kembali isian VPN, lalu coba lagi.';
      return 'Periksa kembali isian paket konten, lalu coba lagi.';
    }
  }
  return fallback;
}

// ── Comms ────────────────────────────────────────────────────────────────────

/** Copy jujur: penghubungan akun & webhook belum tersedia. */
export const COMMS_CONNECT_NOT_AVAILABLE_COPY =
  'Konfigurasi penyedia pesan tersimpan untuk organisasi. Penghubungan akun dan pendaftaran webhook belum tersedia, sehingga pesan belum dikirim atau diterima melalui penghubung ini.';

const LINK_STATUS_LABELS: Record<string, string> = {
  pending: 'Menunggu penghubungan',
  linked: 'Terhubung',
  expired: 'Kedaluwarsa',
  revoked: 'Dibatalkan',
};

export function linkStatusLabel(status: string): string {
  return LINK_STATUS_LABELS[status] || 'Status belum dikenali';
}

export interface CommsCatalogItem {
  identifier: string;
  name: string;
  platformConnect: string | null;
  platformConfigured: boolean;
  status: string;
}

export interface CommsConfigItem {
  id: string;
  identifier: string;
  providerName: string;
  version: string | null;
  enabled: boolean;
  hasCredentials: boolean;
  platformApp: boolean;
  webhookRegistered: boolean;
  createdAtLabel: string;
  updatedAtLabel: string;
}

/** Tautan pengguna read-only; connectCode/externalUserId tidak ada di whitelist BE. */
export interface CommsUserLinkItem {
  id: string;
  providerName: string;
  userEmail: string | null;
  userName: string | null;
  externalDisplayName: string | null;
  statusLabel: string;
  linkedAtLabel: string | null;
}

export interface CommsFormValues {
  identifier: string;
  enabled: boolean;
  extraConfigJson: string;
  credentials: CredentialEntry[];
}

export const EMPTY_COMMS_FORM: CommsFormValues = {
  identifier: 'slack',
  enabled: true,
  extraConfigJson: '',
  credentials: [],
};

export interface ExtendedFieldErrors {
  name?: string;
  identifier?: string;
  regions?: string;
  extraConfigJson?: string;
  credentials?: Record<number, string>;
}

function catalogNames(catalog: readonly { identifier: string; name: string }[]): Map<string, string> {
  return new Map(catalog.map((c) => [c.identifier, c.name]));
}

export function normalizeCommsCatalog(payload: unknown): CommsCatalogItem[] {
  const r = record(payload) || {};
  return (Array.isArray(r.providers) ? r.providers : [])
    .flatMap((row): CommsCatalogItem[] => {
      const p = record(row);
      if (!p || typeof p.identifier !== 'string' || typeof p.name !== 'string') return [];
      return [{
        identifier: p.identifier,
        name: p.name,
        platformConnect: typeof p.platformConnect === 'string' ? p.platformConnect : null,
        platformConfigured: p.platformConfigured === true,
        status: typeof p.status === 'string' ? p.status : 'active',
      }];
    });
}

export function normalizeCommsConfigs(payload: unknown, catalog: readonly CommsCatalogItem[]): CommsConfigItem[] {
  const r = record(payload) || {};
  const names = catalogNames(catalog);
  return (Array.isArray(r.providers) ? r.providers : [])
    .flatMap((row): CommsConfigItem[] => {
      const p = record(row);
      if (!p || typeof p.id !== 'string' || typeof p.identifier !== 'string') return [];
      return [{
        id: p.id,
        identifier: p.identifier,
        providerName: names.get(p.identifier) || p.identifier,
        version: typeof p.version === 'string' ? p.version : null,
        enabled: p.enabled === true,
        hasCredentials: p.hasCredentials === true,
        platformApp: p.platformApp === true,
        webhookRegistered: p.webhookRegistered === true,
        createdAtLabel: dateLabel(p.createdAt) || 'Tanggal tidak tersedia',
        updatedAtLabel: dateLabel(p.updatedAt) || 'Tanggal tidak tersedia',
      }];
    });
}

export function normalizeCommsLinks(payload: unknown, catalog: readonly CommsCatalogItem[]): CommsUserLinkItem[] {
  const r = record(payload) || {};
  const names = catalogNames(catalog);
  return (Array.isArray(r.links) ? r.links : [])
    .flatMap((row): CommsUserLinkItem[] => {
      const l = record(row);
      if (!l || typeof l.id !== 'string') return [];
      return [{
        id: l.id,
        providerName: typeof l.identifier === 'string' ? names.get(l.identifier) || l.identifier : 'Penyedia',
        userEmail: typeof l.userEmail === 'string' ? l.userEmail : null,
        userName: typeof l.userName === 'string' ? l.userName : null,
        externalDisplayName: typeof l.externalDisplayName === 'string' ? l.externalDisplayName : null,
        statusLabel: linkStatusLabel(typeof l.status === 'string' ? l.status : ''),
        linkedAtLabel: dateLabel(l.linkedAt),
      }];
    });
}

export function validateCommsForm(form: CommsFormValues, allowed: readonly string[]): ExtendedFieldErrors {
  const errors: ExtendedFieldErrors = {};
  if (!form.identifier || (allowed.length && !allowed.includes(form.identifier))) {
    errors.identifier = 'Pilih penyedia pesan yang tersedia.';
  }
  const parsed = parseExtraConfigJson(form.extraConfigJson);
  if (parsed.error) errors.extraConfigJson = parsed.error;
  const credErrors = validateCredentials(form.credentials);
  if (Object.keys(credErrors).length) errors.credentials = credErrors;
  return errors;
}

/** Persis commsUpsertSchema BE: {credentials?, enabled?, extraConfig?}. */
export function buildCommsUpsertBody(form: CommsFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = { enabled: form.enabled };
  const credentials = buildCredentials(form.credentials);
  if (credentials) body.credentials = credentials;
  const extra = parseExtraConfigJson(form.extraConfigJson).value;
  if (extra) body.extraConfig = extra;
  return body;
}

// ── VPN ──────────────────────────────────────────────────────────────────────

/** Copy jujur: egress channel belum terpasang. */
export const VPN_EGRESS_NOT_ACTIVE_COPY =
  'Konfigurasi VPN tersimpan, tetapi belum memasok lalu lintas channel. Sambungan keluar belum terpasang.';

const REGION_MODEL_LABELS: Record<string, string> = {
  static: 'Daftar wilayah tetap',
  dynamic: 'Wilayah diisi manual',
};

export function regionModelLabel(model: string): string {
  return REGION_MODEL_LABELS[model] || 'Wilayah';
}

export interface VpnCatalogItem {
  identifier: string;
  name: string;
  regionModel: string;
  status: string;
}

export interface VpnConfigItem {
  id: string;
  identifier: string;
  providerName: string;
  version: string | null;
  name: string | null;
  enabled: boolean;
  hasCredentials: boolean;
  regions: string[];
  createdAtLabel: string;
  updatedAtLabel: string;
}

export interface VpnFormValues {
  identifier: string;
  name: string;
  enabled: boolean;
  regionsText: string;
  credentials: CredentialEntry[];
}

export const EMPTY_VPN_FORM: VpnFormValues = {
  identifier: 'nordvpn',
  name: '',
  enabled: false,
  regionsText: '',
  credentials: [],
};

export function normalizeVpnCatalog(payload: unknown): VpnCatalogItem[] {
  const r = record(payload) || {};
  return (Array.isArray(r.providers) ? r.providers : [])
    .flatMap((row): VpnCatalogItem[] => {
      const p = record(row);
      if (!p || typeof p.identifier !== 'string' || typeof p.name !== 'string') return [];
      return [{
        identifier: p.identifier,
        name: p.name,
        regionModel: typeof p.regionModel === 'string' ? p.regionModel : 'dynamic',
        status: typeof p.status === 'string' ? p.status : 'active',
      }];
    });
}

export function normalizeVpnConfigs(payload: unknown, catalog: readonly VpnCatalogItem[]): VpnConfigItem[] {
  const r = record(payload) || {};
  const names = catalogNames(catalog);
  return (Array.isArray(r.providers) ? r.providers : [])
    .flatMap((row): VpnConfigItem[] => {
      const p = record(row);
      if (!p || typeof p.id !== 'string' || typeof p.identifier !== 'string') return [];
      return [{
        id: p.id,
        identifier: p.identifier,
        providerName: names.get(p.identifier) || p.identifier,
        version: typeof p.version === 'string' ? p.version : null,
        name: typeof p.name === 'string' && p.name.trim() ? p.name : null,
        enabled: p.enabled === true,
        hasCredentials: p.hasCredentials === true,
        regions: Array.isArray(p.regions)
          ? p.regions.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          : [],
        createdAtLabel: dateLabel(p.createdAt) || 'Tanggal tidak tersedia',
        updatedAtLabel: dateLabel(p.updatedAt) || 'Tanggal tidak tersedia',
      }];
    });
}

export function validateVpnForm(form: VpnFormValues, allowed: readonly string[]): ExtendedFieldErrors {
  const errors: ExtendedFieldErrors = {};
  if (!form.identifier || (allowed.length && !allowed.includes(form.identifier))) {
    errors.identifier = 'Pilih penyedia VPN yang tersedia.';
  }
  if (form.name.trim().length > 255) errors.name = 'Nama maksimal 255 karakter.';
  const regions = form.regionsText.split('\n').map((s) => s.trim()).filter(Boolean);
  if (regions.length > 100) errors.regions = 'Maksimal 100 wilayah.';
  if (regions.some((r) => r.length > 128)) errors.regions = 'Setiap wilayah maksimal 128 karakter.';
  const credErrors = validateCredentials(form.credentials);
  if (Object.keys(credErrors).length) errors.credentials = credErrors;
  return errors;
}

/** Persis vpnUpsertSchema BE: {name?, credentials?, regions?, enabled?}. */
export function buildVpnUpsertBody(form: VpnFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = { enabled: form.enabled };
  if (form.name.trim()) body.name = form.name.trim();
  const regions = form.regionsText.split('\n').map((s) => s.trim()).filter(Boolean);
  if (regions.length) body.regions = regions;
  const credentials = buildCredentials(form.credentials);
  if (credentials) body.credentials = credentials;
  return body;
}

// ── Content-pack ─────────────────────────────────────────────────────────────

export interface ContentPackCatalogItem {
  identifier: string;
  name: string;
  status: string;
}

export interface ContentPackConfigItem {
  id: string;
  identifier: string;
  providerName: string;
  version: string | null;
  hasCredentials: boolean;
  isActive: boolean;
  createdAtLabel: string;
  updatedAtLabel: string;
}

export interface ContentPackConfigState {
  activeName: string | null;
  items: ContentPackConfigItem[];
}

export interface ContentPackFormValues {
  identifier: string;
  extraConfigJson: string;
  credentials: CredentialEntry[];
}

export const EMPTY_CONTENT_PACK_FORM: ContentPackFormValues = {
  identifier: 'envato',
  extraConfigJson: '',
  credentials: [],
};

export function normalizeContentPackCatalog(payload: unknown): ContentPackCatalogItem[] {
  const r = record(payload) || {};
  return (Array.isArray(r.providers) ? r.providers : [])
    .flatMap((row): ContentPackCatalogItem[] => {
      const p = record(row);
      if (!p || typeof p.identifier !== 'string' || typeof p.name !== 'string') return [];
      return [{
        identifier: p.identifier,
        name: p.name,
        status: typeof p.status === 'string' ? p.status : 'active',
      }];
    });
}

export function normalizeContentPackConfigState(
  payload: unknown,
  catalog: readonly ContentPackCatalogItem[],
): ContentPackConfigState {
  const r = record(payload) || {};
  const names = catalogNames(catalog);
  const active = record(r.active);
  return {
    activeName: typeof active?.name === 'string' ? active.name : null,
    items: (Array.isArray(r.providers) ? r.providers : [])
      .flatMap((row): ContentPackConfigItem[] => {
        const p = record(row);
        if (!p || typeof p.id !== 'string' || typeof p.identifier !== 'string') return [];
        return [{
          id: p.id,
          identifier: p.identifier,
          providerName: names.get(p.identifier) || p.identifier,
          version: typeof p.version === 'string' ? p.version : null,
          hasCredentials: p.hasCredentials === true,
          isActive: p.isActive === true,
          createdAtLabel: dateLabel(p.createdAt) || 'Tanggal tidak tersedia',
          updatedAtLabel: dateLabel(p.updatedAt) || 'Tanggal tidak tersedia',
        }];
      }),
  };
}

export function validateContentPackForm(form: ContentPackFormValues, allowed: readonly string[]): ExtendedFieldErrors {
  const errors: ExtendedFieldErrors = {};
  if (!form.identifier || (allowed.length && !allowed.includes(form.identifier))) {
    errors.identifier = 'Pilih paket konten yang tersedia.';
  }
  const parsed = parseExtraConfigJson(form.extraConfigJson);
  if (parsed.error) errors.extraConfigJson = parsed.error;
  const credErrors = validateCredentials(form.credentials);
  if (Object.keys(credErrors).length) errors.credentials = credErrors;
  return errors;
}

/** Persis contentPackUpsertSchema BE: {credentials?, extraConfig?}. */
export function buildContentPackUpsertBody(form: ContentPackFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const credentials = buildCredentials(form.credentials);
  if (credentials) body.credentials = credentials;
  const extra = parseExtraConfigJson(form.extraConfigJson).value;
  if (extra) body.extraConfig = extra;
  return body;
}

// ── Endpoint objects ─────────────────────────────────────────────────────────

export const commsConfigApi = {
  catalog: () => apiRequest<unknown>('/settings/comms/catalog').then(normalizeCommsCatalog),
  config: (catalog: readonly CommsCatalogItem[]) =>
    apiRequest<unknown>('/settings/comms/config').then((data) =>
      normalizeCommsConfigs(data, catalog),
    ),
  links: (catalog: readonly CommsCatalogItem[]) =>
    apiRequest<unknown>('/settings/comms/links').then((data) => normalizeCommsLinks(data, catalog)),
  upsert: (identifier: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/settings/comms/config/${encodeURIComponent(identifier)}`, {
      method: 'PUT',
      body,
    }),
  remove: (identifier: string) =>
    apiRequest<unknown>(`/settings/comms/config/${encodeURIComponent(identifier)}`, {
      method: 'DELETE',
    }),
};

export const vpnConfigApi = {
  catalog: () => apiRequest<unknown>('/settings/vpn/providers').then(normalizeVpnCatalog),
  list: (catalog: readonly VpnCatalogItem[]) =>
    apiRequest<unknown>('/settings/vpn/config').then((data) => normalizeVpnConfigs(data, catalog)),
  upsert: (identifier: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/settings/vpn/config/${encodeURIComponent(identifier)}`, {
      method: 'PUT',
      body,
    }),
  remove: (identifier: string) =>
    apiRequest<unknown>(`/settings/vpn/config/${encodeURIComponent(identifier)}`, {
      method: 'DELETE',
    }),
};

export const contentPackConfigApi = {
  catalog: () => apiRequest<unknown>('/settings/content-packs/providers').then(normalizeContentPackCatalog),
  config: (catalog: readonly ContentPackCatalogItem[]) =>
    apiRequest<unknown>('/settings/content-packs/config').then((data) =>
      normalizeContentPackConfigState(data, catalog),
    ),
  upsert: (identifier: string, body: Record<string, unknown>) =>
    apiRequest<unknown>(`/settings/content-packs/config/${encodeURIComponent(identifier)}`, {
      method: 'PUT',
      body,
    }),
  setActive: (identifier: string) =>
    apiRequest<unknown>(`/settings/content-packs/config/${encodeURIComponent(identifier)}/set-active`, {
      method: 'POST',
    }),
  deactivate: () =>
    apiRequest<unknown>('/settings/content-packs/deactivate', { method: 'POST' }),
  remove: (identifier: string) =>
    apiRequest<unknown>(`/settings/content-packs/config/${encodeURIComponent(identifier)}`, {
      method: 'DELETE',
    }),
};
