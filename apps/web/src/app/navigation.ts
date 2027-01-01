export interface NavItem {
  to: string;
  label: string;
}

/** Satu sumber konfigurasi navigasi untuk shell dan pengujian. */
export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'Beranda' },
  { to: '/tentang', label: 'Tentang' },
] as const;

export const PRODUCT_NAME = 'Penglaris AI';
