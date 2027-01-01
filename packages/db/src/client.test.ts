import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createLocalDb } from './client';
import { organizations, users } from './schema';

describe('createLocalDb', () => {
  test('membuat skema minimal dan menjalankan insert/select', () => {
    const { db, sqlite, close } = createLocalDb();
    try {
      sqlite.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          name TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE organizations (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);

      db.insert(users).values({ id: 'u1', email: 'u1@contoh.id', name: 'Pengguna' }).run();
      db.insert(organizations).values({ id: 'o1', name: 'Toko Contoh', slug: 'toko-contoh' }).run();

      expect(db.select().from(users).where(eq(users.id, 'u1')).get()?.email).toBe('u1@contoh.id');
      expect(db.select().from(organizations).where(eq(organizations.slug, 'toko-contoh')).get()?.name).toBe('Toko Contoh');
    } finally {
      close();
    }
  });
});
