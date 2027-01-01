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

/** Tujuan redirect bila AuthProvider menyatakan belum masuk. */
export const UNAUTHENTICATED_REDIRECT = '/auth/login';

/**
 * Satu konfigurasi menu shell terproteksi, mengikuti pola `top.menu.tsx` lama
 * (dashboard di urutan pertama). Item lain menyusul saat area fitur diport;
 * menu tidak menampilkan tautan ke halaman yang belum tersedia.
 */
export const APP_NAV_ITEMS: readonly NavItem[] = [
  { to: '/dashboard', label: 'Dasbor' },
  { to: '/analytics', label: 'Analitik' },
  { to: '/posts', label: 'Postingan' },
  { to: '/campaigns', label: 'Kampanye' },
  { to: '/media', label: 'Media' },
  { to: '/media/designer', label: 'Desainer' },
  { to: '/brands', label: 'Merek' },
  { to: '/comments', label: 'Komentar' },
  { to: '/replies', label: 'Komentar channel' },
  { to: '/notifications', label: 'Notifikasi' },
  { to: '/notifications/preferences', label: 'Preferensi notifikasi' },
  { to: '/settings/channels', label: 'Channel' },
  { to: '/billing', label: 'Langganan' },
  { to: '/settings', label: 'Pengaturan' },
  { to: '/organizations', label: 'Organisasi' },
] as const;
