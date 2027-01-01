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
  EMPTY_CONTENT_PACK_FORM,
  buildContentPackUpsertBody,
  contentPackConfigApi,
  mapExtendedConfigError,
  validateContentPackForm,
  type ContentPackCatalogItem,
  type ContentPackConfigItem,
  type ContentPackFormValues,
  type ExtendedFieldErrors,
} from '../api/extended-configs';
import {
  useContentPackCatalogQuery,
  useContentPackConfigQuery,
} from '../hooks/use-extended-config-queries';
import type { QueryState } from '../hooks/use-post-query';

/** Copy jujur: pengambilan aset belum berjalan. */
export const CONTENT_PACK_HONEST_COPY =
  'Paket konten menyediakan katalog aset untuk organisasi. Pengambilan aset belum berjalan; konfigurasi dan pilihan paket aktif tersimpan di sini.';

export interface ContentPackSettingsViewProps {
  catalogStatus: QueryState;
  catalogError: string | null;
  onCatalogRetry: () => void;
  catalog: readonly ContentPackCatalogItem[];
  configStatus: QueryState;
  configError: string | null;
  onConfigRetry: () => void;
  configs: readonly ContentPackConfigItem[];
  activeName: string | null;
  form: ContentPackFormValues;
  errors: ExtendedFieldErrors;
  busy: 'save' | 'activate' | 'deactivate' | 'delete' | null;
  actionError: string | null;
  actionSuccess: string | null;
  onFormChange: (form: ContentPackFormValues) => void;
  onSave: () => void;
  onSetActive: (item: ContentPackConfigItem) => void;
  onDeactivate: () => void;
  confirmDeleteIdentifier: string | null;
  onConfirmDeleteChange: (identifier: string | null) => void;
  onDelete: () => void;
}

/** Tampilan murni paket konten: katalog, config org, aktif/nonaktif. */
export function ContentPackSettingsView({
  catalogStatus,
  catalogError,
  onCatalogRetry,
  catalog,
  configStatus,
  configError,
  onConfigRetry,
  configs,
  activeName,
  form,
  errors,
  busy,
  actionError,
  actionSuccess,
  onFormChange,
  onSave,
  onSetActive,
  onDeactivate,
  confirmDeleteIdentifier,
  onConfirmDeleteChange,
  onDelete,
}: ContentPackSettingsViewProps) {
  const confirmConfig = configs.find((c) => c.identifier === confirmDeleteIdentifier);

  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Pengaturan
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Paket konten
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{CONTENT_PACK_HONEST_COPY}</p>
        <ConfigSettingsTabs />
      </header>

      {actionSuccess && <p role="status" className="text-sm font-medium text-positive">{actionSuccess}</p>}
      {actionError && <SettingsErrorBox message={actionError} />}

      <ProviderCatalogSection
        title="Penyedia paket konten yang tersedia"
        status={catalogStatus}
        errorMessage={catalogError || 'Daftar penyedia belum dapat dimuat.'}
        onRetry={onCatalogRetry}
        cards={catalog.map((entry) => ({
          label: entry.name,
          badge: entry.status !== 'active' ? lifecycleLabel(entry.status) : undefined,
        }))}
        emptyTitle="Daftar penyedia belum tersedia"
      />

      <section aria-labelledby="content-pack-configs" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="content-pack-configs" className="text-2xl font-bold tracking-tight text-ink">
            Konfigurasi organisasi
          </h2>
          {activeName && (
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="positive">Aktif: {activeName}</Badge>
              <Button
                secondary
                disabled={busy !== null}
                loading={busy === 'deactivate'}
                onClick={onDeactivate}
              >
                Nonaktifkan
              </Button>
            </div>
          )}
        </div>
        {configStatus === 'loading' && <PageSkeleton />}
        {configStatus === 'error' && (
          <SettingsErrorBox message={configError || 'Daftar konfigurasi belum dapat dimuat.'} onRetry={onConfigRetry} />
        )}
        {configStatus === 'empty' && (
          <EmptyState
            title="Belum ada konfigurasi paket konten"
            description="Simpan konfigurasi penyedia di bawah, lalu jadikan salah satu sebagai paket aktif."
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
                    {item.isActive && <Badge tone="positive">Aktif</Badge>}
                  </div>
                  <p className="text-xs text-ink-muted">
                    {item.hasCredentials ? 'Kredensial tersimpan' : 'Belum ada kredensial'}
                    {' · '}Diperbarui {item.updatedAtLabel}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!item.isActive && (
                    <Button
                      secondary
                      disabled={busy !== null}
                      loading={busy === 'activate'}
                      onClick={() => onSetActive(item)}
                    >
                      Jadikan aktif
                    </Button>
                  )}
                  <Button secondary disabled={busy !== null} onClick={() => onConfirmDeleteChange(item.identifier)}>
                    Hapus
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="content-pack-form" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h2 id="content-pack-form" className="text-lg font-bold tracking-tight text-ink">
          Simpan konfigurasi paket konten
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
            <label htmlFor="content-pack-provider" className="text-sm font-semibold text-ink">
              Penyedia paket konten
            </label>
            <select
              id="content-pack-provider"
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

          <CredentialRows
            credentials={form.credentials}
            errors={errors.credentials}
            onChange={(credentials) => onFormChange({ ...form, credentials })}
            note="Simpan kunci API sebelum menjadikan paket aktif. Kosongkan saat mengubah untuk mempertahankan kredensial yang tersimpan."
          />
          <ExtraConfigJsonField
            id="content-pack-extra-config"
            value={form.extraConfigJson}
            error={errors.extraConfigJson}
            onChange={(extraConfigJson) => onFormChange({ ...form, extraConfigJson })}
          />
          <Button type="submit" disabled={busy !== null} loading={busy === 'save'}>
            {busy === 'save' ? 'Menyimpan…' : 'Simpan konfigurasi'}
          </Button>
        </form>
      </section>

      {confirmConfig && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-content-pack"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-content-pack" className="text-base font-bold text-ink">
            Hapus konfigurasi {confirmConfig.providerName}?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Konfigurasi ini akan dihapus dari organisasi.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={busy !== null} loading={busy === 'delete'} onClick={onDelete}>
              Ya, hapus konfigurasi
            </Button>
            <Button secondary disabled={busy !== null} onClick={() => onConfirmDeleteChange(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

export function ContentPackSettingsPage() {
  const catalog = useContentPackCatalogQuery();
  const config = useContentPackConfigQuery(catalog.items);

  const [form, setForm] = useState<ContentPackFormValues>(EMPTY_CONTENT_PACK_FORM);
  const [errors, setErrors] = useState<ExtendedFieldErrors>({});
  const [busy, setBusy] = useState<'save' | 'activate' | 'deactivate' | 'delete' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [confirmDeleteIdentifier, setConfirmDeleteIdentifier] = useState<string | null>(null);

  const labelOf = (identifier: string) =>
    catalog.items.find((c) => c.identifier === identifier)?.name || identifier;

  const handleSave = async () => {
    setActionError(null);
    setActionSuccess(null);
    const nextErrors = validateContentPackForm(form, catalog.items.map((c) => c.identifier));
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setBusy('save');
    try {
      await contentPackConfigApi.upsert(form.identifier, buildContentPackUpsertBody(form));
      setForm(EMPTY_CONTENT_PACK_FORM);
      setActionSuccess(`Konfigurasi ${labelOf(form.identifier)} berhasil disimpan.`);
      await config.refetch();
    } catch (err) {
      setActionError(mapExtendedConfigError(err, 'Konfigurasi belum dapat disimpan. Coba lagi.', 'content-packs'));
    } finally {
      setBusy(null);
    }
  };

  const handleSetActive = async (identifier: string) => {
    setActionError(null);
    setActionSuccess(null);
    setBusy('activate');
    try {
      await contentPackConfigApi.setActive(identifier);
      setActionSuccess(`${labelOf(identifier)} sekarang menjadi paket aktif.`);
      await config.refetch();
    } catch (err) {
      setActionError(
        mapExtendedConfigError(err, 'Paket belum dapat dijadikan aktif. Coba lagi.', 'content-packs', 'activate'),
      );
    } finally {
      setBusy(null);
    }
  };

  const handleDeactivate = async () => {
    setActionError(null);
    setActionSuccess(null);
    setBusy('deactivate');
    try {
      await contentPackConfigApi.deactivate();
      setActionSuccess('Paket konten aktif dinonaktifkan.');
      await config.refetch();
    } catch (err) {
      setActionError(mapExtendedConfigError(err, 'Paket belum dapat dinonaktifkan. Coba lagi.', 'content-packs'));
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!confirmDeleteIdentifier) return;
    setActionError(null);
    setActionSuccess(null);
    setBusy('delete');
    try {
      await contentPackConfigApi.remove(confirmDeleteIdentifier);
      setActionSuccess(`Konfigurasi ${labelOf(confirmDeleteIdentifier)} berhasil dihapus.`);
      setConfirmDeleteIdentifier(null);
      await config.refetch();
    } catch (err) {
      setActionError(mapExtendedConfigError(err, 'Konfigurasi belum dapat dihapus. Coba lagi.', 'content-packs'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <ContentPackSettingsView
      catalogStatus={catalog.status}
      catalogError={catalog.error ? 'Daftar penyedia belum dapat dimuat.' : null}
      onCatalogRetry={catalog.retry}
      catalog={catalog.items}
      configStatus={config.status}
      configError={config.error ? mapExtendedConfigError(config.error, 'Daftar konfigurasi belum dapat dimuat.', 'content-packs', 'read') : null}
      onConfigRetry={config.retry}
      configs={config.state?.items ?? []}
      activeName={config.state?.activeName ?? null}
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
      onSetActive={(item) => void handleSetActive(item.identifier)}
      onDeactivate={() => void handleDeactivate()}
      confirmDeleteIdentifier={confirmDeleteIdentifier}
      onConfirmDeleteChange={setConfirmDeleteIdentifier}
      onDelete={() => void handleDelete()}
    />
  );
}
