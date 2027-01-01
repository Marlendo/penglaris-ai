import { describe, expect, test } from 'bun:test';
import { NAV_ITEMS, PRODUCT_NAME } from './navigation';

describe('konfigurasi navigasi', () => {
  test('memuat beranda dan halaman tentang tanpa path internal', () => {
    expect(NAV_ITEMS.map((item) => item.to)).toEqual(['/', '/tentang']);
    expect(NAV_ITEMS.map((item) => item.label)).toEqual(['Beranda', 'Tentang']);
    expect(PRODUCT_NAME).toBe('Penglaris AI');
  });

  test('label beranda dan tentang unik serta dalam bahasa pengguna', () => {
    const labels = NAV_ITEMS.map((item) => item.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const label of labels) {
      expect(label).not.toMatch(/\b[A-Z]{2,}\b/);
      expect(label).not.toMatch(/token|secret|\/api\b|\/v\d/i);
    }
  });
});
