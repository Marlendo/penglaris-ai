import { and, asc, eq, gte, isNull, lte } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient, PostState } from '@penglaris/db';
import { files, integrations, posts, tags, tagsPosts } from '@penglaris/db';
import { randomToken } from '../lib/crypto';
import { parseTumblrMediaField } from '../lib/tumblr-media';
import { assertSchedulableDate, assertTransition } from '../lib/post-state';

export const MAX_WINDOW_DAYS = 92;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface CreatePostInput {
  content: string;
  publishDate: string;
  integrationId: string;
  type?: 'draft' | 'schedule' | 'now';
  title?: string;
  description?: string;
  delay?: number;
  intervalInDays?: number;
  group?: string;
  tagIds?: string[];
  /** Format kanonik M1: JSON array ≤1 entri `["<fileId>"]` atau `[{id, alt?}]`. */
  image?: string;
}

export interface UpdatePostInput {
  content?: string;
  title?: string;
  description?: string;
  publishDate?: string;
  state?: PostState;
  action?: 'schedule' | 'update';
  delay?: number;
  intervalInDays?: number;
  tagIds?: string[];
  image?: string;
}

export interface ListPostsQuery {
  state?: 'all' | 'scheduled' | 'draft' | 'published';
  startDate?: string;
  endDate?: string;
  limit?: number;
  page?: number;
}

const STATE_FILTER: Record<NonNullable<ListPostsQuery['state']>, PostState | null> = {
  all: null,
  scheduled: 'QUEUE',
  draft: 'DRAFT',
  published: 'PUBLISHED',
};

const POST_NOT_FOUND = 'Postingan tidak ditemukan.';

export class PostService {
  constructor(private readonly db: LocalDbClient) {}

  private assertWindow(startMs: number, endMs: number): void {
    if (endMs - startMs > MAX_WINDOW_DAYS * MS_PER_DAY) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Rentang tanggal terlalu luas. Maksimal 92 hari.');
    }
    if (endMs < startMs) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Tanggal akhir tidak boleh sebelum tanggal mulai.');
    }
  }

  private assertIntegration(orgId: string, integrationId: string): void {
    const channel = this.db
      .select({ id: integrations.id })
      .from(integrations)
      .where(
        and(
          eq(integrations.id, integrationId),
          eq(integrations.organizationId, orgId),
          isNull(integrations.deletedAt),
        ),
      )
      .get();
    if (!channel) {
      throw new AppError(404, 'NOT_FOUND', 'Channel tidak ditemukan.');
    }
  }

  /** M1: validasi kanonik + keanggotaan file scoped org saat attach (bukan pengganti validasi publish). */
  private assertMediaAttachment(orgId: string, raw: string): void {
    let parsed;
    try {
      parsed = parseTumblrMediaField(raw);
    } catch {
      throw new AppError(400, 'VALIDATION_ERROR', 'Format lampiran media tidak valid.');
    }
    if (!parsed) return;
    const row = this.db
      .select({ id: files.id })
      .from(files)
      .where(and(eq(files.id, parsed.fileId), eq(files.organizationId, orgId), isNull(files.deletedAt)))
      .get();
    if (!row) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Berkas media tidak ditemukan di organisasi ini.');
    }
  }

  private assertTags(orgId: string, tagIds: string[]): void {
    if (tagIds.length === 0) return;
    const found = this.db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.orgId, orgId), isNull(tags.deletedAt)))
      .all()
      .map((t) => t.id);
    const allowed = new Set(found);
    if (tagIds.some((id) => !allowed.has(id))) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Label tidak ditemukan di organisasi ini.');
    }
  }

  private replaceTags(postId: string, tagIds: string[]): void {
    this.db.delete(tagsPosts).where(eq(tagsPosts.postId, postId)).run();
    for (const tagId of tagIds) {
      this.db.insert(tagsPosts).values({ postId, tagId }).onConflictDoNothing().run();
    }
  }

  private format(post: typeof posts.$inferSelect) {
    const attached = this.db
      .select({ tagId: tagsPosts.tagId })
      .from(tagsPosts)
      .where(eq(tagsPosts.postId, post.id))
      .all()
      .map((row) => row.tagId);
    return {
      id: post.id,
      organizationId: post.organizationId,
      integrationId: post.integrationId,
      channelId: post.integrationId,
      content: post.content,
      title: post.title,
      description: post.description,
      state: post.state,
      publishDate: post.publishDate,
      delay: post.delay,
      group: post.group,
      intervalInDays: post.intervalInDays,
      createdById: post.createdById,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
      tagIds: attached,
    };
  }

  private scopedPost(orgId: string, id: string): typeof posts.$inferSelect {
    const row = this.db
      .select()
      .from(posts)
      .where(and(eq(posts.id, id), eq(posts.organizationId, orgId), isNull(posts.deletedAt)))
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', POST_NOT_FOUND);
    return row;
  }

  create(orgId: string, userId: string, input: CreatePostInput) {
    this.assertIntegration(orgId, input.integrationId);
    if (input.tagIds) this.assertTags(orgId, input.tagIds);
    if (input.image !== undefined) this.assertMediaAttachment(orgId, input.image);

    const state = input.type === 'draft' ? 'DRAFT' : 'QUEUE';
    const publishDate =
      input.type === 'now' ? new Date() : new Date(input.publishDate);
    assertSchedulableDate(publishDate, state);

    const id = randomToken(16);
    this.db
      .insert(posts)
      .values({
        id,
        organizationId: orgId,
        integrationId: input.integrationId,
        content: input.content,
        publishDate,
        state,
        title: input.title,
        description: input.description,
        delay: input.delay ?? 0,
        group: input.group ?? randomToken(8),
        intervalInDays: input.intervalInDays,
        image: input.image,
        createdById: userId,
        creationMethod: 'WEB',
      })
      .run();

    if (input.tagIds?.length) this.replaceTags(id, input.tagIds);
    return this.format(this.scopedPost(orgId, id));
  }

  list(orgId: string, query: ListPostsQuery) {
    if (query.startDate && query.endDate) {
      this.assertWindow(Date.parse(query.startDate), Date.parse(query.endDate));
    }
    const conditions = [
      eq(posts.organizationId, orgId),
      isNull(posts.deletedAt),
      isNull(posts.parentPostId),
    ];
    const wanted = query.state ? STATE_FILTER[query.state] : null;
    if (wanted) conditions.push(eq(posts.state, wanted));
    if (query.startDate) conditions.push(gte(posts.publishDate, new Date(query.startDate)));
    if (query.endDate) conditions.push(lte(posts.publishDate, new Date(query.endDate)));

    const limit = query.limit ?? 20;
    const page = query.page ?? 0;
    const rows = this.db
      .select()
      .from(posts)
      .where(and(...conditions))
      .orderBy(asc(posts.publishDate))
      .limit(limit)
      .offset(page * limit)
      .all();
    return rows.map((row) => this.format(row));
  }

  get(orgId: string, id: string) {
    return this.format(this.scopedPost(orgId, id));
  }

  /** Read-model kalender: hanya field yang benar-benar ada di schema existing. */
  calendar(orgId: string, from: string, to: string) {
    const startMs = Date.parse(from);
    const endMs = Date.parse(to);
    this.assertWindow(startMs, endMs);

    const rows = this.db
      .select()
      .from(posts)
      .where(
        and(
          eq(posts.organizationId, orgId),
          isNull(posts.deletedAt),
          isNull(posts.parentPostId),
          gte(posts.publishDate, new Date(startMs)),
          lte(posts.publishDate, new Date(endMs)),
        ),
      )
      .orderBy(asc(posts.publishDate))
      .all();

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      content: row.content.slice(0, 240),
      state: row.state,
      publishDate: row.publishDate,
      channelId: row.integrationId,
    }));
  }

  patch(orgId: string, id: string, input: UpdatePostInput) {
    const existing = this.scopedPost(orgId, id);
    if (input.tagIds) this.assertTags(orgId, input.tagIds);
    if (input.image !== undefined) this.assertMediaAttachment(orgId, input.image);

    let targetState: PostState = existing.state;
    if (input.state) {
      assertTransition(existing.state, input.state);
      targetState = input.state;
    } else if (
      input.publishDate &&
      input.action !== 'update' &&
      existing.state !== 'PUBLISHED' &&
      existing.state !== 'PUBLISHING'
    ) {
      // changeDate(action='schedule') mengubah state ke QUEUE (posts.service.ts:1621-1633).
      assertTransition(existing.state, 'QUEUE');
      targetState = 'QUEUE';
    }

    const publishDate = input.publishDate ? new Date(input.publishDate) : existing.publishDate;
    // Retry ERROR→QUEUE mengikuti posts.service.ts:2146-2155: post yang sudah
    // jatuh tempo boleh kembali antre tanpa penolakan "masa lalu" saat create.
    const isRetry =
      existing.state === 'ERROR' && input.state === 'QUEUE' && !input.publishDate;
    if (!isRetry) assertSchedulableDate(publishDate, targetState);

    this.db
      .update(posts)
      .set({
        content: input.content,
        title: input.title,
        description: input.description,
        publishDate,
        state: targetState,
        delay: input.delay,
        intervalInDays: input.intervalInDays,
        image: input.image,
      })
      .where(and(eq(posts.id, id), eq(posts.organizationId, orgId), isNull(posts.deletedAt)))
      .run();

    if (input.tagIds) this.replaceTags(id, input.tagIds);
    return this.format(this.scopedPost(orgId, id));
  }

  /** Soft-delete per group (posts.repository.ts:479-505), discoped ke org. */
  remove(orgId: string, id: string): { deleted: boolean } {
    const existing = this.scopedPost(orgId, id);
    this.db
      .update(posts)
      .set({ deletedAt: new Date() })
      .where(and(eq(posts.group, existing.group), eq(posts.organizationId, orgId), isNull(posts.deletedAt)))
      .run();
    return { deleted: true };
  }

  listTags(orgId: string) {
    return this.db
      .select({ id: tags.id, name: tags.name, color: tags.color })
      .from(tags)
      .where(and(eq(tags.orgId, orgId), isNull(tags.deletedAt)))
      .all();
  }

  createTag(orgId: string, input: { name: string; color: string }) {
    const id = randomToken(16);
    this.db.insert(tags).values({ id, orgId, name: input.name, color: input.color }).run();
    return { id, name: input.name, color: input.color };
  }

  deleteTag(orgId: string, id: string): { deleted: boolean } {
    const updated = this.db
      .update(tags)
      .set({ deletedAt: new Date() })
      .where(and(eq(tags.id, id), eq(tags.orgId, orgId), isNull(tags.deletedAt)))
      .returning({ id: tags.id })
      .all();
    if (updated.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Label tidak ditemukan.');
    }
    return { deleted: true };
  }
}
