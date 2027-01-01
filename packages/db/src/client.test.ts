import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalDb } from './client';

describe('createLocalDb', () => {
  test('in-memory berfungsi dan dapat ditutup', () => {
    const { sqlite, close } = createLocalDb();
    try {
      expect(sqlite.query('select 1 as ok').get()).toEqual({ ok: 1 });
    } finally {
      close();
    }
    expect(() => sqlite.query('select 1').get()).toThrow();
  });

  test('mendukung path file lokal melalui opsi path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'penglaris-db-'));
    const path = join(dir, 'dev.db');
    try {
      const first = createLocalDb({ path });
      first.sqlite.exec('CREATE TABLE probe (id TEXT PRIMARY KEY);');
      first.sqlite.query('INSERT INTO probe (id) VALUES (?)').run('satu');
      first.close();

      const second = createLocalDb({ path });
      expect(second.sqlite.query('SELECT id FROM probe').get()).toEqual({ id: 'satu' });
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
