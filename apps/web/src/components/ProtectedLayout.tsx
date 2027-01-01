import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import {
  APP_NAV_ITEMS,
  PRODUCT_NAME,
  UNAUTHENTICATED_REDIRECT,
} from '../app/navigation';
import { useMe } from '../auth/AuthProvider';
import { OrgProvider, useOrganizations } from '../auth/OrgProvider';
import { resolveGuardDecision } from '../auth/guard';
import { AnnouncementBanner } from './AnnouncementBanner';
import { AuthBootstrapState } from './AuthBootstrapState';
import { Button } from './ui/form/button';
import { BrandMark } from './ui/icons';

function OrgContextBar() {
  const { status, orgs, activeOrg, selectOrg } = useOrganizations();

  return (
    <div className="border-b border-line-soft bg-nav/60">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm sm:px-6 lg:px-8">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-ink-muted">Organisasi aktif:</span>
          {status === 'loading' ? (
            <span role="status" className="inline-block h-5 w-32 animate-pulse rounded bg-soft" />
          ) : activeOrg ? (
            orgs.length > 1 ? (
              <label className="flex items-center gap-2 font-semibold text-ink">
                <span className="sr-only">Pilih organisasi aktif</span>
                <select
                  value={activeOrg.name}
                  onChange={(e) => selectOrg(e.target.value)}
                  className="min-h-11 rounded-lg border border-line bg-panel px-3 text-sm font-semibold text-ink"
                >
                  {orgs.map((org) => (
                    <option key={org.name} value={org.name}>
                      {org.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="font-semibold text-ink">{activeOrg.name}</span>
            )
          ) : (
            <Link
              to="/organizations"
              className="font-semibold text-brand-ink underline"
            >
              Belum ada organisasi — buat sekarang
            </Link>
          )}
        </div>
        <Link
          to="/organizations"
          className="inline-flex min-h-11 items-center font-semibold text-brand-ink hover:underline"
        >
          Kelola organisasi
        </Link>
      </div>
    </div>
  );
}

function ProtectedContent() {
  const { user, signOut } = useMe();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const isRouteActive = (to: string) =>
    pathname === to || pathname.startsWith(`${to}/`);

  const handleSignOut = async () => {
    await signOut();
    navigate(UNAUTHENTICATED_REDIRECT, { replace: true });
  };

  return (
    <div className="flex min-h-dvh min-w-0 flex-col bg-canvas text-ink">
      <header className="border-b border-line bg-nav">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2">
            <Link
              to="/dashboard"
              className="flex min-h-11 items-center gap-2.5 rounded-lg text-ink no-underline"
            >
              <BrandMark size={30} className="shrink-0 text-brand" />
              <span className="text-base font-bold tracking-tight">
                {PRODUCT_NAME}
              </span>
            </Link>
            <nav aria-label="Navigasi ruang kerja" className="flex flex-wrap items-center gap-1">
              {APP_NAV_ITEMS.map((item) => {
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
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {user?.name && (
              <span className="max-w-[12rem] truncate text-sm font-medium text-ink-muted">
                {user.name}
              </span>
            )}
            <Button secondary onClick={handleSignOut}>
              Keluar
            </Button>
          </div>
        </div>
      </header>

      <OrgContextBar />

      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <AnnouncementBanner />
        <Outlet />
      </main>

      <footer className="border-t border-line-soft bg-nav/60">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-ink-muted sm:px-6 lg:px-8">
          <span className="font-semibold text-ink">{PRODUCT_NAME}</span>
          <span>Kalender, jadwal, dan channel dalam satu ruang kerja.</span>
        </div>
      </footer>
    </div>
  );
}

/** Layout terproteksi: tanpa flash konten saat belum masuk atau saat bootstrap. */
export function ProtectedLayout() {
  const { status } = useMe();
  const decision = resolveGuardDecision(status);

  if (decision === 'bootstrap') {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        <AuthBootstrapState>{null}</AuthBootstrapState>
      </div>
    );
  }
  if (decision === 'redirect') {
    return <Navigate to={UNAUTHENTICATED_REDIRECT} replace />;
  }

  return (
    <OrgProvider>
      <ProtectedContent />
    </OrgProvider>
  );
}
