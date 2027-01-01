import { useState } from 'react';
import {
  buildShortlinkConfigPayload,
  humanizeProviderLabel,
  mapShortlinkError,
  shortlinksApi,
  toShortlinkDisplay,
  validateShortlinkUrl,
  type ShortlinkConfigDisplay,
  type ShortlinkConfigFieldErrors,
  type ShortlinkConfigForm,
  type ShortlinkItem,
} from '../api/shortlinks';
import { Badge } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import {
  useShortlinkConfigQuery,
  useShortlinkSnapshotsQuery,
  useShortlinksQuery,
} from '../hooks/use-shortlink-queries';

const EMPTY_CONFIG: ShortlinkConfigForm = { apiKey: '', customDomain: '', name: '' };
const IDENTIFIER_PATTERN = /^[a-z0-9._-]{1,120}$/i;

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

function ConfigSection({ refreshLinks }: { refreshLinks: () => Promise<void> }) {
  const query = useShortlinkConfigQuery();
  const [identifier, setIdentifier] = useState('');
  const [form, setForm] = useState(EMPTY_CONFIG);
  const [errors, setErrors] = useState<ShortlinkConfigFieldErrors & { identifier?: string }>({});
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ShortlinkConfigDisplay | null>(null);
  const [busy, setBusy] = useState(false);

  const activeIdentifier = identifier || query.data?.configs[0]?.identifier || '';
  const existing = query.data?.configs.find((c) => c.identifier === activeIdentifier);

  const startEdit = (config: ShortlinkConfigDisplay) => {
    setIdentifier(config.identifier);
    setForm({
      apiKey: '',
      customDomain: config.customDomain || '',
      name: config.label === humanizeProviderLabel(config.identifier) ? '' : config.label,
    });
    setErrors({});
    setActionError(null);
    setSuccess(null);
  };

  const refresh = async () => {
    await query.refetch();
    await refreshLinks();
  };

  const handleSave = async () => {
    setActionError(null);
    setSuccess(null);
    const fieldErrors: ShortlinkConfigFieldErrors & { identifier?: string } = {};
    const cleanId = identifier.trim();
    if (!cleanId) fieldErrors.identifier = 'Penyedia wajib diisi.';
    else if (!IDENTIFIER_PATTERN.test(cleanId))
      fieldErrors.identifier = 'Gunakan huruf, angka, titik, garis, atau garis bawah.';
    const { body, errors: formErrors } = buildShortlinkConfigPayload(form);
    Object.assign(fieldErrors, formErrors);
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length || !Object.keys(body).length) return;

    setSaving(true);
    try {
      await shortlinksApi.saveConfig(cleanId, body);
      setForm(EMPTY_CONFIG);
      setErrors({});
      setSuccess('Konfigurasi penyedia berhasil disimpan.');
      await refresh();
    } catch (err) {
      setActionError(mapShortlinkError(err, 'Konfigurasi belum dapat disimpan. Coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  const handleSetActive = async (config: ShortlinkConfigDisplay) => {
    setActionError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await shortlinksApi.setActiveConfig(config.identifier);
      setSuccess(`${config.label} sekarang menjadi penyedia aktif.`);
      await refresh();
    } catch (err) {
      setActionError(mapShortlinkError(err, 'Penyedia belum dapat diaktifkan. Coba lagi.'));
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
      await shortlinksApi.removeConfig(confirmDelete.identifier);
      setConfirmDelete(null);
      setSuccess(`Konfigurasi ${confirmDelete.label} berhasil dihapus.`);
      await refresh();
    } catch (err) {
      setActionError(mapShortlinkError(err, 'Konfigurasi belum dapat dihapus. Coba lagi.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="shortlink-config" className="space-y-5">
      <div>
        <h2 id="shortlink-config" className="text-2xl font-bold tracking-tight text-ink">
          Konfigurasi penyedia tautan pendek
        </h2>
        <p className="mt-1 text-sm leading-6 text-ink-muted">
          Kredensial disimpan terenkripsi per organisasi. Tidak ada kunci bawaan server yang
          dipakai otomatis.
        </p>
      </div>

      {success && (
        <p role="status" className="text-sm font-medium text-positive">
          {success}
        </p>
      )}
      {actionError && <ErrorBox message={actionError} />}

      {query.status !== 'loading' && (
        <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
          <h3 className="text-base font-bold text-ink">
            {existing ? `Ubah ${existing.label}` : 'Tambah konfigurasi penyedia'}
          </h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="penyedia-shortlink" className="text-sm font-semibold text-ink">
                Penyedia
              </label>
              <input
                id="penyedia-shortlink"
                list="daftar-penyedia-shortlink"
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  setErrors((prev) => ({ ...prev, identifier: undefined }));
                }}
                placeholder="misalnya bitly atau tinyurl"
                aria-invalid={errors.identifier ? true : undefined}
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              />
              <datalist id="daftar-penyedia-shortlink">
                {(query.data?.configs || []).map((config) => (
                  <option key={config.identifier} value={config.identifier}>
                    {config.label}
                  </option>
                ))}
              </datalist>
              {errors.identifier && (
                <p className="mt-1 text-xs text-danger">{errors.identifier}</p>
              )}
            </div>
            <div>
              <label htmlFor="kunci-shortlink" className="text-sm font-semibold text-ink">
                Kunci API penyedia
              </label>
              <input
                id="kunci-shortlink"
                type="password"
                autoComplete="new-password"
                value={form.apiKey}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, apiKey: e.target.value }));
                  setErrors((prev) => ({ ...prev, apiKey: undefined }));
                }}
                placeholder="Isi untuk menyimpan atau mengganti kunci"
                aria-invalid={errors.apiKey ? true : undefined}
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              />
              {errors.apiKey && <p className="mt-1 text-xs text-danger">{errors.apiKey}</p>}
            </div>
            <div>
              <label htmlFor="domain-shortlink" className="text-sm font-semibold text-ink">
                Domain kustom (opsional)
              </label>
              <input
                id="domain-shortlink"
                value={form.customDomain}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, customDomain: e.target.value }));
                  setErrors((prev) => ({ ...prev, customDomain: undefined }));
                }}
                placeholder="contoh.com"
                aria-invalid={errors.customDomain ? true : undefined}
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              />
              {errors.customDomain && (
                <p className="mt-1 text-xs text-danger">{errors.customDomain}</p>
              )}
            </div>
            <div>
              <label htmlFor="nama-shortlink" className="text-sm font-semibold text-ink">
                Nama tampilan (opsional)
              </label>
              <input
                id="nama-shortlink"
                value={form.name}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, name: e.target.value }));
                  setErrors((prev) => ({ ...prev, name: undefined }));
                }}
                aria-invalid={errors.name ? true : undefined}
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              />
              {errors.name && <p className="mt-1 text-xs text-danger">{errors.name}</p>}
            </div>
          </div>
          <div className="mt-4">
            <Button disabled={saving} loading={saving} onClick={handleSave}>
              Simpan konfigurasi
            </Button>
          </div>
        </div>
      )}

      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <ErrorBox
          message={mapShortlinkError(query.error, 'Konfigurasi belum dapat dimuat.')}
          onRetry={query.retry}
        />
      )}
      {query.status === 'ready' && query.data && query.data.configs.length === 0 && (
        <EmptyState
          title="Belum ada penyedia terkonfigurasi"
          description="Tambahkan kredensial penyedia milik organisasi sebelum membuat tautan pendek."
        />
      )}
      {query.status === 'ready' && query.data && query.data.configs.length > 0 && (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-panel shadow-panel">
          {query.data.configs.map((config) => (
            <li
              key={config.identifier}
              className="flex flex-wrap items-start justify-between gap-4 px-5 py-4"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-ink">{config.label}</h3>
                  <Badge>{config.isActive && config.enabled ? 'Aktif' : 'Nonaktif'}</Badge>
                  {config.hasCredentials && <Badge>Kredensial tersimpan</Badge>}
                </div>
                {config.customDomain && (
                  <p className="text-xs text-ink-muted">Domain kustom: {config.customDomain}</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button secondary onClick={() => startEdit(config)}>Ubah</Button>
                {!(config.isActive && config.enabled) && (
                  <Button secondary disabled={busy} onClick={() => handleSetActive(config)}>
                    Jadikan aktif
                  </Button>
                )}
                <Button secondary onClick={() => setConfirmDelete(config)}>Hapus</Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {confirmDelete && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-shortlink-config"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-shortlink-config" className="text-base font-bold text-ink">
            Hapus konfigurasi {confirmDelete.label}?
          </h3>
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

function LinkSnapshotsPanel({ linkId }: { linkId: string | null }) {
  const query = useShortlinkSnapshotsQuery(linkId);
  if (!linkId) return null;
  const total = (query.data || []).reduce((sum, entry) => sum + entry.clicks, 0);
  return (
    <div className="mt-4 rounded-lg border border-line-soft bg-soft p-4">
      <h4 className="text-sm font-bold text-ink">Klik tercatat</h4>
      {query.status === 'loading' && <p className="mt-2 text-xs text-ink-muted">Memuat…</p>}
      {query.status === 'error' && (
        <ErrorBox
          message={mapShortlinkError(query.error, 'Rincian klik belum dapat dimuat.')}
          onRetry={query.retry}
        />
      )}
      {query.status === 'empty' && (
        <p className="mt-2 text-xs text-ink-muted">Belum ada klik tercatat untuk tautan ini.</p>
      )}
      {query.status === 'ready' && query.data && (
        <div className="mt-2 space-y-2">
          <p className="text-sm font-semibold text-ink">
            Total {total.toLocaleString('id-ID')} klik
          </p>
          <ul className="space-y-1 text-xs text-ink-muted">
            {query.data.map((entry) => (
              <li key={entry.date} className="flex justify-between gap-4">
                <span>{entry.date}</span>
                <span className="tabular-nums">{entry.clicks} klik</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function LinksSection({
  query,
}: {
  query: ReturnType<typeof useShortlinksQuery>;
}) {
  const [originalUrl, setOriginalUrl] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ShortlinkItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [snapshotLinkId, setSnapshotLinkId] = useState<string | null>(null);

  const handleCreate = async () => {
    setActionError(null);
    setSuccess(null);
    const error = validateShortlinkUrl(originalUrl);
    setUrlError(error);
    if (error) return;
    setSaving(true);
    try {
      await shortlinksApi.createLink(originalUrl.trim());
      setOriginalUrl('');
      setSuccess('Tautan pendek berhasil dibuat.');
      await query.refetch();
    } catch (err) {
      setActionError(mapShortlinkError(err, 'Tautan pendek belum dapat dibuat. Coba lagi.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setActionError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await shortlinksApi.removeLink(confirmDelete.id);
      if (snapshotLinkId === confirmDelete.id) setSnapshotLinkId(null);
      setConfirmDelete(null);
      setSuccess('Tautan pendek berhasil dihapus.');
      await query.refetch();
    } catch (err) {
      setActionError(mapShortlinkError(err, 'Tautan pendek belum dapat dihapus. Coba lagi.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (url: string) => {
    setActionError(null);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
    } catch {
      setActionError('Tidak dapat menyalin otomatis. Pilih dan salin teks tautan secara manual.');
    }
  };

  return (
    <section aria-labelledby="shortlink-daftar" className="space-y-5">
      <div>
        <h2 id="shortlink-daftar" className="text-2xl font-bold tracking-tight text-ink">
          Tautan pendek organisasi
        </h2>
        <p className="mt-1 text-sm leading-6 text-ink-muted">
          Tautan pendek dibuat sebagai tautan internal aplikasi ini dan belum terdaftar di
          penyedia eksternal.
        </p>
      </div>

      {success && (
        <p role="status" className="text-sm font-medium text-positive">
          {success}
        </p>
      )}
      {actionError && <ErrorBox message={actionError} />}

      <div className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h3 className="text-base font-bold text-ink">Buat tautan pendek</h3>
        <div className="mt-4 max-w-2xl">
          <label htmlFor="url-tujuan-shortlink" className="text-sm font-semibold text-ink">
            URL tujuan
          </label>
          <input
            id="url-tujuan-shortlink"
            type="url"
            value={originalUrl}
            onChange={(e) => {
              setOriginalUrl(e.target.value);
              setUrlError(null);
            }}
            placeholder="https://contoh.com/halaman"
            aria-invalid={urlError ? true : undefined}
            className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
          />
          {urlError && <p className="mt-1 text-xs text-danger">{urlError}</p>}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button disabled={saving} loading={saving} onClick={handleCreate}>
            Buat tautan
          </Button>
          {saving && (
            <span role="status" className="text-sm text-ink-muted">
              Sedang membuat…
            </span>
          )}
        </div>
      </div>

      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <ErrorBox
          message={mapShortlinkError(query.error, 'Daftar tautan belum dapat dimuat.')}
          onRetry={query.retry}
        />
      )}
      {query.status === 'empty' && (
        <EmptyState
          title="Belum ada tautan pendek"
          description="Buat tautan pendek pertama untuk mempersingkat alamat tujuan Anda."
        />
      )}
      {query.status === 'ready' && query.data && query.data.length > 0 && (
        <ul className="space-y-3">
          {query.data.map((item) => {
            const view = toShortlinkDisplay(item);
            return (
              <li
                key={item.id}
                className="rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-all font-mono text-sm font-bold text-ink">
                        {view.shortUrl}
                      </p>
                      <Badge>
                        {view.providerRegistered ? 'Terdaftar di penyedia' : 'Tautan internal'}
                      </Badge>
                    </div>
                    <p className="break-all text-sm text-ink-muted">{view.originalUrl}</p>
                    <p className="text-xs text-ink-muted">Dibuat {view.createdAtLabel}</p>
                    {copiedUrl === view.shortUrl && (
                      <p role="status" className="text-xs font-medium text-positive">
                        Tautan tersalin.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button secondary onClick={() => handleCopy(view.shortUrl)}>
                      Salin
                    </Button>
                    <Button
                      secondary
                      onClick={() =>
                        setSnapshotLinkId((prev) => (prev === item.id ? null : item.id))
                      }
                    >
                      {snapshotLinkId === item.id ? 'Tutup klik' : 'Lihat klik'}
                    </Button>
                    <Button secondary onClick={() => setConfirmDelete(item)}>Hapus</Button>
                  </div>
                </div>
                {snapshotLinkId === item.id && <LinkSnapshotsPanel linkId={item.id} />}
              </li>
            );
          })}
        </ul>
      )}

      {confirmDelete && (
        <section
          role="dialog"
          aria-labelledby="konfirmasi-hapus-shortlink"
          className="rounded-xl border border-line bg-panel p-5 shadow-panel"
        >
          <h3 id="konfirmasi-hapus-shortlink" className="text-base font-bold text-ink">
            Hapus tautan {toShortlinkDisplay(confirmDelete).shortUrl}?
          </h3>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button danger disabled={busy} loading={busy} onClick={handleDelete}>
              Ya, hapus tautan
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

export function ShortlinksSettingsPage() {
  const links = useShortlinksQuery();
  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Pengaturan
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Tautan pendek
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">
          Kelola penyedia tautan pendek milik organisasi dan tautan internal aplikasi ini.
        </p>
      </header>

      <ConfigSection refreshLinks={links.refetch} />
      <LinksSection query={links} />
    </div>
  );
}
