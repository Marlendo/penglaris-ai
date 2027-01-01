import { apiRequest } from './client';

/** Kontrak BE 4a: {id, name, slug?}. `id` hanya untuk key React, tidak pernah ditampilkan. */
export interface Organization {
  id: string;
  name: string;
  slug?: string;
}

/** Bentuk aman untuk tampilan: tidak memuat id atau data internal lain. */
export interface OrganizationDisplay {
  name: string;
  slug?: string;
}

export function toOrgDisplay(org: Organization | OrganizationDisplay): OrganizationDisplay {
  return org.slug ? { name: org.name, slug: org.slug } : { name: org.name };
}

/** Menerima array langsung maupun array di dalam envelope (mis. {organizations: [...]}). */
export function normalizeOrganizations(
  payload: unknown,
): OrganizationDisplay[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  if (obj && obj.data && !Array.isArray(obj.organizations)) {
    return normalizeOrganizations(obj.data);
  }
  const raw = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.organizations)
      ? obj.organizations
      : [];
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is Organization =>
        !!item && typeof item === 'object' && typeof (item as Organization).name === 'string',
    )
    .map(toOrgDisplay);
}

export const orgApi = {
  list: async () => normalizeOrganizations(await apiRequest<unknown>('/organizations')),
  create: (name: string) =>
    apiRequest<unknown>('/organizations', { method: 'POST', body: { name } }),
};
