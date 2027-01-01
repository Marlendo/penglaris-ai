import { apiRequest, ApiError } from './client';

/**
 * Kontrak aktual BE 4l (apps/api/src/routes/announcements.ts + services/platform-read-service.ts):
 * - GET /settings/storage/audit-log?limit=1..100&offset>=0 (RBAC storage-config:manage → 403)
 *   → { logs: [{ id, action, entity, entityId, entityName, userId, createdAt }], total }
 * - Whitelist sengaja TANPA `details`; org-scoped lewat X-Org-Id.
 *
 * Tidak ada nama/email aktor di respons BE → userId tidak pernah ditampilkan.
 * Kode `action`/`entity` dipetakan ke label kerja Bahasa Indonesia.
 */

export const AUDIT_PAGE_LIMIT = 25;

/** Sumber: apps/frontend/src/components/settings/storage/audit.tab.tsx:51-60 */
export const AUDIT_ACTION_LABELS: Readonly<Record<string, string>> = {
  'storage.create': 'Dibuat',
  'storage.update': 'Diperbarui',
  'storage.delete': 'Dihapus',
  'storage.mount': 'Dipasang',
  'storage.unmount': 'Dilepas',
  'storage.set-default-folder': 'Ditetapkan sebagai folder utama',
  'storage.migrate': 'Dimigrasikan',
};

export const AUDIT_ENTITY_LABELS: Readonly<Record<string, string>> = {
  file: 'Berkas',
  folder: 'Folder',
  provider: 'Penyedia',
  storage: 'Penyimpanan',
  storage_config: 'Konfigurasi penyimpanan',
};

export const AUDIT_ACTOR_USER = 'Pengguna tim';
export const AUDIT_ACTOR_SYSTEM = 'Sistem';
export const AUDIT_UNKNOWN_ACTION = 'Tindakan tercatat';
export const AUDIT_UNKNOWN_ENTITY = 'Item';

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function humanDate(value: unknown): string {
  if (typeof value !== 'string') return 'Tanggal tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export interface AuditLogDisplay {
  /** `id` hanya kunci React/aksi, tidak pernah dirender sebagai teks. */
  id: string;
  actionLabel: string;
  actorLabel: string;
  targetLabel: string;
  entityLabel: string;
  dateLabel: string;
}

/** Whitelist tampilan: membuang details, entityId, userId, organizationId, action/entity mentah. */
export function normalizeAuditLog(row: unknown): AuditLogDisplay | null {
  const r = record(row);
  if (!r || typeof r.id !== 'string') return null;
  const action = typeof r.action === 'string' ? r.action : '';
  const entity = typeof r.entity === 'string' ? r.entity : '';
  const entityName = typeof r.entityName === 'string' && r.entityName.trim() ? r.entityName.trim() : null;
  const userIdPresent = typeof r.userId === 'string' && r.userId.trim().length > 0;
  return {
    id: r.id,
    actionLabel: AUDIT_ACTION_LABELS[action] || AUDIT_UNKNOWN_ACTION,
    actorLabel: userIdPresent ? AUDIT_ACTOR_USER : AUDIT_ACTOR_SYSTEM,
    targetLabel: entityName || AUDIT_ENTITY_LABELS[entity] || AUDIT_UNKNOWN_ENTITY,
    entityLabel: AUDIT_ENTITY_LABELS[entity] || AUDIT_UNKNOWN_ENTITY,
    dateLabel: humanDate(r.createdAt),
  };
}

export interface AuditLogPage {
  items: AuditLogDisplay[];
  total: number;
}

export function normalizeAuditLogPage(payload: unknown, offset: number): AuditLogPage {
  const obj = record(payload) || {};
  const items = (Array.isArray(obj.logs) ? obj.logs : [])
    .map(normalizeAuditLog)
    .filter((v): v is AuditLogDisplay => v !== null);
  const total =
    typeof obj.total === 'number' && Number.isFinite(obj.total) && obj.total >= 0
      ? obj.total
      : items.length + offset;
  return { items, total };
}

export interface AuditPagination {
  totalPages: number;
  hasPrevious: boolean;
  hasNext: boolean;
}

/** Pagination berdasarkan limit/offset + total dari BE. */
export function auditPagination(
  limit: number,
  offset: number,
  total: number,
  pageIndex: number,
): AuditPagination {
  return {
    totalPages: Math.max(1, Math.ceil(total / limit)),
    hasPrevious: pageIndex > 0,
    hasNext: offset + limit < total,
  };
}

export function mapAuditError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 403) {
    return 'Anda tidak memiliki izin untuk melihat catatan aktivitas penyimpanan organisasi ini.';
  }
  return err instanceof ApiError ? err.message : fallback;
}

export const auditLogApi = {
  list: (limit: number, offset: number) =>
    apiRequest<unknown>(`/settings/storage/audit-log?limit=${limit}&offset=${offset}`).then((p) =>
      normalizeAuditLogPage(p, offset),
    ),
};
