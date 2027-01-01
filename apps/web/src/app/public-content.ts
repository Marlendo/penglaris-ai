/** Copy publik & metadata statis per halaman (tanpa data/endpoint internal). */
export interface PublicPageMeta {
  title: string;
  description: string;
}

export const PUBLIC_META: Record<string, PublicPageMeta> = {
  '/': {
    title: 'Penglaris AI — Penjadwalan Konten untuk Berbagai Channel',
    description:
      'Penglaris AI membantu tim menyusun kalender, mengatur jadwal, dan mempublikasikan konten ke berbagai channel dari satu ruang kerja.',
  },
  '/tentang': {
    title: 'Tentang Penglaris AI',
    description:
      'Kenali prinsip dan alur kerja Penglaris AI untuk menjaga konsistensi publikasi konten tim.',
  },
  '/share/analytics': {
    title: 'Laporan analitik bersama — Penglaris AI',
    description: 'Halaman laporan analitik yang dibagikan melalui tautan publik.',
  },
  '/share/campaign': {
    title: 'Laporan kampanye bersama — Penglaris AI',
    description: 'Halaman laporan kampanye yang dibagikan melalui tautan publik.',
  },
  '/share/design': {
    title: 'Pratinjau desain bersama — Penglaris AI',
    description: 'Halaman pratinjau desain yang dibagikan melalui tautan publik.',
  },
} as const;

export type ShareKind = 'analytics' | 'campaign' | 'design';

export interface ShareCopy {
  eyebrow: string;
  heading: string;
  description: string;
}

/** Copy jujur untuk halaman share sebelum endpoint publik tersedia di BE baru. */
export const SHARE_COPY: Record<ShareKind, ShareCopy> = {
  analytics: {
    eyebrow: 'Tautan bersama',
    heading: 'Laporan analitik bersama',
    description:
      'Konten tidak ditemukan atau tidak tersedia saat ini. Tautan mungkin telah kedaluwarsa atau layanan berbagi laporan belum tersedia.',
  },
  campaign: {
    eyebrow: 'Tautan bersama',
    heading: 'Laporan kampanye bersama',
    description:
      'Konten tidak ditemukan atau tidak tersedia saat ini. Tautan mungkin telah kedaluwarsa atau layanan berbagi laporan belum tersedia.',
  },
  design: {
    eyebrow: 'Tautan bersama',
    heading: 'Pratinjau desain bersama',
    description:
      'Konten tidak ditemukan atau tidak tersedia saat ini. Tautan mungkin telah kedaluwarsa atau layanan berbagi pratinjau belum tersedia.',
  },
} as const;
