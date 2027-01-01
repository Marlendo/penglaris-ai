import { useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { NAV_ITEMS, PRODUCT_NAME } from '../app/navigation';
import { LinkButton } from './ui/button';
import { BrandMark, MoonIcon, SunIcon } from './ui/icons';

function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  );

  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.remove('light', 'dark');
    document.documentElement.classList.add(next);
    try {
      localStorage.setItem('penglaris-theme', next);
    } catch {
      // Penyimpanan lokal mungkin dinonaktifkan; tema tetap berlaku untuk sesi ini.
    }
    setTheme(next);
  };

  return { theme, toggle };
}

export function AppShell() {
  const { theme, toggle } = useTheme();
  const { pathname } = useLocation();

  const isRouteActive = (to: string) =>
    to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`);

  return (
    <div className="flex min-h-dvh min-w-0 flex-col bg-canvas text-ink">
      <header className="border-b border-line bg-nav">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2">
            <Link
              to="/"
              className="flex min-h-11 items-center gap-2.5 rounded-lg text-ink no-underline"
            >
              <BrandMark size={30} className="shrink-0 text-brand" />
              <span className="text-base font-bold tracking-tight">
                {PRODUCT_NAME}
              </span>
            </Link>

            <nav aria-label="Navigasi utama" className="flex flex-wrap items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const active = isRouteActive(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    className={[
                      'inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold transition-colors duration-150',
                      active
                        ? 'bg-brand-tint text-brand-ink'
                        : 'text-ink-muted hover:bg-hover hover:text-ink',
                    ].join(' ')}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <LinkButton to="/auth/login" variant="secondary" className="hidden sm:inline-flex">
              Masuk
            </LinkButton>
            <LinkButton to="/auth/register" className="hidden sm:inline-flex">
              Daftar
            </LinkButton>
            <button
              type="button"
              onClick={toggle}
              aria-label={
                theme === 'dark' ? 'Ganti ke tampilan terang' : 'Ganti ke tampilan gelap'
              }
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-line bg-panel px-3 text-sm font-medium text-ink-muted transition-colors duration-150 hover:bg-hover hover:text-ink"
            >
              {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
              <span className="hidden sm:inline">
                {theme === 'dark' ? 'Tampilan terang' : 'Tampilan gelap'}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <Outlet />
      </main>

      <footer className="border-t border-line-soft bg-nav/60">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-ink-muted sm:px-6 lg:px-8">
          <span className="font-semibold text-ink">{PRODUCT_NAME}</span>
          <span>Satu ruang kerja untuk kalender, jadwal, dan channel Anda.</span>
        </div>
      </footer>
    </div>
  );
}
