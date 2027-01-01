import { Link, useLocation } from 'react-router';

const TABS = [
  { to: '/settings/comms', label: 'Pesan' },
  { to: '/settings/vpn', label: 'VPN' },
  { to: '/settings/content/content-packs', label: 'Paket konten' },
] as const;

/** Navigasi bagian konfigurasi lanjutan, mengikuti pola tab pengaturan existing. */
export function ConfigSettingsTabs() {
  const location = useLocation();
  return (
    <nav aria-label="Bagian konfigurasi lanjutan" className="flex flex-wrap gap-2">
      {TABS.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          aria-current={location.pathname === tab.to ? 'page' : undefined}
          className={[
            'inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold transition-colors',
            location.pathname === tab.to
              ? 'bg-brand-tint text-brand-ink'
              : 'border border-line bg-panel text-ink-muted hover:bg-hover hover:text-ink',
          ].join(' ')}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
