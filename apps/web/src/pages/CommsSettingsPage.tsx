import { useState } from 'react';
import { Badge } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { lifecycleLabel } from '../api/storage-settings';
import { ConfigSettingsTabs } from '../components/settings-config/ConfigSettingsTabs';
import { CredentialRows } from '../components/settings-config/CredentialRows';
import { ExtraConfigJsonField } from '../components/settings-config/ExtraConfigJsonField';
import { ProviderCatalogSection } from '../components/settings-config/ProviderCatalogSection';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import {
  COMMS_CONNECT_NOT_AVAILABLE_COPY,
  EMPTY_COMMS_FORM,
  buildCommsUpsertBody,
  commsConfigApi,
  mapExtendedConfigError,
  validateCommsForm,
  type CommsCatalogItem,
  type CommsConfigItem,
  type CommsFormValues,
  type CommsUserLinkItem,
  type ExtendedFieldErrors,
} from '../api/extended-configs';
import {
  useCommsCatalogQuery,
  useCommsConfigQuery,
  useCommsLinksQuery,
} from '../hooks/use-extended-config-queries';
import type { QueryState } from '../hooks/use-post-query';

export interface CommsSettingsViewProps {
  catalogStatus: QueryState;
  catalogError: string | null;
  onCatalogRetry: () => void;
  catalog: readonly CommsCatalogItem[];
  configStatus: QueryState;
  configError: string | null;
  onConfigRetry: () => void;
  configs: readonly CommsConfigItem[];
  linksStatus: QueryState;
  linksError: string | null;
  onLinksRetry: () => void;
  links: readonly CommsUserLinkItem[];
  form: CommsFormValues;
  errors: ExtendedFieldErrors;
  busy: boolean;
  actionError: string | null;
  actionSuccess: string | null;
  onFormChange: (form: CommsFormValues) => void;
  onSave: () => void;
  confirmDeleteIdentifier: string | null;
  deleteBusy: boolean;
  onConfirmDeleteChange: (identifier: string | null) => void;
  onDelete: () => void;
}

/** Tampilan murni comms: katalog, config org & tautan pengguna read-only. */
export function CommsSettingsView({
  catalogStatus,
  catalogError,
  onCatalogRetry,
  catalog,
  configStatus,
  configError,
  onConfigRetry,
  configs,
  linksStatus,
  linksError,
  onLinksRetry,
  links,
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
}: CommsSettingsViewProps) {
  const confirmConfig = configs.find((c) => c.identifier === confirmDeleteIdentifier);

  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Pengaturan
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Penghubung pesan
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">
          {COMMS_CONNECT_NOT_AVAILABLE_COPY}
        </p>
        <ConfigSettingsTabs />
      </header>

      {actionSuccess && <p role="status" className="text-sm font-medium text-positive">{actionSuccess}</p>}
      {actionError && <SettingsErrorBox message={actionError} />}

      <ProviderCatalogSection
        title="Penyedia pesan yang tersedia"
        status={catalogStatus}
        errorMessage={catalogError || 'Daftar penyedia belum dapat dimuat.'}
        onRetry={onCatalogRetry}
        cards={catalog.map((entry) => ({
          label: entry.name,
          badge: entry.status !== 'active' ? lifecycleLabel(entry.status) : undefined,
          note: entry.platformConfigured
            ? 'Kredensial platform terdeteksi'
            : 'Kredensial platform belum terdeteksi',
        }))}
        emptyTitle="Daftar penyedia belum tersedia"
      />

      <section aria-labelledby="comms-configs" className="space-y-4">
        <h2 id="comms-configs" className="text-2xl font-bold tracking-tight text-ink">
          Konfigurasi organisasi
        </h2>
        {configStatus === 'loading' && <PageSkeleton />}
        {configStatus === 'error' && (
          <SettingsErrorBox message={configError || 'Daftar konfigurasi belum dapat dimuat.'} onRetry={onConfigRetry} />
        )}
        {configStatus === 'empty' && (
          <EmptyState
            title="Belum ada konfigurasi penghubung"
            description="Simpan konfigurasi penyedia di bawah untuk menyiapkan kredensial organisasi."
          />
        )}
        {configStatus === 'ready' && configs.length > 0 && (
          <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
            {configs.map((item) => (
              <li
                key={item.identifier}
                className="flex flex-wrap items-start justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-ink">{item.providerName}</h3>
                    <Badge tone={item.enabled ? 'positive' : 'brand'}>
                      {item.enabled ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-muted">
                    {item.hasCredentials ? 'Kredensial tersimpan' : 'Belum ada kredensial'}
                    {item.webhookRegistered ? ' · Webhook terdaftar' : ''}
                    {' · '}Diperbarui {item.updatedAtLabel}
                  </p>
                  {!item.platformApp && (
                    <p className="text-xs text-ink-muted">Penghubungan akun platform belum tersedia.</p>
                  )}
                </div>
                <Button secondary onClick={() => onConfirmDeleteChange(item.identifier)}>Hapus</Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="comms-form" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h2 id="comms-form" className="text-lg font-bold tracking-tight text-ink">
          Simpan konfigurasi penyedia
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
            <label htmlFor="comms-provider" className="text-sm font-semibold text-ink">
              Penyedia pesan
            </label>
            <select
              id="comms-provider"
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

          <label className="inline-flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => onFormChange({ ...form, enabled: e.target.checked })}
              className="h-4 w-4 accent-brand"
            />
            Aktifkan konfigurasi
          </label>

          <CredentialRows
            credentials={form.credentials}
            errors={errors.credentials}
            onChange={(credentials) => onFormChange({ ...form, credentials })}
            note="Kosongkan saat mengubah konfigurasi untuk mempertahankan kredensial yang tersimpan."
          />
          <ExtraConfigJsonField
            id="comms-extra-config"
            value={form.extraConfigJson}
            error={errors.extraConfigJson}
            onChange={(extraConfigJson) => onFormChange({ ...form, extraConfigJson })}
          />
          <Button type="submit" disabled={busy} loading={busy}>
            {busy ? 'Menyimpan…' : 'Simpan konfigurasi'}
          </Button>
        </form>
      </section>

      <section aria-labelledby="comms-links" className="space-y-4">
        <h2 id="comms-links" className="text-2xl font-bold tracking-tight text-ink">
          Tautan pengguna
        </h2>
        <p className="text-xs text-ink-muted">
          Daftar tautan hanya dapat dibaca. Pembuatan atau pembaruan tautan belum tersedia.
        </p>
        {linksStatus === 'loading' && <PageSkeleton />}
        {linksStatus === 'error' && (
          <SettingsErrorBox message={linksError || 'Daftar tautan belum dapat dimuat.'} onRetry={onLinksRetry} />
        )}
        {linksStatus === 'empty' && (
          <EmptyState
            title="Belum ada tautan pengguna"
            description="Tautan akan tampil setelah penghubungan akun tersedia."
          />
        )}
        {linksStatus === 'ready' && links.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-line-soft bg-panel shadow-panel">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-line-soft text-xs uppercase tracking-wide text-ink-muted">
                <tr>
                  <th className="px-5 py-3">Penyedia</th>
                  <th className="px-5 py-3">Pengguna</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Tanggal terhubung</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {links.map((link) => (
                  <tr key={link.id}>
                    <td className="px-5 py-3 font-semibold text-ink">{link.providerName}</td>
                    <td className="px-5 py-3 text-ink-muted">
                      {[link.userName, link.userEmail || link.externalDisplayName].filter(Boolean).join(' · ') || 'Pengguna'}
                    </td>
                    <td className="px-5 py-3 text-ink-muted">{link.statusLabel}</td>
                    <td className="px-5 py-3 text-ink-muted">{link.linkedAtLabel || 'Belum terhubung'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {confirmConfig && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-comms"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-comms" className="text-base font-bold text-ink">
            Hapus konfigurasi {confirmConfig.providerName}?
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

export function CommsSettingsPage() {
  const catalog = useCommsCatalogQuery();
  const configs = useCommsConfigQuery(catalog.items);
  const links = useCommsLinksQuery(catalog.items);

  const [form, setForm] = useState<CommsFormValues>(EMPTY_COMMS_FORM);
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
    const nextErrors = validateCommsForm(form, catalog.items.map((c) => c.identifier));
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy(true);
    try {
      await commsConfigApi.upsert(form.identifier, buildCommsUpsertBody(form));
      setForm(EMPTY_COMMS_FORM);
      setActionSuccess(`Konfigurasi ${labelOf(form.identifier)} berhasil disimpan.`);
      await configs.refetch();
    } catch (err) {
      setActionError(mapExtendedConfigError(err, 'Konfigurasi belum dapat disimpan. Coba lagi.', 'comms'));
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
      await commsConfigApi.remove(confirmDeleteIdentifier);
      setActionSuccess(`Konfigurasi ${labelOf(confirmDeleteIdentifier)} berhasil dihapus.`);
      setConfirmDeleteIdentifier(null);
      await configs.refetch();
    } catch (err) {
      setActionError(mapExtendedConfigError(err, 'Konfigurasi belum dapat dihapus. Coba lagi.', 'comms'));
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <CommsSettingsView
      catalogStatus={catalog.status}
      catalogError={catalog.error ? 'Daftar penyedia belum dapat dimuat.' : null}
      onCatalogRetry={catalog.retry}
      catalog={catalog.items}
      configStatus={configs.status}
      configError={configs.error ? mapExtendedConfigError(configs.error, 'Daftar konfigurasi belum dapat dimuat.', 'comms', 'read') : null}
      onConfigRetry={configs.retry}
      configs={configs.items}
      linksStatus={links.status}
      linksError={links.error ? 'Daftar tautan belum dapat dimuat.' : null}
      onLinksRetry={links.retry}
      links={links.items}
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
