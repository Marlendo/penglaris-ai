import { and, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { sets } from '@penglaris/db';
import { randomToken } from '../lib/crypto';

/** Set = template postingan tersimpan milik org (sets.controller.ts / SetsDto). */
export class SetService {
  constructor(private readonly db: LocalDbClient) {}

  list(orgId: string) {
    return this.db
      .select({ id: sets.id, name: sets.name, content: sets.content, createdAt: sets.createdAt })
      .from(sets)
      .where(eq(sets.organizationId, orgId))
      .all();
  }

  create(orgId: string, input: { name: string; content: string }) {
    const id = randomToken(16);
    this.db.insert(sets).values({ id, organizationId: orgId, name: input.name, content: input.content }).run();
    return { id, name: input.name, content: input.content };
  }

  update(orgId: string, input: { id: string; name: string; content: string }) {
    const updated = this.db
      .update(sets)
      .set({ name: input.name, content: input.content })
      .where(and(eq(sets.id, input.id), eq(sets.organizationId, orgId)))
      .returning({ id: sets.id })
      .all();
    if (updated.length === 0) throw new AppError(404, 'NOT_FOUND', 'Template tidak ditemukan.');
    return { id: input.id, name: input.name, content: input.content };
  }

  remove(orgId: string, id: string): { deleted: boolean } {
    const deleted = this.db
      .delete(sets)
      .where(and(eq(sets.id, id), eq(sets.organizationId, orgId)))
      .returning({ id: sets.id })
      .all();
    if (deleted.length === 0) throw new AppError(404, 'NOT_FOUND', 'Template tidak ditemukan.');
    return { deleted: true };
  }
}
