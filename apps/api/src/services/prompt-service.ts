import { and, asc, desc, eq } from 'drizzle-orm';
import { aiPromptLibraryItems, aiPromptTemplates, type LocalDbClient } from '@penglaris/db';

type TemplateRow = typeof aiPromptTemplates.$inferSelect;
type LibraryRow = typeof aiPromptLibraryItems.$inferSelect;

const shapeTemplate = (row: TemplateRow) => ({
  id: row.id,
  key: row.key,
  content: row.content,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const shapeLibraryItem = (row: LibraryRow) => ({
  id: row.id,
  title: row.title,
  content: row.content,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/**
 * Prompt templates & prompt library scoped org (phase 4s).
 * Port `AiSettingsRepository` :146-210, :448-467 dan controller
 * `ai-user.controller.ts:299-358`. Template sistem (`organizationId: null`,
 * `globalKey` terisi) tidak dikembalikan GET org maupun tersentuh PUT/DELETE
 * org — org hanya membaca/menulis baris miliknya sendiri (read-only untuk sistem).
 */
export class PromptService {
  constructor(private readonly db: LocalDbClient) {}

  listTemplates(orgId: string) {
    return this.db
      .select()
      .from(aiPromptTemplates)
      .where(eq(aiPromptTemplates.organizationId, orgId))
      .orderBy(asc(aiPromptTemplates.key))
      .all()
      .map(shapeTemplate);
  }

  upsertTemplate(orgId: string, key: string, content: string) {
    const existing = this.db
      .select()
      .from(aiPromptTemplates)
      .where(and(eq(aiPromptTemplates.organizationId, orgId), eq(aiPromptTemplates.key, key)))
      .get();
    const row = existing
      ? this.db
          .update(aiPromptTemplates)
          .set({ content, updatedAt: new Date() })
          .where(eq(aiPromptTemplates.id, existing.id))
          .returning()
          .get()
      : this.db
          .insert(aiPromptTemplates)
          .values({ organizationId: orgId, globalKey: null, key, content })
          .returning()
          .get();
    return shapeTemplate(row);
  }

  deleteTemplate(orgId: string, key: string): boolean {
    const result = this.db
      .delete(aiPromptTemplates)
      .where(and(eq(aiPromptTemplates.organizationId, orgId), eq(aiPromptTemplates.key, key)))
      .returning({ id: aiPromptTemplates.id })
      .all();
    return result.length > 0;
  }

  listLibrary(orgId: string) {
    return this.db
      .select()
      .from(aiPromptLibraryItems)
      .where(eq(aiPromptLibraryItems.organizationId, orgId))
      .orderBy(desc(aiPromptLibraryItems.createdAt))
      .all()
      .map(shapeLibraryItem);
  }

  createLibraryItem(orgId: string, data: { title: string; content: string }) {
    const row = this.db
      .insert(aiPromptLibraryItems)
      .values({ organizationId: orgId, title: data.title, content: data.content })
      .returning()
      .get();
    return shapeLibraryItem(row);
  }

  deleteLibraryItem(orgId: string, id: string): boolean {
    const result = this.db
      .delete(aiPromptLibraryItems)
      .where(and(eq(aiPromptLibraryItems.id, id), eq(aiPromptLibraryItems.organizationId, orgId)))
      .returning({ id: aiPromptLibraryItems.id })
      .all();
    return result.length > 0;
  }
}
