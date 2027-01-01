import { apiRequest, ApiError } from './client';

/**
 * Kontrak aktual BE 4l (apps/api/src/routes/api-keys.ts + services/api-key-service.ts):
 * - GET /user/api-keys → { apiKeys: [metadata] }
 * - POST /user/api-keys strict { name (1..100), expiresAt? (ISO 8601) } → 201
 *   { apiKey: { plaintext, prefix, name, expiresAt } } (plaintext HANYA sekali)
 * - POST /user/api-keys/:id/rotate strict { name?, expiresAt? } →
 *   { apiKey: { plaintext, prefix, name, expiresAt } }
 * - DELETE /user/api-keys/:id → { apiKey: metadata } (revoke soft)
 * Auth-only (tanpa RBAC khusus), CSRF mutasi, X-Org-Id dari OrgProvider.
 */

export const API_KEY_NAME_MAX = 100;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function humanDate(value: unknown, withTime = false): string {
  if (typeof value !== 'string') return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' } : {}),
  }).format(date);
}

export type ApiKeyStatus = 'active' | 'expired' | 'revoked';

export const API_KEY_STATUS_LABELS: Record<ApiKeyStatus, string> = {
  active: 'Aktif',
  expired: 'Kedaluwarsa',
  revoked: 'Dicabut',
};

export interface ApiKeyItem {
  id: string;
  name: string;
  prefix: string;
  status: ApiKeyStatus;
  createdAtLabel: string;
  lastUsedAtLabel: string | null;
  expiresAtLabel: string | null;
}

export interface ApiKeyDisplay {
  name: string;
  prefix: string;
  statusLabel: string;
  createdAtLabel: string;
  lastUsedAtLabel: string | null;
  expiresAtLabel: string | null;
}

/** `id` hanya untuk path aksi (rotate/revoke), tidak pernah dirender. */
export function normalizeApiKeys(payload: unknown): ApiKeyItem[] {
  const obj = record(payload) || {};
  return (Array.isArray(obj.apiKeys) ? obj.apiKeys : [])
    .map((row): ApiKeyItem | null => {
      const r = record(row);
      if (!r || typeof r.id !== 'string' || typeof r.name !== 'string' || typeof r.prefix !== 'string') {
        return null;
      }
      const status: ApiKeyStatus =
        r.status === 'revoked' || r.status === 'expired' ? r.status : 'active';
      return {
        id: r.id,
        name: r.name,
        prefix: r.prefix,
        status,
        createdAtLabel: humanDate(r.createdAt, true),
        lastUsedAtLabel: r.lastUsedAt ? humanDate(r.lastUsedAt, true) : null,
        expiresAtLabel: r.expiresAt ? humanDate(r.expiresAt) : null,
      };
    })
    .filter((k): k is ApiKeyItem => k !== null);
}

export function toApiKeyDisplay(item: ApiKeyItem): ApiKeyDisplay {
  return {
    name: item.name,
    prefix: item.prefix,
    statusLabel: API_KEY_STATUS_LABELS[item.status],
    createdAtLabel: item.createdAtLabel,
    lastUsedAtLabel: item.lastUsedAtLabel,
    expiresAtLabel: item.expiresAtLabel,
  };
}

export interface RevealedKey {
  plaintext: string;
  prefix: string;
  name: string;
}

/** Plaintext hanya boleh hidup di state dialog sekali pakai ini. */
export function createRevealedKey(payload: unknown): RevealedKey | null {
  const r = record(payload);
  if (!r || typeof r.plaintext !== 'string' || !r.plaintext) return null;
  return {
    plaintext: r.plaintext,
    prefix: typeof r.prefix === 'string' ? r.prefix : '',
    name: typeof r.name === 'string' ? r.name : 'Kunci API',
  };
}

export function clearRevealedKey(): null {
  return null;
}

export interface ApiKeyFormErrors {
  name?: string;
  expiresAt?: string;
}

export function validateApiKeyForm(values: {
  name: string;
  expiresAt: string;
}): { errors: ApiKeyFormErrors; payload?: { name: string; expiresAt?: string } } {
  const errors: ApiKeyFormErrors = {};
  const name = values.name.trim();
  const expiresAt = values.expiresAt.trim();
  if (!name) errors.name = 'Nama kunci wajib diisi.';
  else if (name.length > API_KEY_NAME_MAX)
    errors.name = `Nama kunci maksimal ${API_KEY_NAME_MAX} karakter.`;
  if (expiresAt) {
    if (!ISO_DATE_PATTERN.test(expiresAt))
      errors.expiresAt = 'Gunakan tanggal kedaluwarsa yang valid.';
    else if (new Date(expiresAt).getTime() <= Date.now())
      errors.expiresAt = 'Tanggal kedaluwarsa harus di masa depan.';
  }
  if (Object.keys(errors).length) return { errors };
  return { errors, payload: { name, ...(expiresAt ? { expiresAt } : {}) } };
}

export function mapApiKeysError(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export const apiKeysApi = {
  list: () => apiRequest<unknown>('/user/api-keys').then(normalizeApiKeys),
  create: (payload: { name: string; expiresAt?: string }) =>
    apiRequest<unknown>('/user/api-keys', { method: 'POST', body: payload }),
  rotate: (id: string) =>
    apiRequest<unknown>(`/user/api-keys/${encodeURIComponent(id)}/rotate`, {
      method: 'POST',
      body: {},
    }),
  revoke: (id: string) =>
    apiRequest<unknown>(`/user/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
