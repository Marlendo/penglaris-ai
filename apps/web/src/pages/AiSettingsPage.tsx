import { useMemo, useState } from 'react';
import {
  buildAiConfigPayload,
  lifecycleLabel,
  mapAiSettingsError,
  type AiConfigDisplay,
  type AiConfigFieldErrors,
  type AiProviderCatalogItem,
} from '../api/ai-settings';
import { aiSettingsApi } from '../api/ai-settings';
import { AiSettingsTabs } from '../components/ai/AiSettingsTabs';
import { Badge } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import {
  useAiCatalogQuery,
  useAiConfigQuery,
  useAiSpendQuery,
  useAiStatusQuery,
} from '../hooks/use-ai-settings-queries';

const EMPTY_FORM = { apiKey: '', defaultModel: '', reasoningModel: '' };

function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
    >
      <p>{message}</p>
      {onRetry && (
        <Button secondary onClick={onRetry}>
          Coba lagi
        </Button>
      )}
    </div>
  );
}

function StatusSection({
  catalog,
}: {
  catalog: ReadonlyMap<string, AiProviderCatalogItem>;
}) {
  const query = useAiStatusQuery(catalog);

  return (
    <section aria-labelledby="ai-status" className="space-y-4">
      <h2 id="ai-status" className="text-2xl font-bold tracking-tight text-ink">
        Status AI organisasi
      </h2>
      <p className="max-w-2xl text-sm leading-6 text-ink-muted">
        AI hanya aktif bila organisasi mengonfigurasi kredensial provider sendiri. Tidak ada
        kunci bawaan atau kunci server yang dipakai otomatis.
      </p>
      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <ErrorBox
          message={mapAiSettingsError(query.error, 'Status AI belum dapat dimuat.')}
          onRetry={query.retry}
        />
      )}
      {query.status === 'ready' && query.data && (
        <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <div className="flex flex-wrap items-center gap-3">
            <Badge>{query.data.enabled ? 'AI aktif' : 'AI nonaktif'}</Badge>
            <span className="text-sm font-semibold text-ink">
              {query.data.configuredCount} provider terkonfigurasi
            </span>
          </div>
          <p className="mt-3 text-sm leading-6 text-ink-muted">
            {query.data.enabled
              ? `Fitur AI siap digunakan melalui ${query.data.activeProviderName || 'provider aktif'} milik organisasi ini.`
              : query.data.hasActiveProvider
                ? 'Ada provider yang ditandai aktif, tetapi kredensialnya belum tersimpan atau tidak dapat dipakai. AI tetap nonaktif.'
                : 'Belum ada provider aktif dengan kredensial tersimpan. Konfigurasi provider di bawah untuk mengaktifkan AI.'}
          </p>
        </div>
      )}
    </section>
  );
}

function CatalogSection({ items }: { items: Array<{ name: string; kindLabel: string; lifecycleLabel: string; featured: boolean }> }) {
  return (
    <section aria-labelledby="ai-katalog" className="space-y-4">
      <div>
        <h2 id="ai-katalog" className="text-2xl font-bold tracking-tight text-ink">
          Katalog provider AI
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          Daftar penyedia yang tersedia. Pilih penyedia untuk mengonfigurasi kredensial milik
          organisasi Anda.
        </p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item, index) => (
          <li
            key={`${item.name}-${index}`}
            className="rounded-xl border border-line-soft bg-panel p-4 shadow-panel"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-ink">{item.name}</h3>
              {item.featured && <Badge>Unggulan</Badge>}
              {item.lifecycleLabel !== 'Aktif' && <Badge>{item.lifecycleLabel}</Badge>}
            </div>
            <p className="mt-1 text-xs text-ink-muted">{item.kindLabel}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ConfigSection({
  catalogItems,
  catalog,
  refreshAll,
}: {
  catalogItems: AiProviderCatalogItem[];
  catalog: ReadonlyMap<string, AiProviderCatalogItem>;
  refreshAll: () => Promise<void>;
}) {
  const configQuery = useAiConfigQuery(catalog);
  const writableCatalog = useMemo(
    () => catalogItems.filter((entry) => entry.lifecycle === 'active'),
    [catalogItems],
  );
  const [selectedIdentifier, setSelectedIdentifier] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<AiConfigFieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AiConfigDisplay | null>(null);
  const [busy, setBusy] = useState(false);

  const activeIdentifier = selectedIdentifier || writableCatalog[0]?.identifier || '';
  const activeEntry = writableCatalog.find((e) => e.identifier === activeIdentifier);

  const startEdit = (config: AiConfigDisplay) => {
    setSelectedIdentifier(config.identifier);
    setForm({
      apiKey: '',
      defaultModel: config.defaultModel || '',
      reasoningModel: config.reasoningModel || '',
    });
    setFieldErrors({});
    setActionError(null);
    setSuccess(null);
  };

  const refresh = async () => {
    await configQuery.refetch();
    await refreshAll();
  };

  const handleSave = async () => {
    setActionError(null);
    setSuccess(null);
    const { body, errors } = buildAiConfigPayload(form);
    setFieldErrors(errors);
    if (errors.apiKey || errors.defaultModel || errors.reasoningModel || !Object.keys(body).length) {
      return;
    }
    if (!activeEntry) return;
    setSaving(true);
    try {
      // Secret dikirim sekali, tidak pernah ditampilkan ulang setelah simpan.
      await aiSettingsApi.saveConfig(activeEntry.identifier, body);
      setForm(EMPTY_FORM);
      setSuccess('Konfigurasi provider berhasil disimpan.');
      await refresh();
    } catch (err) {
      setActionError(mapAiSettingsError(err, 'Konfigurasi belum dapat disimpan. Coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  const handleSetActive = async (config: AiConfigDisplay) => {
    setActionError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await aiSettingsApi.setActive(config.identifier);
      setSuccess(`${config.name} sekarang menjadi provider aktif.`);
      await refresh();
    } catch (err) {
      setActionError(mapAiSettingsError(err, 'Provider belum dapat diaktifkan. Coba lagi.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setActionError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await aiSettingsApi.removeConfig(confirmDelete.identifier);
      setConfirmDelete(null);
      setSuccess(`Konfigurasi ${confirmDelete.name} berhasil dihapus.`);
      await refresh();
    } catch (err) {
      setActionError(mapAiSettingsError(err, 'Konfigurasi belum dapat dihapus. Coba lagi.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="ai-config" className="space-y-5">
      <div>
        <h2 id="ai-config" className="text-2xl font-bold tracking-tight text-ink">
          Konfigurasi provider organisasi
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          Kredensial disimpan terenkripsi per organisasi dan tidak pernah ditampilkan kembali.
        </p>
      </div>

      {success && (
        <p role="status" className="text-sm font-medium text-positive">
          {success}
        </p>
      )}
      {actionError && <ErrorBox message={actionError} />}

      {configQuery.status !== 'loading' && (
        <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h3 className="text-base font-bold text-ink">
            {configQuery.data?.configs.some((c) => c.identifier === activeIdentifier)
              ? 'Ubah konfigurasi provider'
              : 'Tambah konfigurasi provider'}
          </h3>
          <div className="mt-4 space-y-4">
            <div className="max-w-md">
              <label htmlFor="pilih-provider-ai" className="text-sm font-semibold text-ink">
                Penyedia AI
              </label>
              <select
                id="pilih-provider-ai"
                value={activeIdentifier}
                onChange={(e) => setSelectedIdentifier(e.target.value)}
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              >
                {writableCatalog.map((entry) => (
                  <option key={entry.identifier} value={entry.identifier}>
                    {entry.name} — {entry.kindLabel}
                    {configQuery.data?.configs.some((c) => c.identifier === entry.identifier)
                      ? ' (terkonfigurasi)'
                      : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="max-w-md">
              <label htmlFor="kunci-api-ai" className="text-sm font-semibold text-ink">
                Kunci API organisasi
              </label>
              <input
                id="kunci-api-ai"
                type="password"
                autoComplete="new-password"
                value={form.apiKey}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, apiKey: e.target.value }));
                  setFieldErrors((prev) => ({ ...prev, apiKey: undefined }));
                }}
                placeholder="Isi untuk menyimpan atau mengganti kunci"
                aria-invalid={fieldErrors.apiKey ? true : undefined}
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              />
              {fieldErrors.apiKey && (
                <p className="mt-1 text-xs text-danger">{fieldErrors.apiKey}</p>
              )}
              <p className="mt-1 text-xs text-ink-muted">
                Kosongkan jika hanya mengubah model dan kunci yang tersimpan sudah benar.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="model-bawaan-ai" className="text-sm font-semibold text-ink">
                  Model bawaan (opsional)
                </label>
                <input
                  id="model-bawaan-ai"
                  value={form.defaultModel}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, defaultModel: e.target.value }));
                    setFieldErrors((prev) => ({ ...prev, defaultModel: undefined }));
                  }}
                  aria-invalid={fieldErrors.defaultModel ? true : undefined}
                  className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                />
                {fieldErrors.defaultModel && (
                  <p className="mt-1 text-xs text-danger">{fieldErrors.defaultModel}</p>
                )}
              </div>
              <div>
                <label htmlFor="model-penalaran-ai" className="text-sm font-semibold text-ink">
                  Model penalaran (opsional)
                </label>
                <input
                  id="model-penalaran-ai"
                  value={form.reasoningModel}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, reasoningModel: e.target.value }));
                    setFieldErrors((prev) => ({ ...prev, reasoningModel: undefined }));
                  }}
                  aria-invalid={fieldErrors.reasoningModel ? true : undefined}
                  className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                />
                {fieldErrors.reasoningModel && (
                  <p className="mt-1 text-xs text-danger">{fieldErrors.reasoningModel}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={saving} loading={saving} onClick={handleSave}>
                Simpan konfigurasi
              </Button>
              {saving && (
                <span role="status" className="text-sm text-ink-muted">
                  Sedang menyimpan…
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {configQuery.status === 'loading' && <PageSkeleton />}
      {configQuery.status === 'error' && (
        <ErrorBox
          message={mapAiSettingsError(configQuery.error, 'Daftar konfigurasi belum dapat dimuat.')}
          onRetry={configQuery.retry}
        />
      )}
      {configQuery.status === 'empty' && (
        <EmptyState
          title="Belum ada provider terkonfigurasi"
          description="Pilih penyedia di atas dan simpan kunci API milik organisasi untuk mengaktifkan AI."
        />
      )}
      {configQuery.status === 'ready' && configQuery.data && configQuery.data.configs.length === 0 && (
        <EmptyState
          title="Belum ada provider terkonfigurasi"
          description="Pilih penyedia di atas dan simpan kunci API milik organisasi untuk mengaktifkan AI."
        />
      )}
      {configQuery.status === 'ready' && configQuery.data && configQuery.data.configs.length > 0 && (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
          {configQuery.data.configs.map((config) => {
            const isEffectivelyActive = config.isActive && config.enabled && config.hasCredentials;
            return (
              <li
                key={config.identifier}
                className="flex flex-wrap items-start justify-between gap-4 px-5 py-4"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-ink">{config.name}</h3>
                    <Badge>{isEffectivelyActive ? 'Aktif' : 'Nonaktif'}</Badge>
                    {config.hasCredentials && <Badge>Kredensial tersimpan</Badge>}
                    {config.lifecycle !== 'active' && (
                      <Badge>{lifecycleLabel(config.lifecycle)}</Badge>
                    )}
                  </div>
                  <p className="text-xs leading-5 text-ink-muted">
                    {config.defaultModel
                      ? `Model bawaan: ${config.defaultModel}`
                      : 'Model bawaan belum diatur'}
                    {config.reasoningModel ? ` · Penalaran: ${config.reasoningModel}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button secondary onClick={() => startEdit(config)}>Ubah</Button>
                  {!isEffectivelyActive && config.hasCredentials && (
                    <Button secondary disabled={busy} onClick={() => handleSetActive(config)}>
                      Jadikan aktif
                    </Button>
                  )}
                  <Button secondary onClick={() => setConfirmDelete(config)}>Hapus</Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {confirmDelete && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-ai"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-ai" className="text-base font-bold text-ink">
            Hapus konfigurasi {confirmDelete.name}?
          </h3>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Kredensial tersimpan untuk penyedia ini akan dihapus dari organisasi.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={busy} loading={busy} onClick={handleDelete}>
              Ya, hapus konfigurasi
            </Button>
            <Button secondary disabled={busy} onClick={() => setConfirmDelete(null)}>
              Batal
            </Button>
          </div>
        </section>
      )}
    </section>
  );
}

function SpendSection({
  catalog,
}: {
  catalog: ReadonlyMap<string, AiProviderCatalogItem>;
}) {
  const query = useAiSpendQuery(catalog);

  return (
    <section aria-labelledby="ai-spend" className="space-y-4">
      <div>
        <h2 id="ai-spend" className="text-2xl font-bold tracking-tight text-ink">
          Penggunaan terakhir
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          Catatan penggunaan AI yang tersimpan untuk organisasi ini.
        </p>
      </div>
      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <ErrorBox
          message={mapAiSettingsError(query.error, 'Riwayat penggunaan belum dapat dimuat.')}
          onRetry={query.retry}
        />
      )}
      {query.status === 'empty' && (
        <EmptyState
          title="Belum ada penggunaan"
          description="Catatan penggunaan akan tampil setelah fitur AI organisasi dipakai."
        />
      )}
      {query.status === 'ready' && query.data && query.data.length > 0 && (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
          {query.data.map((entry, index) => (
            <li
              key={`${entry.dateLabel}-${index}`}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
            >
              <div className="min-w-0 space-y-1">
                <p className="font-semibold text-ink">
                  {entry.providerName} · {entry.model}
                </p>
                <p className="text-xs text-ink-muted">
                  {entry.scopeLabel} · {entry.dateLabel}
                </p>
              </div>
              <div className="text-right text-xs text-ink-muted">
                <p>
                  Token masuk {entry.inputTokens.toLocaleString('id-ID')} · keluar{' '}
                  {entry.outputTokens.toLocaleString('id-ID')}
                </p>
                <p className="font-semibold text-ink">{entry.costLabel}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function AiSettingsPage() {
  const catalogQuery = useAiCatalogQuery();
  const catalog = useMemo(
    () => new Map((catalogQuery.data || []).map((entry) => [entry.identifier, entry])),
    [catalogQuery.data],
  );
  const statusQuery = useAiStatusQuery(catalog);
  const spendQuery = useAiSpendQuery(catalog);
  const refreshAll = async () => {
    await Promise.all([statusQuery.refetch(), spendQuery.refetch()]);
  };

  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Pengaturan
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Pengaturan AI
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">
          Kelola penyedia AI milik organisasi. Fitur AI tidak memakai kunci bawaan server;
          tanpa konfigurasi kredensial sendiri, AI tetap nonaktif.
        </p>
      </header>

      <AiSettingsTabs />
      <StatusSection catalog={catalog} />
      <section aria-labelledby="ai-katalog-wrap" className="space-y-4">
        {catalogQuery.status === 'loading' && <PageSkeleton />}
        {catalogQuery.status === 'error' && (
          <ErrorBox
            message={mapAiSettingsError(catalogQuery.error, 'Katalog provider belum dapat dimuat.')}
            onRetry={catalogQuery.retry}
          />
        )}
        {catalogQuery.status === 'empty' && (
          <EmptyState title="Katalog belum tersedia" description="Coba muat ulang halaman ini." />
        )}
        {catalogQuery.status === 'ready' && catalogQuery.data && (
          <CatalogSection items={catalogQuery.data} />
        )}
      </section>
      <ConfigSection
        catalogItems={catalogQuery.data || []}
        catalog={catalog}
        refreshAll={refreshAll}
      />
      <SpendSection catalog={catalog} />
    </div>
  );
}
