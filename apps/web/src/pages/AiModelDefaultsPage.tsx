import { AI_OFF_COPY, mapDefaultsError } from '../api/model-defaults';
import { AiSettingsTabs } from '../components/ai/AiSettingsTabs';
import {
  DefaultsSettingsView,
  useDefaultsPanelActions,
} from '../components/model-defaults/DefaultsSettingsPanel';
import { useAiCatalogsQuery, useAiDefaultsQuery } from '../hooks/use-model-default-queries';

/** Slot dibaca dari respons BE; preferensi lokal tidak mengaktifkan AI. */
export function AiModelDefaultsPage() {
  const defaults = useAiDefaultsQuery();
  const slots = defaults.slots ?? [];
  const categories = slots.map((s) => s.category);
  const catalogs = useAiCatalogsQuery(categories);
  const actions = useDefaultsPanelActions('ai', catalogs.entries, defaults.refetch, catalogs.refetch);

  return (
    <DefaultsSettingsView
      resource="ai"
      title="Default model AI"
      description="Pilih penyedia dan model bawaan untuk setiap kebutuhan AI di organisasi ini. Preferensi ini hanya tersimpan lokal dan tidak mengambil daftar model dari penyedia."
      offCopy={AI_OFF_COPY}
      nav={<AiSettingsTabs />}
      slotsStatus={defaults.status}
      slotsError={defaults.error ? mapDefaultsError(defaults.error, 'Daftar slot belum dapat dimuat.', 'ai') : null}
      onSlotsRetry={defaults.retry}
      slots={slots}
      catalogs={catalogs}
      onCatalogsRetry={catalogs.retry}
      {...actions}
    />
  );
}
