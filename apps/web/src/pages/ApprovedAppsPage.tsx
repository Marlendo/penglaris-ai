import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/ui/form/button';
import { EmptyState } from '../components/ui/empty-state';
import { PageSkeleton } from '../components/States';
import { TemplateThumbnail } from '../components/design-templates/TemplateThumbnail';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import {
  approvedAppsApi,
  mapApprovedAppsError,
  type ApprovedAppItem,
  type FederationGrantItem,
} from '../api/approved-apps';
import {
  useApprovedAppsQuery,
  useFederationGrantsQuery,
} from '../hooks/use-approved-apps-queries';
import type { QueryState } from '../hooks/use-post-query';

export interface ApprovedAppsViewProps {
  appsStatus: QueryState;
  appsError: string | null;
  onAppsRetry: () => void;
  apps: readonly ApprovedAppItem[];
  federationStatus: QueryState;
  federationError: string | null;
  onFederationRetry: () => void;
  grants: readonly FederationGrantItem[];
  confirmRevokeAppId: string | null;
  confirmRevokeFederationId: string | null;
  busy: boolean;
  actionError: string | null;
  actionSuccess: string | null;
  onConfirmRevokeAppChange: (id: string | null) => void;
  onConfirmRevokeFederationChange: (id: string | null) => void;
  onRevokeApp: () => void;
  onRevokeFederation: () => void;
}

/** Tampilan murni milik USER lintas org: OAuth approvals & federation grants. */
export function ApprovedAppsView({
  appsStatus, appsError, onAppsRetry, apps,
  federationStatus, federationError, onFederationRetry, grants,
  confirmRevokeAppId, confirmRevokeFederationId, busy, actionError, actionSuccess,
  onConfirmRevokeAppChange, onConfirmRevokeFederationChange,
  onRevokeApp, onRevokeFederation,
}: ApprovedAppsViewProps) {
  const confirmApp = apps.find((a) => a.id === confirmRevokeAppId);
  const confirmGrant = grants.find((g) => g.id === confirmRevokeFederationId);

  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">Akun</p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Aplikasi yang disetujui
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">
          Daftar izin aplikasi dan federasi untuk akun Anda, berlaku lintas organisasi. Pencabutan hanya mencabut akses aplikasi, tidak menghapus akun Anda.
        </p>
        <Link to="/settings" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline">
          ← Pengaturan akun & organisasi
        </Link>
      </header>

      {actionSuccess && <p role="status" className="text-sm font-medium text-positive">{actionSuccess}</p>}
      {actionError && <SettingsErrorBox message={actionError} />}

      <section aria-labelledby="aplikasi-terhubung" className="space-y-4">
        <h2 id="aplikasi-terhubung" className="text-2xl font-bold tracking-tight text-ink">
          Aplikasi terhubung
        </h2>
        {appsStatus === 'loading' && <PageSkeleton />}
        {appsStatus === 'error' && <SettingsErrorBox message={appsError} onRetry={onAppsRetry} />}
        {appsStatus === 'empty' && (
          <EmptyState title="Belum ada aplikasi terhubung." description="Aplikasi akan tampil setelah Anda menyetujui aksesnya." />
        )}
        {appsStatus === 'ready' && apps.length > 0 && (
          <ul className="space-y-4">
            {apps.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-start gap-4">
                  <div className="w-24 shrink-0">
                    <TemplateThumbnail
                      src={item.pictureSrc}
                      name={item.appName}
                      placeholder="Tidak ada gambar aplikasi"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3 className="text-base font-bold text-ink">{item.appName}</h3>
                    {item.description && (
                      <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink-muted">
                        {item.description}
                      </p>
                    )}
                    {item.scope && <p className="text-xs text-ink-muted">Akses: {item.scope}</p>}
                    <p className="text-xs text-ink-muted">Disetujui {item.createdAtLabel}</p>
                  </div>
                </div>
                <Button secondary disabled={busy} onClick={() => onConfirmRevokeAppChange(item.id)}>
                  Cabut akses
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="federasi-akun" className="space-y-4">
        <h2 id="federasi-akun" className="text-2xl font-bold tracking-tight text-ink">
          Federasi akun
        </h2>
        {federationStatus === 'loading' && <PageSkeleton />}
        {federationStatus === 'error' && <SettingsErrorBox message={federationError} onRetry={onFederationRetry} />}
        {federationStatus === 'empty' && (
          <EmptyState title="Belum ada federasi akun." description="Izin federasi akan tampil bila akun Anda terhubung ke organisasi lain." />
        )}
        {federationStatus === 'ready' && grants.length > 0 && (
          <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
            {grants.map((grant) => (
              <li
                key={grant.id}
                className="flex flex-wrap items-start justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="text-sm font-bold text-ink">{grant.clientName}</h3>
                  {grant.organizationName && (
                    <p className="text-xs text-ink-muted">Organisasi: {grant.organizationName}</p>
                  )}
                  {grant.scope && <p className="text-xs text-ink-muted">Akses: {grant.scope}</p>}
                  <p className="text-xs text-ink-muted">Disetujui {grant.createdAtLabel}</p>
                </div>
                <Button secondary disabled={busy} onClick={() => onConfirmRevokeFederationChange(grant.id)}>
                  Cabut akses
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {confirmApp && (
        <section role="dialog" aria-labelledby="konfirmasi-cabut-aplikasi" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h3 id="konfirmasi-cabut-aplikasi" className="text-base font-bold text-ink">
            Cabut akses {confirmApp.appName}?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Aplikasi ini tidak lagi dapat mengakses akun Anda. Akun Anda sendiri tetap ada dan tidak dihapus.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={busy} loading={busy} onClick={onRevokeApp}>
              Ya, cabut akses
            </Button>
            <Button secondary disabled={busy} onClick={() => onConfirmRevokeAppChange(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}

      {confirmGrant && (
        <section role="dialog" aria-labelledby="konfirmasi-cabut-federasi" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h3 id="konfirmasi-cabut-federasi" className="text-base font-bold text-ink">
            Cabut akses federasi {confirmGrant.clientName}?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Izin federasi akun untuk organisasi ini akan dicabut. Akun Anda sendiri tetap ada dan tidak dihapus.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={busy} loading={busy} onClick={onRevokeFederation}>
              Ya, cabut akses
            </Button>
            <Button secondary disabled={busy} onClick={() => onConfirmRevokeFederationChange(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

export function ApprovedAppsPage() {
  const apps = useApprovedAppsQuery();
  const federation = useFederationGrantsQuery();
  const [confirmRevokeAppId, setConfirmRevokeAppId] = useState<string | null>(null);
  const [confirmRevokeFederationId, setConfirmRevokeFederationId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const revoke = async (
    kind: 'app' | 'federation',
    id: string,
    successMessage: string,
    failMessage: string,
  ) => {
    setActionError(null);
    setActionSuccess(null);
    setBusy(true);
    try {
      if (kind === 'app') {
        await approvedAppsApi.revokeApp(id);
        setConfirmRevokeAppId(null);
      } else {
        await approvedAppsApi.revokeFederation(id);
        setConfirmRevokeFederationId(null);
      }
      setActionSuccess(successMessage);
      if (kind === 'app') await apps.refetch();
      else await federation.refetch();
    } catch (err) {
      setActionError(mapApprovedAppsError(err, failMessage));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ApprovedAppsView
      appsStatus={apps.status}
      appsError={apps.error ? mapApprovedAppsError(apps.error, 'Daftar aplikasi belum dapat dimuat.') : null}
      onAppsRetry={apps.retry}
      apps={apps.data}
      federationStatus={federation.status}
      federationError={federation.error ? mapApprovedAppsError(federation.error, 'Daftar federasi belum dapat dimuat.') : null}
      onFederationRetry={federation.retry}
      grants={federation.data}
      confirmRevokeAppId={confirmRevokeAppId}
      confirmRevokeFederationId={confirmRevokeFederationId}
      busy={busy}
      actionError={actionError}
      actionSuccess={actionSuccess}
      onConfirmRevokeAppChange={setConfirmRevokeAppId}
      onConfirmRevokeFederationChange={setConfirmRevokeFederationId}
      onRevokeApp={() => {
        if (confirmRevokeAppId) {
          void revoke('app', confirmRevokeAppId, 'Akses aplikasi berhasil dicabut.', 'Akses belum dapat dicabut. Coba lagi.');
        }
      }}
      onRevokeFederation={() => {
        if (confirmRevokeFederationId) {
          void revoke('federation', confirmRevokeFederationId, 'Akses federasi berhasil dicabut.', 'Akses belum dapat dicabut. Coba lagi.');
        }
      }}
    />
  );
}
