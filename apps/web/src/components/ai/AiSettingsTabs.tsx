import { Link, useLocation } from 'react-router';

const TABS = [
  { to: '/settings/ai', label: 'Penyedia AI' },
  { to: '/settings/ai/model-defaults', label: 'Default model' },
  { to: '/settings/ai/prompt-templates', label: 'Template prompt' },
  { to: '/settings/ai/prompt-library', label: 'Pustaka prompt' },
  { to: '/brands', label: 'Kit merek' },
] as const;

/** Navigasi bagian pengaturan AI, dipakai bersama oleh halaman AI terkait. */
export function AiSettingsTabs() {
  const location = useLocation();
  return (
    <nav aria-label="Bagian pengaturan AI" className="flex flex-wrap gap-2">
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
