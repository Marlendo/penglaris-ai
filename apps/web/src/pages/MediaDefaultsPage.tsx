import { Link } from 'react-router';
import { MEDIA_OFF_COPY, mapDefaultsError } from '../api/model-defaults';
import {
  DefaultsSettingsView,
  useDefaultsPanelActions,
} from '../components/model-defaults/DefaultsSettingsPanel';
import { useMediaCatalogsQuery, useMediaDefaultsQuery } from '../hooks/use-model-default-queries';

/** Slot dibaca dari respons BE (17 slot), tanpa katalog provider media buatan FE. */
export function MediaDefaultsPage() {
  const defaults = useMediaDefaultsQuery();
  const slots = defaults.slots ?? [];
  const categories = slots.map((s) => s.category);
  const catalogs = useMediaCatalogsQuery(categories);
  const actions = useDefaultsPanelActions('media', catalogs.entries, defaults.refetch, catalogs.refetch);

  return (
    <DefaultsSettingsView
      resource="media"
      title="Default media AI"
      description="Pilih penyedia bawaan untuk setiap kebutuhan pembuatan dan pemrosesan media. Opsi berasal dari penyedia aktif organisasi."
      offCopy={MEDIA_OFF_COPY}
      nav={
        <nav aria-label="Tautan pengaturan terkait" className="flex flex-wrap gap-3">
          <Link to="/settings" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline">
            ← Pengaturan akun & organisasi
          </Link>
          <Link to="/settings/content/content-packs" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink hover:underline">
            Paket konten
          </Link>
        </nav>
      }
      slotsStatus={defaults.status}
      slotsError={defaults.error ? mapDefaultsError(defaults.error, 'Daftar slot belum dapat dimuat.', 'media') : null}
      onSlotsRetry={defaults.retry}
      slots={slots}
      catalogs={catalogs}
      onCatalogsRetry={catalogs.retry}
      {...actions}
    />
  );
}
