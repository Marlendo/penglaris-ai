import { apiRequest } from './client';

/** Kontrak BE: GET /integrations → { integrations: [{ id, name?, providerIdentifier?, ... }] }. */
export interface Integration {
  id: string;
  name?: string;
  providerIdentifier?: string;
  provider?: string;
  channel?: string;
  type?: string;
  disabled?: boolean;
}

/** Bentuk aman untuk tampilan picker: tidak mengandung id/secret/internalId. */
export interface IntegrationDisplay {
  id: string;
  label: string;
}

export function toIntegrationDisplay(raw: Integration): IntegrationDisplay {
  const label =
    (typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : undefined) ??
    (typeof raw.providerIdentifier === 'string' && raw.providerIdentifier.trim()
      ? raw.providerIdentifier.trim()
      : undefined) ??
    (typeof raw.provider === 'string' && raw.provider.trim() ? raw.provider.trim() : undefined) ??
    (typeof raw.channel === 'string' && raw.channel.trim() ? raw.channel.trim() : undefined) ??
    'Channel';
  return { id: raw.id, label };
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

export const integrationApi = {
  list: () =>
    apiRequest<unknown>('/integrations').then(normalizeIntegrations),
};
