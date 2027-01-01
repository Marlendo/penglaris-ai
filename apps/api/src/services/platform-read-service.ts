import { desc, eq } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import { ANNOUNCEMENT_COLORS, announcements, auditLogs, type AnnouncementColor } from '@penglaris/db';

type AnnouncementRow = typeof announcements.$inferSelect;
type AuditRow = typeof auditLogs.$inferSelect;

/** Whitelist manusiawi; announcements tidak punya kolom audience/org/aktif/periode/read. */
function toAnnouncement(row: AnnouncementRow) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    color: row.color,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Whitelist mengikuti storage.controller.ts:259-268 (tanpa `details`). */
function toAudit(row: AuditRow) {
  return {
    id: row.id,
    action: row.action,
    entity: row.entity,
    entityId: row.entityId,
    entityName: row.entityName,
    userId: row.userId,
    createdAt: row.createdAt.toISOString(),
  };
}

export class PlatformReadService {
  constructor(private readonly db: LocalDbClient) {}

  listAnnouncements() {
    return this.db
      .select()
      .from(announcements)
      .orderBy(desc(announcements.createdAt))
      .all()
      .map(toAnnouncement);
  }

  createAnnouncement(input: { title: string; description: string; color?: AnnouncementColor }) {
    const created = this.db
      .insert(announcements)
      .values({
        id: crypto.randomUUID(),
        title: input.title,
        description: input.description,
        color: input.color ?? 'INFO',
      })
      .returning()
      .get();
    return toAnnouncement(created);
  }

  deleteAnnouncement(id: string): { success: true } {
    const existing = this.db
      .select({ id: announcements.id })
      .from(announcements)
      .where(eq(announcements.id, id))
      .get();
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Pengumuman tidak ditemukan.');
    }
    this.db.delete(announcements).where(eq(announcements.id, id)).run();
    return { success: true };
  }

  listAuditLogs(orgId: string, limit = 50, offset = 0) {
    const rows = this.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.organizationId, orgId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(Math.min(Math.max(limit, 1), 100))
      .offset(Math.max(offset, 0))
      .all();
    const total = this.db
      .select({ id: auditLogs.id })
      .from(auditLogs)
      .where(eq(auditLogs.organizationId, orgId))
      .all().length;
    return { logs: rows.map(toAudit), total };
  }
}

export { ANNOUNCEMENT_COLORS };
