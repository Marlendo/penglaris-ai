import { useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '../components/ui/button';
import { Button } from '../components/ui/form/button';
import { EmptyState } from '../components/ui/empty-state';
import { PageSkeleton } from '../components/States';
import { SettingsErrorBox } from '../components/settings-config/SettingsErrorBox';
import { CredentialRows } from '../components/settings-config/CredentialRows';
import type { StorageConfigItem } from '../api/storage-settings';
import type { FolderDisplay } from '../api/folders';
import {
  EMPTY_MEDIA_PROVIDER_FORM,
  INHERITED_CREDENTIAL_COPY,
  MEDIA_PROVIDER_HONEST_COPY,
  buildMediaStorageBody,
  buildMediaUpsertBody,
  buildSetActiveBody,
  mapMediaConfigError,
  mediaProviderConfigsApi,
  validateMediaProviderForm,
  type MediaCatalogItem,
  type MediaConfigItem,
  type MediaProviderFieldErrors,
  type MediaProviderFormValues,
} from '../api/media-provider-configs';
import {
  useMediaConfigsQuery,
  useMediaFoldersQuery,
  useMediaProvidersQuery,
} from '../hooks/use-media-provider-queries';
import { useStorageConfigsQuery } from '../hooks/use-storage-queries';
import type { QueryState } from '../hooks/use-post-query';

type BusyAction = 'upsert' | 'activate' | 'storage' | 'delete' | null;

export interface AiMediaSettingsViewProps {
  providersStatus: QueryState;
  providersError: string | null;
  onProvidersRetry: () => void;
  providers: readonly MediaCatalogItem[];
  configStatus: QueryState;
  configError: string | null;
  onConfigRetry: () => void;
  configs: readonly MediaConfigItem[];
  storageStatus: QueryState;
  storageError: string | null;
  onStorageRetry: () => void;
  storageConfigs: readonly StorageConfigItem[];
  foldersStatus: QueryState;
  foldersError: string | null;
  onFoldersRetry: () => void;
  folders: readonly FolderDisplay[];
  form: MediaProviderFormValues;
  errors: MediaProviderFieldErrors;
  busy: BusyAction;
  actionError: string | null;
  actionSuccess: string | null;
  onFormChange: (form: MediaProviderFormValues) => void;
  onSave: () => void;
  onSetActive: (item: MediaConfigItem) => void;
  storageTargetIdentifier: string | null;
  storageProviderId: string;
  storageFolderId: string;
  onStartStorage: (item: MediaConfigItem) => void;
  onStorageProviderChange: (value: string) => void;
  onStorageFolderChange: (value: string) => void;
  onCancelStorage: () => void;
  onSaveStorage: () => void;
  confirmDeleteIdentifier: string | null;
  onConfirmDeleteChange: (identifier: string | null) => void;
  onDelete: (item: MediaConfigItem) => void;
}

/** Tampilan murni konfigurasi provider media; hash fingerprint tidak dirender. */
export function AiMediaSettingsView({
  providersStatus, providersError, onProvidersRetry, providers,
  configStatus, configError, onConfigRetry, configs,
  storageStatus, storageError, onStorageRetry, storageConfigs,
  foldersStatus, foldersError, onFoldersRetry, folders,
  form, errors, busy, actionError, actionSuccess,
  onFormChange, onSave, onSetActive,
  storageTargetIdentifier, storageProviderId, storageFolderId,
  onStartStorage, onStorageProviderChange, onStorageFolderChange, onCancelStorage, onSaveStorage,
  confirmDeleteIdentifier, onConfirmDeleteChange, onDelete,
}: AiMediaSettingsViewProps) {
  const confirmItem = configs.find((c) => c.identifier === confirmDeleteIdentifier);
  const storageTarget = configs.find((c) => c.identifier === storageTargetIdentifier);
  const storageName = (id: string | null) =>
    id ? storageConfigs.find((s) => s.id === id)?.name || 'Penyimpanan' : 'Belum ditetapkan';
  const folderName = (id: string | null) =>
    id ? folders.find((f) => f.id === id)?.name || 'Folder' : 'Akar';

  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">Pengaturan</p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Penyedia media AI
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{MEDIA_PROVIDER_HONEST_COPY}</p>
        <nav aria-label="Tautan pengaturan terkait" className="flex flex-wrap gap-3">
          <Link to="/settings" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline">
            ← Pengaturan akun & organisasi
          </Link>
          <Link to="/settings/ai/model-defaults" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline">
            Default media AI
          </Link>
        </nav>
      </header>

      {actionSuccess && <p role="status" className="text-sm font-medium text-positive">{actionSuccess}</p>}
      {actionError && <SettingsErrorBox message={actionError} />}

      <section aria-labelledby="media-provider-list" className="space-y-4">
        <h2 id="media-provider-list" className="text-2xl font-bold tracking-tight text-ink">
          Konfigurasi organisasi
        </h2>
        {configStatus === 'loading' && <PageSkeleton />}
        {configStatus === 'error' && <SettingsErrorBox message={configError} onRetry={onConfigRetry} />}
        {configStatus === 'empty' && (
          <EmptyState
            title="Belum ada konfigurasi provider media"
            description="Simpan kredensial atau tetapkan penyimpanan untuk provider melalui formulir di bawah."
          />
        )}
        {configStatus === 'ready' && configs.length > 0 && (
          <ul className="space-y-4">
            {configs.map((item) => (
              <li
                key={`${item.identifier}@${item.version}`}
                className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-ink">{item.identifier}</h3>
                    {item.isActive && <Badge tone="positive">Aktif</Badge>}
                    {item.inheritedCredentials && <Badge>{INHERITED_CREDENTIAL_COPY}</Badge>}
                  </div>
                  <p className="text-xs text-ink-muted">
                    {item.isConfigured ? 'Siap digunakan' : 'Belum ada kredensial'}
                    {item.hasCredentials ? ' · Kredensial tersimpan' : ''}
                    {item.hasAccountFingerprint ? ' · Sidik akun tersedia' : ''}
                    {item.hasExtraConfig ? ' · Pengaturan tambahan tersimpan' : ''}
                    {' · '}Versi {item.version}
                    {item.updatedAtLabel ? ` · Diperbarui ${item.updatedAtLabel}` : ''}
                  </p>
                  <p className="text-xs text-ink-muted">
                    Penyimpanan: {storageName(item.storageProviderId)} · Folder: {folderName(item.storageRootFolderId)}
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
                  <Button secondary disabled={busy !== null} onClick={() => onStartStorage(item)}>
                    Tetapkan storage
                  </Button>
                  {item.hasExplicitRow && (
                    <Button
                      secondary
                      disabled={busy !== null}
                      onClick={() => onConfirmDeleteChange(item.identifier)}
                    >
                      Hapus
                    </Button>
                  )}
                </div>

                {storageTargetIdentifier === item.identifier && (
                  <div className="w-full space-y-3 rounded-lg border border-line-soft bg-soft p-4">
                    <h4 className="text-sm font-bold text-ink">
                      Tetapkan storage untuk {storageTarget?.identifier || item.identifier}
                    </h4>
                    {storageStatus === 'error' && (
                      <SettingsErrorBox message={storageError} onRetry={onStorageRetry} />
                    )}
                    {storageStatus === 'loading' && (
                      <p role="status" className="text-xs text-ink-muted">Memuat penyimpanan…</p>
                    )}
                    {storageStatus === 'empty' && (
                      <p className="text-xs text-ink-muted">Belum ada konfigurasi penyimpanan organisasi.</p>
                    )}
                    {storageStatus === 'ready' && storageConfigs.length > 0 && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label htmlFor={`storage-${item.identifier}`} className="text-sm font-semibold text-ink">
                            Penyimpanan
                          </label>
                          <select
                            id={`storage-${item.identifier}`}
                            value={storageProviderId}
                            onChange={(e) => onStorageProviderChange(e.target.value)}
                            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                          >
                            <option value="">Pilih penyimpanan</option>
                            {storageConfigs.map((s) => (
                              <option key={s.id} value={s.id}>{s.name}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor={`folder-${item.identifier}`} className="text-sm font-semibold text-ink">
                            Folder (opsional)
                          </label>
                          {foldersStatus === 'ready' && folders.length > 0 ? (
                            <select
                              id={`folder-${item.identifier}`}
                              value={storageFolderId}
                              onChange={(e) => onStorageFolderChange(e.target.value)}
                              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                            >
                              <option value="">Akar penyimpanan</option>
                              {folders.map((f) => (
                                <option key={f.id} value={f.id}>{f.name}</option>
                              ))}
                            </select>
                          ) : (
                            <div className="mt-2">
                              {foldersStatus === 'error' ? (
                                <SettingsErrorBox message={foldersError} onRetry={onFoldersRetry} />
                              ) : (
                                <p className="text-xs text-ink-muted">
                                  {foldersStatus === 'loading'
                                    ? 'Memuat folder…'
                                    : 'Belum ada folder; berkas akan disimpan di akar.'}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={busy !== null || !storageProviderId}
                        loading={busy === 'storage'}
                        onClick={onSaveStorage}
                      >
                        Simpan storage
                      </Button>
                      <Button secondary disabled={busy !== null} onClick={onCancelStorage}>Batal</Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="media-catalog" className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h2 id="media-catalog" className="text-lg font-bold tracking-tight text-ink">
          Daftar penyedia pada konfigurasi organisasi
        </h2>
        {providersStatus === 'loading' && <PageSkeleton />}
        {providersStatus === 'error' && <SettingsErrorBox message={providersError} onRetry={onProvidersRetry} />}
        {providersStatus === 'empty' && (
          <p className="text-sm text-ink-muted">
            Belum ada baris konfigurasi provider media. Daftar ini berasal dari konfigurasi organisasi Anda.
          </p>
        )}
        {providersStatus === 'ready' && providers.length > 0 && (
          <ul className="grid gap-2 sm:grid-cols-2">
            {providers.map((entry) => (
              <li key={`${entry.identifier}@${entry.version}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-line-soft px-3 py-2 text-sm">
                <span className="font-semibold text-ink">{entry.identifier}</span>
                {entry.isActive && <Badge tone="positive">Aktif</Badge>}
                <span className="text-xs text-ink-muted">Versi {entry.version}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
        className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-panel"
      >
        <div className="space-y-1">
          <h2 id="media-upsert-form" className="text-lg font-bold tracking-tight text-ink">
            Simpan konfigurasi provider media
          </h2>
          <p className="text-xs leading-5 text-ink-muted">
            Isi identifier penyedia sesuai nama yang dikenal organisasi; kredensial kosong saat mengubah tidak dikirim sehingga kredensial tersimpan tetap utuh.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="media-identifier" className="text-sm font-semibold text-ink">
              Identifier penyedia
            </label>
            <input
              id="media-identifier"
              list="media-identifier-options"
              value={form.identifier}
              onChange={(e) => onFormChange({ ...form, identifier: e.target.value })}
              aria-invalid={errors.identifier ? true : undefined}
              placeholder="Misalnya: openai"
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            <datalist id="media-identifier-options">
              {providers.map((p) => (
                <option key={p.identifier} value={p.identifier} />
              ))}
            </datalist>
            {errors.identifier && <p className="mt-1 text-xs text-danger">{errors.identifier}</p>}
          </div>
          <div>
            <label htmlFor="media-version" className="text-sm font-semibold text-ink">
              Versi
            </label>
            <input
              id="media-version"
              value={form.version}
              onChange={(e) => onFormChange({ ...form, version: e.target.value })}
              aria-invalid={errors.version ? true : undefined}
              placeholder="v1"
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {errors.version && <p className="mt-1 text-xs text-danger">{errors.version}</p>}
          </div>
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
          note="Kosongkan saat mengubah untuk mempertahankan kredensial yang tersimpan. Nilai tidak pernah ditampilkan kembali."
        />
        <Button type="submit" disabled={busy !== null} loading={busy === 'upsert'}>
          Simpan konfigurasi
        </Button>
      </form>

      {confirmItem && (
        <section role="dialog" aria-labelledby="konfirmasi-hapus-media-provider" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h3 id="konfirmasi-hapus-media-provider" className="text-base font-bold text-ink">
            Hapus konfigurasi {confirmItem.identifier} ({confirmItem.version})?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Konfigurasi versi ini akan dihapus dari organisasi.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={busy !== null} loading={busy === 'delete'} onClick={() => onDelete(confirmItem)}>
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

export function AiMediaSettingsPage() {
  const providers = useMediaProvidersQuery();
  const configs = useMediaConfigsQuery();
  const storage = useStorageConfigsQuery();
  const folders = useMediaFoldersQuery();

  const [form, setForm] = useState<MediaProviderFormValues>(EMPTY_MEDIA_PROVIDER_FORM);
  const [errors, setErrors] = useState<MediaProviderFieldErrors>({});
  const [busy, setBusy] = useState<BusyAction>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [storageTargetIdentifier, setStorageTargetIdentifier] = useState<string | null>(null);
  const [storageProviderId, setStorageProviderId] = useState('');
  const [storageFolderId, setStorageFolderId] = useState('');
  const [confirmDeleteIdentifier, setConfirmDeleteIdentifier] = useState<string | null>(null);

  const refetchAll = async () => {
    await Promise.all([providers.refetch(), configs.refetch()]);
  };

  const runAction = async (
    key: Exclude<BusyAction, null>,
    operation: () => Promise<unknown>,
    okMessage: string,
    failMessage: string,
  ): Promise<boolean> => {
    setActionError(null);
    setActionSuccess(null);
    setBusy(key);
    try {
      await operation();
      setActionSuccess(okMessage);
      await refetchAll();
      return true;
    } catch (err) {
      setActionError(mapMediaConfigError(err, failMessage));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const handleSave = () => {
    const nextErrors = validateMediaProviderForm(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    void runAction(
      'upsert',
      () => mediaProviderConfigsApi.upsert(form.identifier.trim(), buildMediaUpsertBody(form)),
      `Konfigurasi ${form.identifier.trim()} berhasil disimpan.`,
      'Konfigurasi belum dapat disimpan. Coba lagi.',
    ).then((ok) => {
      if (ok) setForm(EMPTY_MEDIA_PROVIDER_FORM);
    });
  };

  const handleSetActive = (item: MediaConfigItem) => {
    void runAction(
      'activate',
      () => mediaProviderConfigsApi.setActive(item.identifier, buildSetActiveBody(item.version)),
      `${item.identifier} sekarang menjadi penyedia aktif.`,
      'Penyedia belum dapat dijadikan aktif. Coba lagi.',
    );
  };

  const handleSaveStorage = () => {
    if (!storageTargetIdentifier || !storageProviderId) return;
    const target = configs.data.find((c) => c.identifier === storageTargetIdentifier);
    const version = target?.version || 'v1';
    void runAction(
      'storage',
      () => mediaProviderConfigsApi.setStorage(
        storageTargetIdentifier,
        buildMediaStorageBody(storageProviderId, storageFolderId, version),
      ),
      'Penyimpanan berhasil ditetapkan.',
      'Penyimpanan belum dapat ditetapkan. Coba lagi.',
    ).then((ok) => {
      if (!ok) return;
      setStorageTargetIdentifier(null);
      setStorageProviderId('');
      setStorageFolderId('');
    });
  };

  const handleDelete = (item: MediaConfigItem) => {
    void runAction(
      'delete',
      () => mediaProviderConfigsApi.remove(item.identifier, item.version),
      `Konfigurasi ${item.identifier} berhasil dihapus.`,
      'Konfigurasi belum dapat dihapus. Coba lagi.',
    ).then((ok) => { if (ok) setConfirmDeleteIdentifier(null); });
  };

  return (
    <AiMediaSettingsView
      providersStatus={providers.status}
      providersError={providers.error ? mapMediaConfigError(providers.error, 'Daftar penyedia belum dapat dimuat.') : null}
      onProvidersRetry={providers.retry}
      providers={providers.data}
      configStatus={configs.status}
      configError={configs.error ? mapMediaConfigError(configs.error, 'Daftar konfigurasi belum dapat dimuat.') : null}
      onConfigRetry={configs.retry}
      configs={configs.data}
      storageStatus={storage.status}
      storageError={storage.error ? mapMediaConfigError(storage.error, 'Daftar penyimpanan belum dapat dimuat.') : null}
      onStorageRetry={storage.retry}
      storageConfigs={storage.items}
      foldersStatus={folders.status}
      foldersError={folders.error ? mapMediaConfigError(folders.error, 'Daftar folder belum dapat dimuat.') : null}
      onFoldersRetry={folders.retry}
      folders={folders.data}
      form={form}
      errors={errors}
      busy={busy}
      actionError={actionError}
      actionSuccess={actionSuccess}
      onFormChange={(next) => { setForm(next); setErrors({}); }}
      onSave={handleSave}
      onSetActive={handleSetActive}
      storageTargetIdentifier={storageTargetIdentifier}
      storageProviderId={storageProviderId}
      storageFolderId={storageFolderId}
      onStartStorage={(item) => {
        setStorageTargetIdentifier(item.identifier);
        setStorageProviderId(item.storageProviderId || '');
        setStorageFolderId(item.storageRootFolderId || '');
        setActionError(null);
        setActionSuccess(null);
      }}
      onStorageProviderChange={setStorageProviderId}
      onStorageFolderChange={setStorageFolderId}
      onCancelStorage={() => { setStorageTargetIdentifier(null); setStorageProviderId(''); setStorageFolderId(''); }}
      onSaveStorage={handleSaveStorage}
      confirmDeleteIdentifier={confirmDeleteIdentifier}
      onConfirmDeleteChange={setConfirmDeleteIdentifier}
      onDelete={handleDelete}
    />
  );
}
