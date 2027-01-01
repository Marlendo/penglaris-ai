import { and, desc, eq, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { autoPosts, integrations } from '@penglaris/db';
import { assertSafePublicHttpsUrl } from '../lib/webhook-url';

type AutoPostRow = typeof autoPosts.$inferSelect;

export interface IntegrationRef {
  id: string;
}

export interface AutoPostInput {
  title: string;
  content?: string;
  lastUrl?: string;
  onSlot: boolean;
  syncLast: boolean;
  url: string;
  active: boolean;
  addPicture: boolean;
  generateContent: boolean;
  integrations: IntegrationRef[];
}

export interface AutoPostPatch {
  title?: string;
  content?: string;
  lastUrl?: string;
  onSlot?: boolean;
  syncLast?: boolean;
  url?: string;
  active?: boolean;
  addPicture?: boolean;
  generateContent?: boolean;
  integrations?: IntegrationRef[];
}

function assertSafeRssUrl(raw: string): void {
  assertSafePublicHttpsUrl(raw, 'URL RSS');
}

/** Whitelist manusiawi: tanpa organizationId; tanggal timestamp_ms → ISO. */
function toAutoPost(row: AutoPostRow) {
  let parsedIntegrations: IntegrationRef[] = [];
  try {
    const value = JSON.parse(row.integrations || '[]');
    if (Array.isArray(value)) parsedIntegrations = value;
  } catch {
    parsedIntegrations = [];
  }
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    lastUrl: row.lastUrl,
    onSlot: row.onSlot ?? false,
    syncLast: row.syncLast ?? false,
    url: row.url,
    active: row.active ?? false,
    addPicture: row.addPicture ?? false,
    generateContent: row.generateContent ?? false,
    integrations: parsedIntegrations,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class AutopostService {
  constructor(private readonly db: LocalDbClient) {}

  private scoped(orgId: string, id: string): AutoPostRow {
    const row = this.db
      .select()
      .from(autoPosts)
      .where(
        and(eq(autoPosts.id, id), eq(autoPosts.organizationId, orgId), isNull(autoPosts.deletedAt)),
      )
      .get();
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Autopost tidak ditemukan.');
    return row;
  }

  private assertIntegrations(orgId: string, refs: IntegrationRef[]): string {
    for (const ref of refs) {
      const row = this.db
        .select({ id: integrations.id })
        .from(integrations)
        .where(
          and(
            eq(integrations.id, ref.id),
            eq(integrations.organizationId, orgId),
            isNull(integrations.deletedAt),
          ),
        )
        .get();
      if (!row) {
        throw new AppError(404, 'NOT_FOUND', 'Integrasi tidak ditemukan.');
      }
    }
    return JSON.stringify(refs);
  }

  list(orgId: string) {
    return this.db
      .select()
      .from(autoPosts)
      .where(and(eq(autoPosts.organizationId, orgId), isNull(autoPosts.deletedAt)))
      .orderBy(desc(autoPosts.createdAt))
      .all()
      .map(toAutoPost);
  }

  get(orgId: string, id: string) {
    return toAutoPost(this.scoped(orgId, id));
  }

  create(orgId: string, input: AutoPostInput) {
    assertSafeRssUrl(input.url);
    const serialized = this.assertIntegrations(orgId, input.integrations);
    const created = this.db
      .insert(autoPosts)
      .values({
        id: crypto.randomUUID(),
        organizationId: orgId,
        title: input.title,
        content: input.content ?? null,
        lastUrl: input.lastUrl ?? '',
        onSlot: input.onSlot,
        syncLast: input.syncLast,
        url: input.url,
        active: input.active,
        addPicture: input.addPicture,
        generateContent: input.generateContent,
        integrations: serialized,
      })
      .returning()
      .get();
    return toAutoPost(created);
  }

  patch(orgId: string, id: string, input: AutoPostPatch) {
    const existing = this.scoped(orgId, id);
    if (input.url !== undefined) assertSafeRssUrl(input.url);
    const update: Partial<typeof autoPosts.$inferInsert> = { updatedAt: new Date() };
    if (input.title !== undefined) update.title = input.title;
    if (input.content !== undefined) update.content = input.content;
    if (input.lastUrl !== undefined) update.lastUrl = input.lastUrl;
    if (input.onSlot !== undefined) update.onSlot = input.onSlot;
    if (input.syncLast !== undefined) update.syncLast = input.syncLast;
    if (input.url !== undefined) update.url = input.url;
    if (input.active !== undefined) update.active = input.active;
    if (input.addPicture !== undefined) update.addPicture = input.addPicture;
    if (input.generateContent !== undefined) update.generateContent = input.generateContent;
    if (input.integrations !== undefined) update.integrations = this.assertIntegrations(orgId, input.integrations);
    if (Object.keys(update).length === 1) return toAutoPost(existing);
    this.db.update(autoPosts).set(update).where(eq(autoPosts.id, existing.id)).run();
    return toAutoPost(this.scoped(orgId, id));
  }

  setActive(orgId: string, id: string, active: boolean) {
    const existing = this.scoped(orgId, id);
    this.db
      .update(autoPosts)
      .set({ active, updatedAt: new Date() })
      .where(eq(autoPosts.id, existing.id))
      .run();
    return toAutoPost(this.scoped(orgId, id));
  }

  softDelete(orgId: string, id: string): { success: true } {
    const existing = this.scoped(orgId, id);
    this.db
      .update(autoPosts)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(autoPosts.id, existing.id))
      .run();
    return { success: true };
  }
}
