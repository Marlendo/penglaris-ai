import { apiRequest, ApiError } from './client';

/**
 * Kontrak BE 4f (apps/api/src/routes/campaigns.ts + campaign-service.ts):
 * - GET /campaigns?page=0&limit=20&archived=true|false → { campaigns: [...] }
 * - POST /campaigns strict { name (1..255), color?, description? (≤5000),
 *     startDate?, endDate? (YYYY-MM-DD...), archived?, utmEnabled?, client?, project?, tags?, goals? }
 * - GET/PATCH/PUT/DELETE /campaigns/:id (soft-delete)
 * Response sengaja TIDAK memuat shareToken/shareEnabled.
 */
export interface Campaign {
  id: string;
  name: string;
  description?: string | null;
  color?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  archived?: boolean;
  client?: string | null;
  project?: string | null;
  tags?: string[] | null;
  createdAt?: string;
  updatedAt?: string;
}

/** Bentuk aman untuk tampilan: tanpa id, shareToken, organizationId, createdById. */
export interface CampaignDisplay {
  name: string;
  description?: string;
  dateLabel: string;
  statusLabel: 'Aktif' | 'Diarsipkan';
  archived: boolean;
}

export function formatCampaignDate(value: string | null | undefined): string {
  if (!value) return 'Tanggal belum ditentukan';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal belum ditentukan';
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(date);
}

export function normalizeCampaign(raw: unknown): Campaign | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string') return null;
  return {
    id: typeof r.id === 'string' ? r.id : '',
    name: r.name,
    ...(typeof r.description === 'string' && r.description ? { description: r.description } : {}),
    ...(typeof r.color === 'string' ? { color: r.color } : {}),
    ...(typeof r.startDate === 'string' ? { startDate: r.startDate } : {}),
    ...(typeof r.endDate === 'string' ? { endDate: r.endDate } : {}),
    ...(typeof r.archived === 'boolean' ? { archived: r.archived } : {}),
    ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
    ...(typeof r.updatedAt === 'string' ? { updatedAt: r.updatedAt } : {}),
  };
}

export function normalizeCampaigns(payload: unknown): Campaign[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const list = Array.isArray(payload)
    ? payload
    : obj && Array.isArray(obj.campaigns)
      ? obj.campaigns
      : [];
  return list.map(normalizeCampaign).filter((c): c is Campaign => c !== null);
}

export function toCampaignDisplay(campaign: Campaign): CampaignDisplay {
  const archived = campaign.archived === true;
  const hasDates = Boolean(campaign.startDate || campaign.endDate);
  return {
    name: campaign.name,
    ...(campaign.description ? { description: campaign.description } : {}),
    dateLabel: hasDates
      ? `${formatCampaignDate(campaign.startDate)} – ${formatCampaignDate(campaign.endDate)}`
      : 'Tanggal belum ditentukan',
    statusLabel: archived ? 'Diarsipkan' : 'Aktif',
    archived,
  };
}

export interface CampaignFormValues {
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  archived: boolean;
}

export interface CampaignFieldErrors {
  name?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
}

/** Validasi tanggal end > start per field (mengikuti assertDateOrder BE). */
export function validateCampaignForm(values: CampaignFormValues): {
  errors: CampaignFieldErrors;
  payload?: { name: string; description?: string; startDate?: string; endDate?: string; archived?: boolean };
} {
  const errors: CampaignFieldErrors = {};
  const name = values.name.trim();
  const description = values.description.trim();
  if (!name) errors.name = 'Nama kampanye wajib diisi.';
  else if (name.length > 255) errors.name = 'Nama kampanye maksimal 255 karakter.';
  if (description.length > 5000) errors.description = 'Deskripsi maksimal 5000 karakter.';

  const startMs = values.startDate ? new Date(values.startDate).getTime() : undefined;
  const endMs = values.endDate ? new Date(values.endDate).getTime() : undefined;
  if (values.startDate && (startMs === undefined || Number.isNaN(startMs))) {
    errors.startDate = 'Tanggal mulai belum valid.';
  }
  if (values.endDate && (endMs === undefined || Number.isNaN(endMs))) {
    errors.endDate = 'Tanggal akhir belum valid.';
  }
  if (!errors.startDate && !errors.endDate && startMs !== undefined && endMs !== undefined && endMs <= startMs) {
    errors.endDate = 'Tanggal akhir harus setelah tanggal mulai.';
  }
  if (Object.keys(errors).length) return { errors };

  return {
    errors,
    payload: {
      name,
      ...(description ? { description } : {}),
      ...(values.startDate ? { startDate: values.startDate } : {}),
      ...(values.endDate ? { endDate: values.endDate } : {}),
      archived: values.archived,
    },
  };
}

export function mapCampaignFieldError(error: ApiError): CampaignFieldErrors | null {
  if (error.code === 'VALIDATION_ERROR' && error.status === 400) {
    return { name: error.message };
  }
  return null;
}

export const campaignApi = {
  list: (page = 0, limit = 20, archived?: boolean) => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (archived !== undefined) query.set('archived', archived ? 'true' : 'false');
    return apiRequest<unknown>(`/campaigns?${query}`).then(normalizeCampaigns);
  },
  get: (id: string) =>
    apiRequest<unknown>(`/campaigns/${encodeURIComponent(id)}`).then((data) => {
      const obj = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
      return normalizeCampaign(obj && 'campaign' in obj ? obj.campaign : data);
    }),
  create: (payload: NonNullable<ReturnType<typeof validateCampaignForm>['payload']>) =>
    apiRequest<unknown>('/campaigns', { method: 'POST', body: payload }),
  patch: (id: string, payload: Record<string, unknown>) =>
    apiRequest<unknown>(`/campaigns/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    }),
  remove: (id: string) =>
    apiRequest<unknown>(`/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
