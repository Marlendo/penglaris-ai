import { apiRequest, ApiError } from './client';

/**
 * Kontrak BE 4h (apps/api/src/routes/settings.ts + services/settings-service.ts):
 * - GET/PATCH /auth/me/profile
 *   strict PATCH { name? (1..128), lastName?, bio? (≤2000), avatarUrl?,
 *     pictureId?, timezone?, preferredLanguage? }
 * - GET /organizations/:id/members → { members }
 * - POST /organizations/:id/members strict { email, roleId? }
 * - PATCH /organizations/:id/members/:userId/role strict { roleId }
 * - PATCH /organizations/:id/members/:userId/status strict { disabled }
 * - GET /roles → { roles }, GET /roles/:id/permissions → { role, permissions }
 * - GET /organizations/:id/subscription → { subscription }
 * Semua path org-scoped memakai header X-Org-Id dari OrgProvider.
 */

export interface ProfileData {
  name: string;
  lastName?: string | null;
  bio?: string | null;
  avatarUrl?: string | null;
  pictureId?: string | null;
  timezone?: string | null;
  preferredLanguage?: string | null;
}

export interface ProfileFormValues {
  name: string;
  lastName: string;
  bio: string;
  timezone: string;
  preferredLanguage: string;
}

export interface ProfileFieldErrors {
  name?: string;
  bio?: string;
  timezone?: string;
  preferredLanguage?: string;
}

export function normalizeProfile(payload: unknown): ProfileData {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const src =
    obj && obj.profile && typeof obj.profile === 'object'
      ? (obj.profile as Record<string, unknown>)
      : obj || {};
  const asString = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    name: asString(src.name) ?? '',
    lastName: asString(src.lastName),
    bio: asString(src.bio),
    avatarUrl: asString(src.avatarUrl),
    pictureId: asString(src.pictureId),
    timezone: asString(src.timezone),
    preferredLanguage: asString(src.preferredLanguage),
  };
}

export function validateProfileForm(values: ProfileFormValues): {
  errors: ProfileFieldErrors;
  payload?: Record<string, string>;
} {
  const errors: ProfileFieldErrors = {};
  const name = values.name.trim();
  const bio = values.bio.trim();
  const timezone = values.timezone.trim();
  const language = values.preferredLanguage.trim();

  if (!name) errors.name = 'Nama wajib diisi.';
  else if (name.length > 128) errors.name = 'Nama maksimal 128 karakter.';
  if (bio.length > 2000) errors.bio = 'Bio maksimal 2000 karakter.';
  if (timezone.length > 128) errors.timezone = 'Zona waktu maksimal 128 karakter.';
  if (language.length > 32) errors.preferredLanguage = 'Bahasa maksimal 32 karakter.';
  if (Object.keys(errors).length) return { errors };

  return {
    errors,
    payload: {
      name,
      ...(values.lastName.trim() ? { lastName: values.lastName.trim() } : {}),
      bio,
      timezone,
      preferredLanguage: language,
    },
  };
}

/** Anggota internal; `userId`/`roleId`/`pictureId` tidak pernah ditampilkan. */
export interface OrgMember {
  userId: string;
  email: string;
  name?: string | null;
  lastName?: string | null;
  roleId: string;
  role: string;
  roleKey: string;
  disabled: boolean;
  activated: boolean;
}

export interface MemberDisplay {
  displayName: string;
  email: string;
  roleLabel: string;
  statusLabel: 'Aktif' | 'Nonaktif';
  roleKey: string;
}

export function normalizeMembers(payload: unknown): OrgMember[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const raw = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.members)
      ? obj.members
      : [];
  return raw
    .map((entry): OrgMember | null => {
      if (!entry || typeof entry !== 'object') return null;
      const r = entry as Record<string, unknown>;
      if (typeof r.email !== 'string' || typeof r.userId !== 'string') return null;
      return {
        userId: r.userId,
        email: r.email,
        ...(typeof r.name === 'string' ? { name: r.name } : {}),
        ...(typeof r.lastName === 'string' ? { lastName: r.lastName } : {}),
        roleId: typeof r.roleId === 'string' ? r.roleId : '',
        role: typeof r.role === 'string' ? r.role : 'Anggota',
        roleKey: typeof r.roleKey === 'string' ? r.roleKey : '',
        disabled: r.disabled === true,
        activated: r.activated === true,
      };
    })
    .filter((m): m is OrgMember => m !== null);
}

export function toMemberDisplay(member: OrgMember): MemberDisplay {
  const fullName = [member.name, member.lastName].filter(Boolean).join(' ').trim();
  return {
    displayName: fullName || member.email,
    email: member.email,
    roleLabel: member.role || 'Anggota',
    statusLabel: member.disabled ? 'Nonaktif' : 'Aktif',
    roleKey: member.roleKey,
  };
}

export interface OrgRole {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  isSystem: boolean;
  permissions: string[];
}

export function normalizeRoles(payload: unknown): OrgRole[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const raw = obj && Array.isArray(obj.roles) ? obj.roles : [];
  return raw
    .map((entry): OrgRole | null => {
      if (!entry || typeof entry !== 'object') return null;
      const r = entry as Record<string, unknown>;
      if (typeof r.id !== 'string' || typeof r.name !== 'string') return null;
      return {
        id: r.id,
        key: typeof r.key === 'string' ? r.key : '',
        name: r.name,
        ...(typeof r.description === 'string' ? { description: r.description } : {}),
        isSystem: r.isSystem === true,
        permissions: Array.isArray(r.permissions)
          ? r.permissions.filter((p): p is string => typeof p === 'string')
          : [],
      };
    })
    .filter((r): r is OrgRole => r !== null);
}

export type BillingStatus = 'active' | 'trial' | 'none';

/** Kontrak aktual BE 4h: GET /organizations/:id/subscription */
export interface SubscriptionDisplay {
  active: boolean;
  status: BillingStatus;
  statusLabel: string;
  tierLabel: string;
  periodLabel: string;
  accessLabel: string;
  billingEnabled: boolean;
  gateAllowsAccess: boolean;
  isLifetime: boolean;
  totalChannels: number | null;
  cancelAtLabel: string | null;
  gracePeriodEndLabel: string | null;
  createdAtLabel: string | null;
  updatedAtLabel: string | null;
}

function humanDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(date);
}

/** Whitelist: membuang `id` subscription dan seluruh id internal lainnya. */
export function normalizeSubscription(payload: unknown): SubscriptionDisplay {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const raw = obj && obj.subscription && typeof obj.subscription === 'object'
    ? (obj.subscription as Record<string, unknown>)
    : null;
  const status: BillingStatus =
    obj?.status === 'active' || obj?.status === 'trial' ? obj.status : 'none';
  const statusLabel =
    status === 'active'
      ? 'Langganan aktif'
      : status === 'trial'
        ? 'Masa percobaan'
        : 'Belum ada langganan aktif';
  const tier = typeof raw?.tier === 'string' && raw.tier.trim() ? raw.tier.trim() : null;
  const period = typeof raw?.period === 'string' && raw.period.trim() ? raw.period.trim() : null;
  const gateAllowsAccess = obj?.gateAllowsAccess === true;
  return {
    active: obj?.active === true,
    status,
    statusLabel,
    /** Nilai tier/period apa adanya dari BE; tidak mengarang nama paket. */
    tierLabel: tier || 'Tidak ditentukan',
    periodLabel: period || 'Tidak ditentukan',
    accessLabel: gateAllowsAccess ? 'Akses tersedia' : 'Akses terbatas',
    billingEnabled: obj?.billingEnabled === true,
    gateAllowsAccess,
    isLifetime: raw?.isLifetime === true,
    totalChannels:
      typeof raw?.totalChannels === 'number' && Number.isFinite(raw.totalChannels)
        ? raw.totalChannels
        : null,
    cancelAtLabel: humanDate(raw?.cancelAt),
    gracePeriodEndLabel: humanDate(raw?.gracePeriodEnd),
    createdAtLabel: humanDate(raw?.createdAt),
    updatedAtLabel: humanDate(raw?.updatedAt),
  };
}

const orgPath = (orgId: string, suffix = '') =>
  `/organizations/${encodeURIComponent(orgId)}${suffix}`;

export const settingsApi = {
  getProfile: () => apiRequest<unknown>('/auth/me/profile').then(normalizeProfile),
  patchProfile: (payload: Record<string, string>) =>
    apiRequest<unknown>('/auth/me/profile', { method: 'PATCH', body: payload }).then(normalizeProfile),
  listMembers: (orgId: string) =>
    apiRequest<unknown>(orgPath(orgId, '/members')).then(normalizeMembers),
  addMember: (orgId: string, input: { email: string; roleId?: string }) =>
    apiRequest<unknown>(orgPath(orgId, '/members'), { method: 'POST', body: input }),
  changeRole: (orgId: string, userId: string, roleId: string) =>
    apiRequest<unknown>(orgPath(orgId, `/members/${encodeURIComponent(userId)}/role`), {
      method: 'PATCH',
      body: { roleId },
    }),
  setDisabled: (orgId: string, userId: string, disabled: boolean) =>
    apiRequest<unknown>(orgPath(orgId, `/members/${encodeURIComponent(userId)}/status`), {
      method: 'PATCH',
      body: { disabled },
    }),
  listRoles: () => apiRequest<unknown>('/roles').then(normalizeRoles),
  getRolePermissions: (roleId: string) =>
    apiRequest<unknown>(`/roles/${encodeURIComponent(roleId)}/permissions`),
  getSubscription: (orgId: string) =>
    apiRequest<unknown>(orgPath(orgId, '/subscription')).then(normalizeSubscription),
};

export function mapSettingsError(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}
