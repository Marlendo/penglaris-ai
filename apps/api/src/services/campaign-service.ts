import { and, desc, eq, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import {
  campaignItems,
  campaignNoteReactions,
  campaignNotes,
  campaigns,
  files,
  integrations,
  posts,
  sets,
  userOrganizations,
} from '@penglaris/db';
import { ENTITY_ENUM_TO_SLUG, slugToEntityType } from '../lib/campaign-entities';
import { randomToken } from '../lib/crypto';
import type { NotificationService } from './notification-service';

export interface CampaignGoal {
  metric: 'impressions' | 'likes' | 'comments' | 'clicks' | 'posts' | 'followers';
  target: number;
}

export interface CreateCampaignInput {
  name: string;
  color?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  archived?: boolean;
  utmEnabled?: boolean;
  client?: string;
  project?: string;
  tags?: string[];
  goals?: CampaignGoal[];
}

export type UpdateCampaignInput = Partial<CreateCampaignInput>;

export interface CreateNoteInput {
  content: string;
  parentId?: string;
  mentions?: string[];
}

type CampaignRow = typeof campaigns.$inferSelect;
type NoteRow = typeof campaignNotes.$inferSelect;

/** `shareToken`/`shareEnabled` sengaja tidak diekspos (campaigns.service.ts:91-96). */
function toCampaign(row: CampaignRow) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    color: row.color,
    description: row.description,
    startDate: row.startDate,
    endDate: row.endDate,
    archived: row.archived,
    createdById: row.createdById,
    client: row.client,
    project: row.project,
    tags: row.tags,
    goals: row.goals,
    utmEnabled: row.utmEnabled,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

function assertDateOrder(start?: Date | null, end?: Date | null): void {
  if (start && end && end.getTime() <= start.getTime()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Tanggal akhir harus setelah tanggal mulai.');
  }
}

export class CampaignService {
  constructor(
    private readonly db: LocalDbClient,
    private readonly notifyService: NotificationService,
  ) {}

  private scopedCampaign(orgId: string, id: string): CampaignRow {
    const row = this.db
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.id, id), eq(campaigns.organizationId, orgId), isNull(campaigns.deletedAt)))
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Kampanye tidak ditemukan.');
    return row;
  }

  private scopedNote(orgId: string, campaignId: string, noteId: string): NoteRow {
    const row = this.db
      .select()
      .from(campaignNotes)
      .where(
        and(
          eq(campaignNotes.id, noteId),
          eq(campaignNotes.campaignId, campaignId),
          eq(campaignNotes.organizationId, orgId),
          isNull(campaignNotes.deletedAt),
        ),
      )
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Catatan tidak ditemukan.');
    return row;
  }

  list(orgId: string, page = 0, limit = 20, archived?: boolean) {
    const conditions = [eq(campaigns.organizationId, orgId), isNull(campaigns.deletedAt)];
    if (archived !== undefined) conditions.push(eq(campaigns.archived, archived));
    const rows = this.db
      .select()
      .from(campaigns)
      .where(and(...conditions))
      .orderBy(desc(campaigns.createdAt))
      .limit(Math.min(Math.max(limit, 1), 100))
      .offset(Math.max(page, 0) * Math.min(Math.max(limit, 1), 100))
      .all();
    return rows.map(toCampaign);
  }

  get(orgId: string, id: string) {
    return toCampaign(this.scopedCampaign(orgId, id));
  }

  create(orgId: string, userId: string, input: CreateCampaignInput) {
    const startDate = input.startDate ? new Date(input.startDate) : null;
    const endDate = input.endDate ? new Date(input.endDate) : null;
    assertDateOrder(startDate, endDate);
    const id = randomToken(16);
    this.db
      .insert(campaigns)
      .values({
        id,
        organizationId: orgId,
        name: input.name.trim(),
        color: input.color,
        description: input.description,
        startDate,
        endDate,
        archived: input.archived ?? false,
        utmEnabled: input.utmEnabled ?? false,
        client: input.client,
        project: input.project,
        tags: input.tags,
        goals: input.goals,
        createdById: userId,
      })
      .run();
    return toCampaign(this.scopedCampaign(orgId, id));
  }

  patch(orgId: string, id: string, input: UpdateCampaignInput) {
    const existing = this.scopedCampaign(orgId, id);
    const startDate = input.startDate !== undefined ? (input.startDate ? new Date(input.startDate) : null) : existing.startDate;
    const endDate = input.endDate !== undefined ? (input.endDate ? new Date(input.endDate) : null) : existing.endDate;
    assertDateOrder(startDate, endDate);
    this.db
      .update(campaigns)
      .set({
        name: input.name?.trim(),
        color: input.color,
        description: input.description,
        startDate,
        endDate,
        archived: input.archived,
        utmEnabled: input.utmEnabled,
        client: input.client,
        project: input.project,
        tags: input.tags,
        goals: input.goals,
      })
      .where(and(eq(campaigns.id, id), eq(campaigns.organizationId, orgId), isNull(campaigns.deletedAt)))
      .run();
    return toCampaign(this.scopedCampaign(orgId, id));
  }

  /** Soft-delete (campaigns.repository.ts:103-105). */
  remove(orgId: string, id: string): { success: true } {
    this.scopedCampaign(orgId, id);
    this.db
      .update(campaigns)
      .set({ deletedAt: new Date() })
      .where(and(eq(campaigns.id, id), eq(campaigns.organizationId, orgId), isNull(campaigns.deletedAt)))
      .run();
    return { success: true };
  }

  // ── Items ────────────────────────────────────────────────────

  private assertEntityOwned(orgId: string, entityType: ReturnType<typeof slugToEntityType>, entityId: string): void {
    if (entityType === 'INTEGRATION') {
      const row = this.db
        .select({ id: integrations.id })
        .from(integrations)
        .where(and(eq(integrations.id, entityId), eq(integrations.organizationId, orgId), isNull(integrations.deletedAt)))
        .get();
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Item tidak ditemukan.');
    } else if (entityType === 'FILE') {
      const row = this.db
        .select({ id: files.id })
        .from(files)
        .where(and(eq(files.id, entityId), eq(files.organizationId, orgId), isNull(files.deletedAt)))
        .get();
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Item tidak ditemukan.');
    } else if (entityType === 'SETS') {
      const row = this.db
        .select({ id: sets.id })
        .from(sets)
        .where(and(eq(sets.id, entityId), eq(sets.organizationId, orgId)))
        .get();
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Item tidak ditemukan.');
    }
    // Tipe lain (vpn/llm/brand/storage/signature): kepemilikan campaign sudah
    // diverifikasi; resolver detail per-entity ditunda (lihat laporan).
  }

  addItem(orgId: string, campaignId: string, userId: string, input: { entityType: string; entityId: string }) {
    this.scopedCampaign(orgId, campaignId);
    const entityType = slugToEntityType(input.entityType);
    this.assertEntityOwned(orgId, entityType, input.entityId);

    if (entityType === 'POST') {
      const post = this.db
        .select({ id: posts.id })
        .from(posts)
        .where(and(eq(posts.id, input.entityId), eq(posts.organizationId, orgId), isNull(posts.deletedAt)))
        .get();
      if (!post) throw new AppError(404, 'NOT_FOUND', 'Item tidak ditemukan.');
      this.db
        .update(posts)
        .set({ campaignId })
        .where(and(eq(posts.id, input.entityId), eq(posts.organizationId, orgId)))
        .run();
    } else {
      this.db
        .insert(campaignItems)
        .values({
          id: randomToken(16),
          campaignId,
          organizationId: orgId,
          entityType,
          entityId: input.entityId,
          createdById: userId,
        })
        .onConflictDoNothing()
        .run();
    }
    return { success: true };
  }

  listItems(orgId: string, campaignId: string) {
    this.scopedCampaign(orgId, campaignId);
    const tagged = this.db
      .select()
      .from(campaignItems)
      .where(and(eq(campaignItems.campaignId, campaignId), eq(campaignItems.organizationId, orgId)))
      .all();
    const taggedPosts = this.db
      .select({ id: posts.id, createdAt: posts.createdAt })
      .from(posts)
      .where(
        and(
          eq(posts.campaignId, campaignId),
          eq(posts.organizationId, orgId),
          isNull(posts.deletedAt),
        ),
      )
      .all();

    const items = tagged.map((row) => ({
      entityType: ENTITY_ENUM_TO_SLUG[row.entityType],
      entityId: row.entityId,
      createdAt: row.createdAt,
    }));
    const seen = new Set(items.filter((i) => i.entityType === 'post').map((i) => i.entityId));
    for (const post of taggedPosts) {
      if (seen.has(post.id)) continue;
      items.push({ entityType: 'post', entityId: post.id, createdAt: post.createdAt });
    }
    return items;
  }

  removeItem(orgId: string, campaignId: string, entityTypeSlug: string, entityId: string) {
    this.scopedCampaign(orgId, campaignId);
    const entityType = slugToEntityType(entityTypeSlug);
    if (entityType === 'POST') {
      this.db
        .update(posts)
        .set({ campaignId: null })
        .where(
          and(
            eq(posts.id, entityId),
            eq(posts.campaignId, campaignId),
            eq(posts.organizationId, orgId),
          ),
        )
        .run();
    } else {
      this.db
        .delete(campaignItems)
        .where(
          and(
            eq(campaignItems.campaignId, campaignId),
            eq(campaignItems.organizationId, orgId),
            eq(campaignItems.entityType, entityType),
            eq(campaignItems.entityId, entityId),
          ),
        )
        .run();
    }
    return { success: true };
  }

  // ── Notes & reactions ────────────────────────────────────────

  private shapeNote(orgId: string, row: NoteRow, userId: string) {
    const reactions = this.db
      .select()
      .from(campaignNoteReactions)
      .where(eq(campaignNoteReactions.noteId, row.id))
      .all();
    const grouped = new Map<string, { emoji: string; count: number; reactedByMe: boolean }>();
    for (const r of reactions) {
      const entry = grouped.get(r.emoji) ?? { emoji: r.emoji, count: 0, reactedByMe: false };
      entry.count += 1;
      if (r.userId === userId) entry.reactedByMe = true;
      grouped.set(r.emoji, entry);
    }
    return {
      id: row.id,
      campaignId: row.campaignId,
      organizationId: orgId,
      createdById: row.createdById,
      parentId: row.parentId,
      content: row.content,
      mentions: row.mentions,
      pinned: row.pinned,
      resolvedAt: row.resolvedAt,
      resolvedById: row.resolvedById,
      editedAt: row.editedAt,
      createdAt: row.createdAt,
      reactions: Array.from(grouped.values()),
    };
  }

  listNotes(orgId: string, campaignId: string, userId: string) {
    this.scopedCampaign(orgId, campaignId);
    return this.db
      .select()
      .from(campaignNotes)
      .where(
        and(
          eq(campaignNotes.campaignId, campaignId),
          eq(campaignNotes.organizationId, orgId),
          isNull(campaignNotes.deletedAt),
        ),
      )
      .all()
      .map((row) => this.shapeNote(orgId, row, userId));
  }

  createNote(orgId: string, campaignId: string, userId: string, input: CreateNoteInput) {
    this.scopedCampaign(orgId, campaignId);
    const content = input.content.trim();
    if (!content) throw new AppError(400, 'VALIDATION_ERROR', 'Isi catatan tidak boleh kosong.');

    let parentAuthorId: string | null = null;
    if (input.parentId) {
      const parent = this.scopedNote(orgId, campaignId, input.parentId);
      if (parent.parentId) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Balasan hanya boleh satu tingkat.');
      }
      parentAuthorId = parent.createdById;
    }

    const memberIds = new Set(
      this.db
        .select({ userId: userOrganizations.userId })
        .from(userOrganizations)
        .where(and(eq(userOrganizations.organizationId, orgId), eq(userOrganizations.disabled, false)))
        .all()
        .map((r) => r.userId),
    );
    const mentions = Array.from(new Set(input.mentions ?? [])).filter((id) => memberIds.has(id));

    const noteId = randomToken(16);
    this.db
      .insert(campaignNotes)
      .values({
        id: noteId,
        campaignId,
        organizationId: orgId,
        createdById: userId,
        parentId: input.parentId ?? null,
        content,
        mentions,
      })
      .run();

    // Chokepoint notifikasi (campaign-note.service.ts:190-220): hanya anggota org.
    const recipients = new Set(mentions);
    if (parentAuthorId && memberIds.has(parentAuthorId)) recipients.add(parentAuthorId);
    recipients.delete(userId);
    if (recipients.size > 0) {
      this.notifyService.notify({
        orgId,
        category: 'comments',
        title: 'Catatan kampanye baru',
        message: 'Anda disebut atau disapa dalam diskusi kampanye.',
        link: `/campaigns/${campaignId}`,
        targetUserIds: Array.from(recipients),
      }).catch(() => undefined);
    }

    return this.shapeNote(orgId, this.scopedNote(orgId, campaignId, noteId), userId);
  }

  editNote(orgId: string, campaignId: string, noteId: string, userId: string, isSuperAdmin: boolean, content: string) {
    const note = this.scopedNote(orgId, campaignId, noteId);
    if (note.createdById !== userId && !isSuperAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'Anda hanya dapat mengubah catatan Anda sendiri.');
    }
    const clean = content.trim();
    if (!clean) throw new AppError(400, 'VALIDATION_ERROR', 'Isi catatan tidak boleh kosong.');
    this.db
      .update(campaignNotes)
      .set({ content: clean, editedAt: new Date() })
      .where(and(eq(campaignNotes.id, noteId), eq(campaignNotes.organizationId, orgId), isNull(campaignNotes.deletedAt)))
      .run();
    return this.shapeNote(orgId, this.scopedNote(orgId, campaignId, noteId), userId);
  }

  removeNote(orgId: string, campaignId: string, noteId: string, userId: string, isSuperAdmin: boolean) {
    const note = this.scopedNote(orgId, campaignId, noteId);
    if (note.createdById !== userId && !isSuperAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'Anda hanya dapat menghapus catatan Anda sendiri.');
    }
    this.db
      .update(campaignNotes)
      .set({ deletedAt: new Date() })
      .where(and(eq(campaignNotes.id, noteId), eq(campaignNotes.organizationId, orgId), isNull(campaignNotes.deletedAt)))
      .run();
    return { success: true };
  }

  setPinned(orgId: string, campaignId: string, noteId: string, pinned: boolean) {
    this.scopedNote(orgId, campaignId, noteId);
    this.db.update(campaignNotes).set({ pinned }).where(eq(campaignNotes.id, noteId)).run();
    return { success: true };
  }

  setResolved(orgId: string, campaignId: string, noteId: string, userId: string, resolved: boolean) {
    this.scopedNote(orgId, campaignId, noteId);
    this.db
      .update(campaignNotes)
      .set({ resolvedAt: resolved ? new Date() : null, resolvedById: resolved ? userId : null })
      .where(eq(campaignNotes.id, noteId))
      .run();
    return { success: true };
  }

  toggleReaction(orgId: string, campaignId: string, noteId: string, userId: string, emoji: string) {
    this.scopedNote(orgId, campaignId, noteId);
    const existing = this.db
      .select({ id: campaignNoteReactions.id })
      .from(campaignNoteReactions)
      .where(
        and(
          eq(campaignNoteReactions.noteId, noteId),
          eq(campaignNoteReactions.userId, userId),
          eq(campaignNoteReactions.emoji, emoji),
        ),
      )
      .get();
    if (existing) {
      this.db.delete(campaignNoteReactions).where(eq(campaignNoteReactions.id, existing.id)).run();
      return { reacted: false };
    }
    this.db
      .insert(campaignNoteReactions)
      .values({ id: randomToken(16), noteId, userId, emoji })
      .onConflictDoNothing()
      .run();
    return { reacted: true };
  }
}
