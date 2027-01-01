import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { readdirSync, readFileSync } from 'node:fs';
import { createLocalDb } from './client';
import {
  analyticsSnapshots,
  announcements,
  comments,
  integrations,
  notifications,
  organizations,
  posts,
  subscriptions,
  users,
  webhooks,
  files,
  orgProviderConfigurations,
  notificationPreferences,
} from './schema';

function applyFirstMigration(sqlite: ReturnType<typeof createLocalDb>['sqlite']) {
  const dir = new URL('../drizzle/', import.meta.url);
  const file = readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()[0];
  if (!file) throw new Error('Migrasi Drizzle pertama tidak ditemukan');

  const statements = readFileSync(new URL(file, dir), 'utf8').split('--> statement-breakpoint');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  for (const statement of statements) {
    const trimmed = statement.trim();
    if (trimmed) sqlite.exec(trimmed);
  }
}

describe('migrasi Drizzle SQLite pertama', () => {
  test('apply bersih + smoke insert/select per klaster domain', () => {
    const { db, sqlite, close } = createLocalDb();
    try {
      applyFirstMigration(sqlite);

      // identity + billing
      db.insert(organizations)
        .values({ id: 'org-1', name: 'Toko Contoh', shortlink: 'YES' })
        .run();
      db.insert(users)
        .values({ id: 'user-1', email: 'owner@contoh.id', providerName: 'LOCAL' })
        .run();
      db.insert(subscriptions)
        .values({ id: 'sub-1', organizationId: 'org-1', subscriptionTier: 'PRO', totalChannels: 5 })
        .run();

      // channels
      db.insert(orgProviderConfigurations)
        .values({ id: 'opc-1', organizationId: 'org-1', identifier: 'x', name: 'X' })
        .run();
      db.insert(integrations)
        .values({
          id: 'int-1',
          internalId: 'ext-1',
          organizationId: 'org-1',
          name: 'Kanal X',
          providerIdentifier: 'x',
          type: 'social',
          token: 'encrypted-token',
          providerConfigId: 'opc-1',
        })
        .run();

      // scheduling
      db.insert(posts)
        .values({
          id: 'post-1',
          publishDate: new Date('2027-01-02T10:00:00.000Z'),
          organizationId: 'org-1',
          integrationId: 'int-1',
          content: 'Konten jadwal',
          group: 'grp-1',
          state: 'QUEUE',
        })
        .run();

      // media + engagement + notifications
      db.insert(files)
        .values({ id: 'file-1', name: 'gambar.png', path: '/gambar.png', organizationId: 'org-1' })
        .run();
      db.insert(comments)
        .values({
          id: 'cmt-1',
          content: 'Catatan tim',
          organizationId: 'org-1',
          postId: 'post-1',
          userId: 'user-1',
        })
        .run();
      db.insert(notifications)
        .values({ id: 'notif-1', organizationId: 'org-1', content: 'Postingan difinalisasi' })
        .run();
      db.insert(notificationPreferences)
        .values({ id: 'np-1', userId: 'user-1', digestFrequency: 'instant' })
        .run();

      // analytics + misc
      db.insert(analyticsSnapshots)
        .values({
          id: 'as-1',
          organizationId: 'org-1',
          integrationId: 'int-1',
          metric: 'impressions',
          value: 120,
          date: new Date('2027-01-01T00:00:00.000Z'),
        })
        .run();
      db.insert(announcements)
        .values({ id: 'ann-1', title: 'Pembaruan', description: 'Fitur baru', color: 'INFO' })
        .run();
      db.insert(webhooks)
        .values({ id: 'wh-1', name: 'Webhook Utama', organizationId: 'org-1', url: 'https://contoh.id/hook' })
        .run();

      expect(db.select().from(organizations).where(eq(organizations.id, 'org-1')).get()?.shortlink).toBe('YES');
      expect(db.select().from(subscriptions).where(eq(subscriptions.id, 'sub-1')).get()?.subscriptionTier).toBe('PRO');
      expect(db.select().from(integrations).where(eq(integrations.id, 'int-1')).get()?.providerVersion).toBe('v1');
      expect(db.select().from(posts).where(eq(posts.id, 'post-1')).get()?.state).toBe('QUEUE');
      expect(db.select().from(files).where(eq(files.id, 'file-1')).get()?.fileSize).toBe(0);
      expect(db.select().from(comments).where(eq(comments.id, 'cmt-1')).get()?.content).toBe('Catatan tim');
      expect(db.select().from(notifications).where(eq(notifications.id, 'notif-1')).get()?.type).toBe('general');
      expect(db.select().from(analyticsSnapshots).where(eq(analyticsSnapshots.id, 'as-1')).get()?.value).toBe(120);
      expect(db.select().from(announcements).where(eq(announcements.id, 'ann-1')).get()?.color).toBe('INFO');
      expect(db.select().from(webhooks).where(eq(webhooks.id, 'wh-1')).get()?.events).toEqual([]);

      const pref = db.select().from(notificationPreferences).where(eq(notificationPreferences.id, 'np-1')).get();
      expect(pref?.masters).toEqual({ email: true, push: true, inApp: true });
      expect(pref?.categories.post_published).toEqual({ email: true, push: false, inApp: true });
    } finally {
      close();
    }
  });

  test('CHECK enum menolak nilai di luar union', () => {
    const { db, sqlite, close } = createLocalDb();
    try {
      applyFirstMigration(sqlite);
      expect(() =>
        db
          .insert(organizations)
          .values({ id: 'org-bad', name: 'Invalid', shortlink: 'MAYBE' as 'YES' })
          .run(),
      ).toThrow();
    } finally {
      close();
    }
  });

  test('ON DELETE cascade menghapus children organisasi', () => {
    const { db, sqlite, close } = createLocalDb();
    try {
      applyFirstMigration(sqlite);
      db.insert(organizations).values({ id: 'org-2', name: 'Toko Dua' }).run();
      db.insert(integrations)
        .values({
          id: 'int-2',
          internalId: 'ext-2',
          organizationId: 'org-2',
          name: 'Kanal',
          providerIdentifier: 'x',
          type: 'social',
          token: 'encrypted',
        })
        .run();
      db.insert(posts)
        .values({
          id: 'post-2',
          publishDate: new Date('2027-01-02T10:00:00.000Z'),
          organizationId: 'org-2',
          integrationId: 'int-2',
          content: 'Isi',
          group: 'grp-2',
        })
        .run();

      db.delete(organizations).where(eq(organizations.id, 'org-2')).run();
      expect(db.select().from(posts).where(eq(posts.id, 'post-2')).all()).toHaveLength(0);
      expect(db.select().from(integrations).where(eq(integrations.id, 'int-2')).all()).toHaveLength(0);
    } finally {
      close();
    }
  });
});
