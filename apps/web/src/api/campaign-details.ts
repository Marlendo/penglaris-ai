import { apiRequest } from './client';

/**
 * Kontrak BE 4f items & notes (apps/api/src/routes/campaigns.ts + campaign-service.ts):
 * - GET /campaigns/:id/items → { items: [{ entityType, entityId, createdAt }] }
 * - POST /campaigns/:id/items strict { entityType (post|channel|vpn|llm|brand|storage|file|set|signature), entityId }
 * - DELETE /campaigns/:id/items/:entityType/:entityId
 * - GET /campaigns/:id/notes → { notes: [shapeNote] }
 * - POST /campaigns/:id/notes strict { content (1..20000), parentId?, mentions? }
 * - PATCH|PUT /campaigns/:id/notes/:noteId strict { content }
 * - DELETE /campaigns/:id/notes/:noteId (pembuat/super-admin)
 * - POST .../notes/:noteId/pin strict { pinned: boolean }
 * - POST .../notes/:noteId/resolve strict { resolved: boolean }
 * - POST .../notes/:noteId/reactions strict { emoji }
 */
export const ENTITY_SLUGS = [
  'post',
  'channel',
  'vpn',
  'llm',
  'brand',
  'storage',
  'file',
  'set',
  'signature',
] as const;
export type EntitySlug = (typeof ENTITY_SLUGS)[number];

export const ENTITY_LABELS: Record<EntitySlug, string> = {
  post: 'Postingan',
  channel: 'Channel',
  vpn: 'VPN',
  llm: 'Model AI',
  brand: 'Merek',
  storage: 'Penyimpanan',
  file: 'Berkas',
  set: 'Kumpulan',
  signature: 'Tanda tangan',
};

export interface CampaignItem {
  entityType: EntitySlug;
  entityId: string;
  createdAt?: string;
}

export interface NoteReaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

export interface CampaignNote {
  id: string;
  parentId?: string | null;
  content: string;
  pinned: boolean;
  resolved: boolean;
  createdAt?: string;
  editedAt?: string | null;
  reactions: NoteReaction[];
  /** Hanya penentu tombol edit/hapus; berasal dari perbandingan internal dengan sesi. */
  mine: boolean;
}

/** Bentuk aman untuk tampilan: tanpa id, createdById, organizationId, mentions. */
export interface NoteDisplay {
  content: string;
  pinned: boolean;
  resolved: boolean;
  dateLabel: string;
  edited: boolean;
  reactions: NoteReaction[];
}

export const NOTE_REACTION_EMOJIS = ['👍', '❤️', '🎉', '👏', '💡'] as const;

export function normalizeItems(payload: unknown): CampaignItem[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const raw = obj && Array.isArray(obj.items) ? obj.items : [];
  return raw
    .map((entry): CampaignItem | null => {
      if (!entry || typeof entry !== 'object') return null;
      const r = entry as Record<string, unknown>;
      if (typeof r.entityId !== 'string' || typeof r.entityType !== 'string') return null;
      if (!(ENTITY_SLUGS as readonly string[]).includes(r.entityType)) return null;
      return {
        entityType: r.entityType as EntitySlug,
        entityId: r.entityId,
        ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
      };
    })
    .filter((item): item is CampaignItem => item !== null);
}

export function normalizeNotes(payload: unknown, currentUserId?: string): CampaignNote[] {
  const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  const raw = obj && Array.isArray(obj.notes) ? obj.notes : [];
  return raw
    .map((entry): CampaignNote | null => {
      if (!entry || typeof entry !== 'object') return null;
      const r = entry as Record<string, unknown>;
      if (typeof r.id !== 'string' || typeof r.content !== 'string') return null;
      const reactions: NoteReaction[] = Array.isArray(r.reactions)
        ? r.reactions
            .map((x): NoteReaction | null => {
              if (!x || typeof x !== 'object') return null;
              const v = x as Record<string, unknown>;
              if (typeof v.emoji !== 'string' || typeof v.count !== 'number') return null;
              return {
                emoji: v.emoji,
                count: v.count,
                reactedByMe: v.reactedByMe === true,
              };
            })
            .filter((x): x is NoteReaction => x !== null)
        : [];
      return {
        id: r.id,
        parentId: typeof r.parentId === 'string' ? r.parentId : null,
        content: r.content,
        pinned: r.pinned === true,
        resolved: Boolean(r.resolvedAt),
        ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
        ...(typeof r.editedAt === 'string' ? { editedAt: r.editedAt } : {}),
        reactions,
        mine: Boolean(currentUserId && r.createdById === currentUserId),
      };
    })
    .filter((note): note is CampaignNote => note !== null);
}

export function noteDateLabel(value: string | undefined): string {
  if (!value) return 'Tanggal tidak tersedia';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak tersedia';
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function toNoteDisplay(note: CampaignNote): NoteDisplay {
  return {
    content: note.content,
    pinned: note.pinned,
    resolved: note.resolved,
    dateLabel: noteDateLabel(note.createdAt),
    edited: Boolean(note.editedAt),
    reactions: note.reactions.map((r) => ({ ...r })),
  };
}

export function validateNoteContent(content: string): string | null {
  const clean = content.trim();
  if (!clean) return 'Isi catatan wajib diisi.';
  if (clean.length > 20000) return 'Catatan maksimal 20000 karakter.';
  return null;
}

const path = (campaignId: string, suffix = '') =>
  `/campaigns/${encodeURIComponent(campaignId)}${suffix}`;

export const campaignItemsApi = {
  list: (campaignId: string) =>
    apiRequest<unknown>(path(campaignId, '/items')).then(normalizeItems),
  add: (campaignId: string, input: { entityType: EntitySlug; entityId: string }) =>
    apiRequest<unknown>(path(campaignId, '/items'), { method: 'POST', body: input }),
  remove: (campaignId: string, entityType: EntitySlug, entityId: string) =>
    apiRequest<unknown>(path(campaignId, `/items/${entityType}/${encodeURIComponent(entityId)}`), {
      method: 'DELETE',
    }),
};

export const campaignNotesApi = {
  list: (campaignId: string, currentUserId?: string) =>
    apiRequest<unknown>(path(campaignId, '/notes')).then((data) =>
      normalizeNotes(data, currentUserId),
    ),
  create: (campaignId: string, input: { content: string; parentId?: string }) =>
    apiRequest<unknown>(path(campaignId, '/notes'), { method: 'POST', body: input }),
  edit: (campaignId: string, noteId: string, content: string) =>
    apiRequest<unknown>(path(campaignId, `/notes/${encodeURIComponent(noteId)}`), {
      method: 'PATCH',
      body: { content },
    }),
  remove: (campaignId: string, noteId: string) =>
    apiRequest<unknown>(path(campaignId, `/notes/${encodeURIComponent(noteId)}`), {
      method: 'DELETE',
    }),
  setPinned: (campaignId: string, noteId: string, pinned: boolean) =>
    apiRequest<unknown>(path(campaignId, `/notes/${encodeURIComponent(noteId)}/pin`), {
      method: 'POST',
      body: { pinned },
    }),
  setResolved: (campaignId: string, noteId: string, resolved: boolean) =>
    apiRequest<unknown>(path(campaignId, `/notes/${encodeURIComponent(noteId)}/resolve`), {
      method: 'POST',
      body: { resolved },
    }),
  toggleReaction: (campaignId: string, noteId: string, emoji: string) =>
    apiRequest<unknown>(path(campaignId, `/notes/${encodeURIComponent(noteId)}/reactions`), {
      method: 'POST',
      body: { emoji },
    }),
};
