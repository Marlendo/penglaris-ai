import { ApiError, apiRequest } from './client';
import { fileContentUrl } from './files';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function dateLabel(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Tanggal tidak tersedia'
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export interface ApprovedAppItem {
  id: string;
  appName: string;
  description: string | null;
  pictureSrc: string | null;
  scope: string | null;
  createdAtLabel: string;
}

export interface FederationGrantItem {
  id: string;
  clientName: string;
  organizationName: string | null;
  scope: string | null;
  createdAtLabel: string;
}

/** Whitelist BE: tanpa accessToken, refreshToken, clientId, clientSecret, userId. */
export function normalizeApprovedApps(payload: unknown): ApprovedAppItem[] {
  const list = Array.isArray(payload) ? payload : [];
  return list.flatMap((row): ApprovedAppItem[] => {
    const r = record(row);
    if (!r || typeof r.id !== 'string') return [];
    const app = record(r.oauthApp) || {};
    const picture = record(app.picture);
    const pictureId = typeof picture?.id === 'string' ? picture.id : null;
    const picturePath = typeof picture?.path === 'string' ? picture.path : null;
    const name = typeof app.name === 'string' && app.name.trim() ? app.name : null;
    return [{
      id: r.id,
      appName: name || 'Aplikasi tanpa nama',
      description: typeof app.description === 'string' && app.description.trim() ? app.description : null,
      pictureSrc: pictureId && picturePath ? fileContentUrl(pictureId) : null,
      scope: typeof r.scope === 'string' && r.scope.trim() ? r.scope : null,
      createdAtLabel: dateLabel(r.createdAt),
    }];
  });
}

export function normalizeFederationGrants(payload: unknown): FederationGrantItem[] {
  const list = Array.isArray(payload) ? payload : [];
  return list.flatMap((row): FederationGrantItem[] => {
    const r = record(row);
    if (!r || typeof r.id !== 'string') return [];
    const client = record(r.client) || {};
    const organization = record(r.organization) || {};
    return [{
      id: r.id,
      clientName: typeof client.name === 'string' && client.name.trim() ? client.name : 'Federasi akun',
      organizationName: typeof organization.name === 'string' && organization.name.trim() ? organization.name : null,
      scope: typeof r.scope === 'string' && r.scope.trim() ? r.scope : null,
      createdAtLabel: dateLabel(r.createdAt),
    }];
  });
}

export function mapApprovedAppsError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Sesi Anda berakhir. Masuk kembali untuk mengelola akses aplikasi.';
    if (err.status === 404) return 'Akses yang dimaksud tidak ditemukan atau telah dicabut.';
    if (err.status === 400) return 'Permintaan tidak dapat diproses. Coba lagi.';
  }
  return fallback;
}

export const approvedAppsApi = {
  listApps: () => apiRequest<unknown>('/user/approved-apps').then(normalizeApprovedApps),
  revokeApp: (id: string) =>
    apiRequest<unknown>(`/user/approved-apps/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listFederation: () =>
    apiRequest<unknown>('/user/approved-apps/federation').then(normalizeFederationGrants),
  revokeFederation: (id: string) =>
    apiRequest<unknown>(`/user/approved-apps/federation/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
