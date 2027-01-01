import { useState } from 'react';
import { Badge } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { lifecycleLabel } from '../api/storage-settings';
import { ConfigSettingsTabs } from '../components/settings-config/ConfigSettingsTabs';
import { CredentialRows } from '../components/settings-config/CredentialRows';
import { ProviderCatalogSection } from '../components/settings-config/ProviderCatalogSection';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import {
  EMPTY_VPN_FORM,
  VPN_EGRESS_NOT_ACTIVE_COPY,
  buildVpnUpsertBody,
  mapExtendedConfigError,
  regionModelLabel,
  validateVpnForm,
  vpnConfigApi,
  type ExtendedFieldErrors,
  type VpnCatalogItem,
  type VpnConfigItem,
  type VpnFormValues,
} from '../api/extended-configs';
import { useVpnCatalogQuery, useVpnConfigQuery } from '../hooks/use-extended-config-queries';
import type { QueryState } from '../hooks/use-post-query';

export interface VpnSettingsViewProps {
  catalogStatus: QueryState;
  catalogError: string | null;
  onCatalogRetry: () => void;
  catalog: readonly VpnCatalogItem[];
  configStatus: QueryState;
  configError: string | null;
  onConfigRetry: () => void;
  configs: readonly VpnConfigItem[];
  form: VpnFormValues;
  errors: ExtendedFieldErrors;
  busy: boolean;
  actionError: string | null;
  actionSuccess: string | null;
  onFormChange: (form: VpnFormValues) => void;
  onSave: () => void;
  confirmDeleteIdentifier: string | null;
  deleteBusy: boolean;
  onConfirmDeleteChange: (identifier: string | null) => void;
  onDelete: () => void;
}

/** Tampilan murni VPN: katalog, config org & form upsert. */
export function VpnSettingsView({
  catalogStatus,
  catalogError,
  onCatalogRetry,
  catalog,
  configStatus,
  configError,
  onConfigRetry,
  configs,
  form,
  errors,
  busy,
  actionError,
  actionSuccess,
  onFormChange,
  onSave,
  confirmDeleteIdentifier,
  deleteBusy,
  onConfirmDeleteChange,
  onDelete,
}: VpnSettingsViewProps) {
  const confirmConfig = configs.find((c) => c.identifier === confirmDeleteIdentifier);

  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Pengaturan
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          VPN organisasi
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{VPN_EGRESS_NOT_ACTIVE_COPY}</p>
        <ConfigSettingsTabs />
      </header>

      {actionSuccess && <p role="status" className="text-sm font-medium text-positive">{actionSuccess}</p>}
      {actionError && <SettingsErrorBox message={actionError} />}

      <ProviderCatalogSection
        title="Penyedia VPN yang tersedia"
        status={catalogStatus}
        errorMessage={catalogError || 'Daftar penyedia belum dapat dimuat.'}
        onRetry={onCatalogRetry}
        cards={catalog.map((entry) => ({
          label: entry.name,
          badge: entry.status !== 'active' ? lifecycleLabel(entry.status) : undefined,
          note: regionModelLabel(entry.regionModel),
        }))}
        emptyTitle="Daftar penyedia belum tersedia"
      />

      <section aria-labelledby="vpn-configs" className="space-y-4">
        <h2 id="vpn-configs" className="text-2xl font-bold tracking-tight text-ink">
          Konfigurasi organisasi
        </h2>
        {configStatus === 'loading' && <PageSkeleton />}
        {configStatus === 'error' && (
          <SettingsErrorBox message={configError || 'Daftar konfigurasi belum dapat dimuat.'} onRetry={onConfigRetry} />
        )}
        {configStatus === 'empty' && (
          <EmptyState
            title="Belum ada konfigurasi VPN"
            description="Simpan konfigurasi VPN di bawah untuk menyimpan kredensial dan wilayah organisasi."
          />
        )}
        {configStatus === 'ready' && configs.length > 0 && (
          <ul className="space-y-4">
            {configs.map((item) => (
              <li
                key={item.identifier}
                className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-ink">
                      {item.name || item.providerName}
                    </h3>
                    <Badge tone={item.enabled ? 'positive' : 'brand'}>
                      {item.enabled ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </div>
                  <p className="text-sm text-ink-muted">{item.providerName}</p>
                  <p className="text-xs text-ink-muted">
                    {item.hasCredentials ? 'Kredensial tersimpan' : 'Belum ada kredensial'}
                    {' · '}Diperbarui {item.updatedAtLabel}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {item.regions.length
                      ? `Wilayah: ${item.regions.join(', ')}`
                      : 'Wilayah belum diatur'}
                  </p>
                  {item.enabled && (
                    <p className="text-xs text-ink-muted">
                      Meski ditandai aktif, lalu lintas channel belum memakai sambungan ini.
                    </p>
                  )}
                </div>
                <Button secondary onClick={() => onConfirmDeleteChange(item.identifier)}>Hapus</Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="vpn-form" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h2 id="vpn-form" className="text-lg font-bold tracking-tight text-ink">
          Simpan konfigurasi VPN
        </h2>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            onSave();
          }}
          className="mt-4 space-y-4"
        >
          <div className="max-w-md">
            <label htmlFor="vpn-provider" className="text-sm font-semibold text-ink">
              Penyedia VPN
            </label>
            <select
              id="vpn-provider"
              value={form.identifier}
              onChange={(e) => onFormChange({ ...form, identifier: e.target.value })}
              aria-invalid={errors.identifier ? true : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            >
              {catalog.map((entry) => (
                <option key={entry.identifier} value={entry.identifier}>
                  {entry.name}
                </option>
              ))}
            </select>
            {errors.identifier && <p className="mt-1 text-xs text-danger">{errors.identifier}</p>}
          </div>

          <div className="max-w-md">
            <label htmlFor="vpn-name" className="text-sm font-semibold text-ink">
              Nama konfigurasi (opsional)
            </label>
            <input
              id="vpn-name"
              value={form.name}
              onChange={(e) => onFormChange({ ...form, name: e.target.value })}
              aria-invalid={errors.name ? true : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {errors.name && <p className="mt-1 text-xs text-danger">{errors.name}</p>}
          </div>

          <div className="max-w-xl">
            <label htmlFor="vpn-regions" className="text-sm font-semibold text-ink">
              Wilayah (satu per baris, opsional)
            </label>
            <textarea
              id="vpn-regions"
              rows={3}
              value={form.regionsText}
              onChange={(e) => onFormChange({ ...form, regionsText: e.target.value })}
              aria-invalid={errors.regions ? true : undefined}
              className="mt-2 w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
            />
            {errors.regions && <p className="mt-1 text-xs text-danger">{errors.regions}</p>}
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => onFormChange({ ...form, enabled: e.target.checked })}
              className="h-4 w-4 accent-brand"
            />
            Tandai konfigurasi aktif
          </label>

          <CredentialRows
            credentials={form.credentials}
            errors={errors.credentials}
            onChange={(credentials) => onFormChange({ ...form, credentials })}
            note="Kosongkan saat mengubah konfigurasi untuk mempertahankan kredensial yang tersimpan."
          />
          <Button type="submit" disabled={busy} loading={busy}>
            {busy ? 'Menyimpan…' : 'Simpan konfigurasi'}
          </Button>
        </form>
      </section>

      {confirmConfig && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-vpn"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-vpn" className="text-base font-bold text-ink">
            Hapus konfigurasi {confirmConfig.name || confirmConfig.providerName}?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Konfigurasi ini akan dihapus dari organisasi.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={deleteBusy} loading={deleteBusy} onClick={onDelete}>
              Ya, hapus konfigurasi
            </Button>
            <Button secondary disabled={deleteBusy} onClick={() => onConfirmDeleteChange(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

export function VpnSettingsPage() {
  const catalog = useVpnCatalogQuery();
  const configs = useVpnConfigQuery(catalog.items);

  const [form, setForm] = useState<VpnFormValues>(EMPTY_VPN_FORM);
  const [errors, setErrors] = useState<ExtendedFieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [confirmDeleteIdentifier, setConfirmDeleteIdentifier] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const labelOf = (identifier: string) =>
    catalog.items.find((c) => c.identifier === identifier)?.name || identifier;

  const handleSave = async () => {
    setActionError(null);
    setActionSuccess(null);
    const nextErrors = validateVpnForm(form, catalog.items.map((c) => c.identifier));
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    try {
      await vpnConfigApi.upsert(form.identifier, buildVpnUpsertBody(form));
      setForm(EMPTY_VPN_FORM);
      setActionSuccess(`Konfigurasi ${labelOf(form.identifier)} berhasil disimpan.`);
      await configs.refetch();
    } catch (err) {
      setActionError(mapExtendedConfigError(err, 'Konfigurasi belum dapat disimpan. Coba lagi.', 'vpn'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDeleteIdentifier) return;
    setActionError(null);
    setActionSuccess(null);
    setDeleteBusy(true);
    try {
      await vpnConfigApi.remove(confirmDeleteIdentifier);
      setActionSuccess(`Konfigurasi ${labelOf(confirmDeleteIdentifier)} berhasil dihapus.`);
      setConfirmDeleteIdentifier(null);
      await configs.refetch();
    } catch (err) {
      setActionError(mapExtendedConfigError(err, 'Konfigurasi belum dapat dihapus. Coba lagi.', 'vpn'));
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <VpnSettingsView
      catalogStatus={catalog.status}
      catalogError={catalog.error ? 'Daftar penyedia belum dapat dimuat.' : null}
      onCatalogRetry={catalog.retry}
      catalog={catalog.items}
      configStatus={configs.status}
      configError={configs.error ? mapExtendedConfigError(configs.error, 'Daftar konfigurasi belum dapat dimuat.', 'vpn', 'read') : null}
      onConfigRetry={configs.retry}
      configs={configs.items}
      form={form}
      errors={errors}
      busy={busy}
      actionError={actionError}
      actionSuccess={actionSuccess}
      onFormChange={(next) => {
        setForm(next);
        setErrors({});
      }}
      onSave={() => void handleSave()}
      confirmDeleteIdentifier={confirmDeleteIdentifier}
      deleteBusy={deleteBusy}
      onConfirmDeleteChange={setConfirmDeleteIdentifier}
      onDelete={() => void handleDelete()}
    />
  );
}
