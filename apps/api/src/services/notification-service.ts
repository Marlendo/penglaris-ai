import { and, desc, eq, isNull } from 'drizzle-orm';
import { AppError } from '@penglaris/domain';
import type { LocalDbClient } from '@penglaris/db';
import {
  notificationPreferences,
  notificationReads,
  notifications,
  userOrganizations,
  users,
} from '@penglaris/db';
import {
  DEFAULT_CATEGORY_TOGGLES,
  DEFAULT_MASTERS,
  isChannelEnabled,
  NOTIFICATION_CATEGORIES,
  type ChannelToggles,
  type DigestFrequency,
  type NotificationCategory,
} from '../lib/notifications';
import { randomToken } from '../lib/crypto';

export interface NotifyOptions {
  orgId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  link?: string;
  metadata?: Record<string, unknown>;
  /** Batas kanal dari pemanggil; saat ini hanya `inApp` yang direalisasikan. */
  channels?: Partial<ChannelToggles>;
  override?: boolean;
  targetUserIds?: string[];
}

export interface PreferenceUpdate {
  masters?: Partial<ChannelToggles>;
  digestFrequency?: DigestFrequency;
  categories?: Partial<Record<NotificationCategory, Partial<ChannelToggles>>>;
}

type Preferences = {
  masters: ChannelToggles;
  categories: Record<NotificationCategory, ChannelToggles>;
  digestFrequency: DigestFrequency;
};

/**
 * SATU-SATUNYA CHOKEPOINT notifikasi user-facing di API baru ini.
 * Feature code DILARANG menulis `notifications`, `notification_reads`, atau
 * mengirim email/push langsung — selalu panggil `notify()` di bawah.
 *
 * Batas Phase 4e: `notify()` hanya mencatat record in-app. Email/push/comms
 * eksternal sengaja TIDAK dikirim (tidak ada pemanggilan EmailService atau
 * transport apa pun) agar tidak mengklaim pengiriman yang tidak terjadi.
 */
export class NotificationService {
  constructor(private readonly db: LocalDbClient) {}

  private ensurePreferences(userId: string): Preferences {
    let row = this.db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, userId))
      .get();
    if (!row) {
      this.db
        .insert(notificationPreferences)
        .values({ id: randomToken(16), userId })
        .onConflictDoNothing()
        .run();
      row = this.db
        .select()
        .from(notificationPreferences)
        .where(eq(notificationPreferences.userId, userId))
        .get();
    }
    return this.mergePreferences(row);
  }

  private mergePreferences(row?: typeof notificationPreferences.$inferSelect): Preferences {
    const categories = { ...DEFAULT_CATEGORY_TOGGLES };
    const storedCategories = (row?.categories ?? {}) as Record<string, Record<string, boolean>>;
    for (const category of NOTIFICATION_CATEGORIES) {
      categories[category] = {
        ...DEFAULT_CATEGORY_TOGGLES[category],
        ...(storedCategories[category] ?? {}),
      };
    }
    const frequency = row?.digestFrequency;
    return {
      masters: { ...DEFAULT_MASTERS, ...(row?.masters ?? {}) },
      categories,
      digestFrequency:
        frequency === 'instant' || frequency === 'daily' || frequency === 'weekly' || frequency === 'never'
          ? frequency
          : 'instant',
    };
  }

  async notify(options: NotifyOptions): Promise<{ notificationId: string; recipientCount: number } | null> {
    const members = this.db
      .select({ userId: users.id, activated: users.activated })
      .from(userOrganizations)
      .innerJoin(users, eq(users.id, userOrganizations.userId))
      .where(
        and(
          eq(userOrganizations.organizationId, options.orgId),
          eq(userOrganizations.disabled, false),
        ),
      )
      .all();

    const allowedTargets = options.targetUserIds ? new Set(options.targetUserIds) : null;
    const recipients: string[] = [];
    for (const member of members) {
      if (member.activated === false) continue;
      if (allowedTargets && !allowedTargets.has(member.userId)) continue;
      const prefs = this.ensurePreferences(member.userId);
      if (
        isChannelEnabled(
          'inApp',
          options.category,
          prefs.masters,
          prefs.categories,
          options.channels,
          options.override,
        )
      ) {
        recipients.push(member.userId);
      }
    }

    if (recipients.length === 0) return null;

    const id = randomToken(16);
    this.db
      .insert(notifications)
      .values({
        id,
        organizationId: options.orgId,
        type: options.category,
        title: options.title,
        content: options.message,
        link: options.link,
        metadata: {
          ...(options.metadata ?? {}),
          recipientIds: recipients,
        },
      })
      .run();

    return { notificationId: id, recipientCount: recipients.length };
  }

  private visibleRow(orgId: string, userId: string, id: string) {
    const row = this.db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.id, id),
          eq(notifications.organizationId, orgId),
          isNull(notifications.deletedAt),
        ),
      )
      .get();
    if (!row || !this.isRecipient(row, userId)) {
      throw new AppError(404, 'NOT_FOUND', 'Notifikasi tidak ditemukan.');
    }
    return row;
  }

  private isRecipient(row: typeof notifications.$inferSelect, userId: string): boolean {
    const recipientIds = (row.metadata as Record<string, unknown> | null)?.recipientIds;
    if (!Array.isArray(recipientIds)) return true;
    return recipientIds.includes(userId);
  }

  private toItem(row: typeof notifications.$inferSelect, read: boolean) {
    const { recipientIds: _hidden, ...metadata } = (row.metadata ?? {}) as Record<string, unknown>;
    return {
      id: row.id,
      type: row.type,
      title: row.title,
      content: row.content,
      link: row.link,
      metadata,
      read,
      createdAt: row.createdAt,
    };
  }

  list(orgId: string, userId: string, page = 0, limit = 20) {
    const pageSize = Math.min(Math.max(limit, 1), 100);
    const offset = Math.max(page, 0) * pageSize;
    const rows = this.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.organizationId, orgId), isNull(notifications.deletedAt)))
      .orderBy(desc(notifications.createdAt))
      .all()
      .filter((row) => this.isRecipient(row, userId));

    const reads = new Set(
      this.db
        .select({ notificationId: notificationReads.notificationId })
        .from(notificationReads)
        .where(eq(notificationReads.userId, userId))
        .all()
        .map((r) => r.notificationId),
    );

    return {
      notifications: rows.slice(offset, offset + pageSize).map((row) => this.toItem(row, reads.has(row.id))),
      total: rows.length,
    };
  }

  markRead(orgId: string, userId: string, id: string): { success: true } {
    this.visibleRow(orgId, userId, id);
    this.db
      .insert(notificationReads)
      .values({ id: randomToken(16), notificationId: id, userId })
      .onConflictDoNothing()
      .run();
    return { success: true };
  }

  markAllRead(orgId: string, userId: string): { success: true } {
    const rows = this.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.organizationId, orgId), isNull(notifications.deletedAt)))
      .all()
      .filter((row) => this.isRecipient(row, userId));
    for (const row of rows) {
      this.db
        .insert(notificationReads)
        .values({ id: randomToken(16), notificationId: row.id, userId })
        .onConflictDoNothing()
        .run();
    }
    return { success: true };
  }

  getPreferences(userId: string): Preferences {
    return this.ensurePreferences(userId);
  }

  updatePreferences(userId: string, input: PreferenceUpdate): Preferences {
    const current = this.ensurePreferences(userId);
    const masters = { ...current.masters, ...(input.masters ?? {}) };
    const categories = { ...current.categories };
    for (const category of NOTIFICATION_CATEGORIES) {
      categories[category] = {
        ...current.categories[category],
        ...(input.categories?.[category] ?? {}),
      };
    }
    const digestFrequency = input.digestFrequency ?? current.digestFrequency;
    this.db
      .update(notificationPreferences)
      .set({ masters, categories, digestFrequency })
      .where(eq(notificationPreferences.userId, userId))
      .run();
    return { masters, categories, digestFrequency };
  }
}
