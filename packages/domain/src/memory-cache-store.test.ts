import { describe, expect, test } from 'bun:test';
import { InMemoryCacheStore } from './memory-cache-store';

describe('InMemoryCacheStore', () => {
  test('menyimpan, membaca, dan menghapus nilai', async () => {
    const store = new InMemoryCacheStore();
    expect(await store.get('kunci')).toBeNull();

    await store.set('kunci', { nilai: 42 });
    expect(await store.get<{ nilai: number }>('kunci')).toEqual({ nilai: 42 });

    expect(await store.delete('kunci')).toBe(true);
    expect(await store.get('kunci')).toBeNull();
    expect(await store.delete('kunci')).toBe(false);
  });

  test('menghormati masa kedaluwarsa', async () => {
    const store = new InMemoryCacheStore();
    await store.set('sementara', 'aktif', 0.01);
    expect(await store.get('sementara')).toBe('aktif');
    await Bun.sleep(30);
    expect(await store.get('sementara')).toBeNull();
  });
});
