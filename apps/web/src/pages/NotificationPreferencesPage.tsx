import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../api/client';
import {
  categoryDisplayName,
  CHANNEL_LABELS,
  DIGEST_LABELS,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  notificationPreferencesApi,
  type DigestFrequency,
  type NotificationCategory,
  type NotificationChannel,
  type NotificationPreferences,
} from '../api/notification-preferences';
import { Badge, LinkButton } from '../components/ui/button';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { useNotificationPreferencesQuery } from '../hooks/use-notification-preferences-query';

export function NotificationPreferencesPage() {
  const query = useNotificationPreferencesQuery();
  const [draft, setDraft] = useState<NotificationPreferences | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (query.preferences) setDraft(query.preferences);
  }, [query.preferences]);

  const setMaster = (channel: NotificationChannel, value: boolean) => {
    setDraft((prev) =>
      prev ? { ...prev, masters: { ...prev.masters, [channel]: value } } : prev,
    );
  };

  const setCategory = (
    category: NotificationCategory,
    channel: NotificationChannel,
    value: boolean,
  ) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            categories: {
              ...prev.categories,
              [category]: { ...prev.categories[category], [channel]: value },
            },
          }
        : prev,
    );
  };

  const handleSave = async () => {
    if (!draft) return;
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      const saved = await notificationPreferencesApi.save(draft);
      setDraft(saved);
      setSuccess('Preferensi notifikasi berhasil disimpan.');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Tidak dapat menyimpan preferensi. Coba lagi.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Pengaturan notifikasi
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Preferensi notifikasi
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            Pilih kategori pembaruan dan kanal yang ingin Anda terima. Pengaturan ini
            berlaku untuk akun Anda di seluruh organisasi.
          </p>
        </div>
        <Link
          to="/notifications"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline"
        >
          Lihat notifikasi
        </Link>
      </header>

      <p className="rounded-lg border border-line bg-nav p-4 text-sm leading-6 text-ink-muted">
        Saat ini hanya notifikasi di aplikasi yang benar-benar ditampilkan. Pengiriman email
        dan notifikasi perangkat belum tersedia di layanan, meskipun pengaturannya dapat
        disimpan.
      </p>

      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <section
          role="alert"
          className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
        >
          <div className="flex flex-col items-start gap-3">
            <Badge>Preferensi belum termuat</Badge>
            <h2 className="text-lg font-bold text-ink">
              Preferensi belum dapat dimuat
            </h2>
            <p className="max-w-xl text-sm leading-6 text-ink-muted">
              {query.error?.message ||
                'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.'}
            </p>
            <Button onClick={query.retry} className="mt-1">
              Coba lagi
            </Button>
          </div>
        </section>
      )}

      {query.status === 'ready' && draft && (
        <div className="space-y-6">
          <section
            aria-labelledby="master-notifikasi"
            className="rounded-xl border border-line bg-panel p-6 shadow-panel"
          >
            <h2 id="master-notifikasi" className="text-lg font-bold text-ink">
              Pengaturan utama
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              Mematikan kanal utama akan menonaktifkan kanal tersebut untuk semua kategori.
            </p>
            <div className="mt-4 flex flex-wrap gap-6">
              {NOTIFICATION_CHANNELS.map((channel) => (
                <label key={channel} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink">
                  <input
                    type="checkbox"
                    checked={draft.masters[channel]}
                    onChange={(e) => setMaster(channel, e.target.checked)}
                    className="h-5 w-5 accent-brand"
                  />
                  {CHANNEL_LABELS[channel]}
                </label>
              ))}
            </div>
            <div className="mt-5 max-w-xs">
              <label htmlFor="digest-frequency" className="text-sm font-semibold text-ink">
                Frekuensi ringkasan
              </label>
              <select
                id="digest-frequency"
                value={draft.digestFrequency}
                onChange={(e) =>
                  setDraft((prev) =>
                    prev
                      ? { ...prev, digestFrequency: e.target.value as DigestFrequency }
                      : prev,
                  )
                }
                className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
              >
                {(Object.keys(DIGEST_LABELS) as DigestFrequency[]).map((key) => (
                  <option key={key} value={key}>
                    {DIGEST_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
          </section>

          <section
            aria-labelledby="kategori-notifikasi"
            className="overflow-hidden rounded-xl border border-line bg-panel shadow-panel"
          >
            <div className="border-b border-line bg-nav px-6 py-4">
              <h2 id="kategori-notifikasi" className="text-lg font-bold text-ink">
                Kategori notifikasi
              </h2>
              <p className="mt-1 text-sm text-ink-muted">
                Atur kanal untuk masing-masing dari 10 kategori pembaruan.
              </p>
            </div>
            <ul className="divide-y divide-line-soft">
              {NOTIFICATION_CATEGORIES.map((category) => (
                <li
                  key={category}
                  className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
                >
                  <span className="text-sm font-semibold text-ink">
                    {categoryDisplayName(category)}
                  </span>
                  <div className="flex flex-wrap items-center gap-4">
                    {NOTIFICATION_CHANNELS.map((channel) => (
                      <label
                        key={channel}
                        className="flex min-h-11 items-center gap-2 text-xs font-medium text-ink-muted"
                      >
                        <input
                          type="checkbox"
                          checked={draft.categories[category][channel]}
                          onChange={(e) => setCategory(category, channel, e.target.checked)}
                          className="h-4 w-4 accent-brand"
                        />
                        {CHANNEL_LABELS[channel]}
                      </label>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {error && (
            <div
              role="alert"
              className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
            >
              <p>{error}</p>
              <Button type="button" secondary disabled={saving} onClick={handleSave}>
                Coba lagi
              </Button>
            </div>
          )}
          {success && (
            <p role="status" className="text-sm font-medium text-positive">
              {success}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button loading={saving} disabled={saving} onClick={handleSave}>
              Simpan preferensi
            </Button>
            <LinkButton to="/notifications" variant="secondary">
              Kembali ke notifikasi
            </LinkButton>
          </div>
        </div>
      )}
    </div>
  );
}
