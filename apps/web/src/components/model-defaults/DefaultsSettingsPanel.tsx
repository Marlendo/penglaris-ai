import { useState, type ReactNode } from 'react';
import { Badge } from '../ui/button';
import { Button } from '../ui/form/button';
import { EmptyState } from '../ui/empty-state';
import { PageSkeleton } from '../States';
import { SettingsErrorBox } from '../settings-config/SettingsErrorBox';
import {
  EMPTY_CATALOG_COPY,
  MODEL_MANUAL_COPY,
  buildSetDefaultBody,
  defaultsApi,
  mapDefaultsError,
  selectedProviderLabel,
  validateDefaultForm,
  type CatalogOption,
  type DefaultFieldErrors,
  type DefaultFormValues,
  type DefaultSlot,
  type DefaultsResource,
} from '../../api/model-defaults';
import type { ApiError } from '../../api/client';
import type { QueryState } from '../../hooks/use-post-query';

const EMPTY_FORM: DefaultFormValues = {
  providerId: '',
  version: '',
  model: '',
  settingsJson: '',
};

export interface DefaultsCatalogsState {
  status: QueryState;
  entries: Record<string, {
    status: QueryState;
    options: CatalogOption[];
    error: ApiError | null;
  }>;
  allEmpty: boolean;
  error: ApiError | null;
  retry: () => void;
  refetch: () => Promise<void>;
}

export interface DefaultsSettingsViewProps {
  resource: DefaultsResource;
  title: string;
  description: string;
  offCopy: string;
  nav?: ReactNode;
  slotsStatus: QueryState;
  slotsError: string | null;
  onSlotsRetry: () => void;
  slots: readonly DefaultSlot[];
  catalogs: DefaultsCatalogsState;
  onCatalogsRetry: () => void;
  openCategory: string | null;
  form: DefaultFormValues;
  errors: DefaultFieldErrors;
  busy: string | null;
  actionError: string | null;
  actionSuccess: string | null;
  onOpenForm: (slot: DefaultSlot) => void;
  onFormChange: (form: DefaultFormValues) => void;
  onCancelForm: () => void;
  onSave: (slot: DefaultSlot) => void;
  confirmResetCategory: string | null;
  onConfirmResetChange: (category: string | null) => void;
  onReset: (slot: DefaultSlot) => void;
}

/** Tampilan murni preferensi default (AI & media) dengan 4 state per section. */
export function DefaultsSettingsView({
  resource,
  title,
  description,
  offCopy,
  nav,
  slotsStatus,
  slotsError,
  onSlotsRetry,
  slots,
  catalogs,
  onCatalogsRetry,
  openCategory,
  form,
  errors,
  busy,
  actionError,
  actionSuccess,
  onOpenForm,
  onFormChange,
  onCancelForm,
  onSave,
  confirmResetCategory,
  onConfirmResetChange,
  onReset,
}: DefaultsSettingsViewProps) {
  const catalogsFatalError =
    catalogs.status === 'error'
      ? mapDefaultsError(catalogs.error, 'Daftar penyedia belum dapat dimuat.', resource)
      : null;

  const renderSlot = (slot: DefaultSlot) => {
    const catalog = catalogs.entries[slot.category];
    const options = catalog?.options ?? [];
    const catalogStatus = catalog?.status ?? catalogs.status;
    const selectedLabel = selectedProviderLabel(slot, options);
    const isOpen = openCategory === slot.category;
    const isBusy = busy === `save:${slot.category}` || busy === `reset:${slot.category}`;
    const idBase = `default-${slot.category}`;

    return (
      <li
        key={slot.category}
        className="space-y-3 rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-ink">{slot.label}</h3>
              <Badge tone={slot.isConfigured ? 'positive' : 'brand'}>
                {slot.statusLabel}
              </Badge>
            </div>
            {slot.isConfigured ? (
              <p className="text-sm text-ink-muted">
                {selectedLabel ? (
                  <>
                    Penyedia: <span className="font-semibold text-ink">{selectedLabel}</span>
                  </>
                ) : (
                  'Preferensi tersimpan'
                )}
                {slot.version ? ` · Versi ${slot.version}` : ''}
                {slot.model ? ` · Model ${slot.model}` : ''}
                {slot.hasSettings ? ' · Pengaturan tambahan tersimpan' : ''}
              </p>
            ) : (
              <p className="text-xs text-ink-muted">Mengikuti pilihan otomatis bawaan.</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {catalogStatus === 'ready' && options.length > 0 && (
              <Button secondary disabled={busy !== null} onClick={() => onOpenForm(slot)}>
                {slot.isConfigured ? 'Ubah preferensi' : 'Atur preferensi'}
              </Button>
            )}
            {slot.isConfigured && (
              <Button
                secondary
                disabled={busy !== null}
                onClick={() => onConfirmResetChange(slot.category)}
              >
                Atur ulang
              </Button>
            )}
          </div>
        </div>

        {catalogStatus === 'loading' && (
          <p role="status" className="text-xs text-ink-muted">Memuat opsi penyedia…</p>
        )}
        {catalogStatus === 'error' && (
          <SettingsErrorBox
            message={mapDefaultsError(catalog?.error, 'Opsi penyedia belum dapat dimuat.', resource)}
            onRetry={onCatalogsRetry}
          />
        )}
        {(catalogStatus === 'empty' || (catalogStatus === 'ready' && options.length === 0)) && (
          <p className="text-xs text-ink-muted">{EMPTY_CATALOG_COPY}</p>
        )}

        {isOpen && catalogStatus === 'ready' && options.length > 0 && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              onSave(slot);
            }}
            className="space-y-3 rounded-lg border border-line-soft bg-soft p-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`${idBase}-provider`} className="text-sm font-semibold text-ink">
                  Penyedia
                </label>
                <select
                  id={`${idBase}-provider`}
                  value={form.providerId}
                  onChange={(e) => {
                    const option = options.find((o) => o.providerId === e.target.value);
                    onFormChange({
                      ...form,
                      providerId: e.target.value,
                      version: option?.version || '',
                    });
                  }}
                  aria-invalid={errors.providerId ? true : undefined}
                  className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                >
                  <option value="">Pilih penyedia</option>
                  {options.map((option) => (
                    <option key={option.providerId} value={option.providerId}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {errors.providerId ? (
                  <p className="mt-1 text-xs text-danger">{errors.providerId}</p>
                ) : form.version ? (
                  <p className="mt-1 text-xs text-ink-muted">Versi {form.version}</p>
                ) : null}
              </div>
              <div>
                <label htmlFor={`${idBase}-model`} className="text-sm font-semibold text-ink">
                  Nama model (opsional)
                </label>
                <input
                  id={`${idBase}-model`}
                  value={form.model}
                  onChange={(e) => onFormChange({ ...form, model: e.target.value })}
                  aria-invalid={errors.model ? true : undefined}
                  placeholder="Maksimal 255 karakter"
                  className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                />
                {errors.model ? <p className="mt-1 text-xs text-danger">{errors.model}</p> : null}
              </div>
            </div>
            <div>
              <label htmlFor={`${idBase}-settings`} className="text-sm font-semibold text-ink">
                Pengaturan tambahan (JSON, opsional)
              </label>
              <textarea
                id={`${idBase}-settings`}
                rows={3}
                value={form.settingsJson}
                onChange={(e) => onFormChange({ ...form, settingsJson: e.target.value })}
                aria-invalid={errors.settingsJson ? true : undefined}
                className="mt-2 w-full rounded-lg border border-line bg-panel p-3 font-mono text-xs text-ink"
              />
              {errors.settingsJson ? (
                <p className="mt-1 text-xs text-danger">{errors.settingsJson}</p>
              ) : (
                <p className="mt-1 text-xs text-ink-muted">
                  {MODEL_MANUAL_COPY} Kosongkan nama model atau pengaturan untuk menghapusnya saat menyimpan.
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy !== null} loading={isBusy}>
                Simpan preferensi
              </Button>
              <Button type="button" secondary disabled={busy !== null} onClick={onCancelForm}>
                Batal
              </Button>
            </div>
          </form>
        )}

        {confirmResetCategory === slot.category && (
          <section
            role="dialog"
            aria-labelledby={`${idBase}-konfirmasi`}
            className="space-y-3 rounded-lg border border-line bg-soft p-4"
          >
            <h4 id={`${idBase}-konfirmasi`} className="text-sm font-bold text-ink">
              Atur ulang preferensi {slot.label}?
            </h4>
            <p className="text-sm leading-6 text-ink-muted">
              Preferensi tersimpan untuk slot ini akan dihapus sehingga kembali mengikuti pilihan otomatis bawaan.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button danger disabled={busy !== null} loading={isBusy} onClick={() => onReset(slot)}>
                Ya, atur ulang
              </Button>
              <Button secondary disabled={busy !== null} onClick={() => onConfirmResetChange(null)}>
                Batal
              </Button>
            </div>
          </section>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-8">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">Pengaturan</p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">{title}</h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">{description}</p>
        {nav}
      </header>

      {catalogs.allEmpty && (
        <div role="status" className="rounded-lg border border-line bg-soft p-4 text-sm leading-6 text-ink-muted">
          {offCopy}
        </div>
      )}

      {actionSuccess && <p role="status" className="text-sm font-medium text-positive">{actionSuccess}</p>}
      {actionError && <SettingsErrorBox message={actionError} />}

      {slotsStatus === 'loading' && <PageSkeleton />}
      {slotsStatus === 'error' && <SettingsErrorBox message={slotsError} onRetry={onSlotsRetry} />}
      {slotsStatus === 'empty' && (
        <EmptyState
          title="Daftar slot belum tersedia"
          description="Coba muat ulang halaman ini."
        />
      )}
      {slotsStatus === 'ready' && (
        <>
          {catalogsFatalError && (
            <SettingsErrorBox message={catalogsFatalError} onRetry={onCatalogsRetry} />
          )}
          <ul className="space-y-4">{slots.map(renderSlot)}</ul>
        </>
      )}
    </div>
  );
}

/** State & aksi bersama; dipakai oleh panel AI & media tanpa hook dinamis. */
export function useDefaultsPanelActions(
  resource: DefaultsResource,
  entries: DefaultsCatalogsState['entries'],
  refetchSlots: () => Promise<unknown>,
  refetchCatalogs: () => Promise<void>,
) {
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  const [form, setForm] = useState<DefaultFormValues>(EMPTY_FORM);
  const [errors, setErrors] = useState<DefaultFieldErrors>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [confirmResetCategory, setConfirmResetCategory] = useState<string | null>(null);

  const onOpenForm = (slot: DefaultSlot) => {
    const options = entries[slot.category]?.options ?? [];
    const option = options.find((o) => o.providerId === slot.providerId);
    setOpenCategory(slot.category);
    setConfirmResetCategory(null);
    setActionError(null);
    setActionSuccess(null);
    setErrors({});
    setForm({
      providerId: slot.providerId || '',
      version: slot.version || option?.version || '',
      model: slot.model || '',
      settingsJson: '',
    });
  };

  const onSave = (slot: DefaultSlot) => {
    const options = entries[slot.category]?.options ?? [];
    const nextErrors = validateDefaultForm(form, options);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setActionError(null);
    setActionSuccess(null);
    setBusy(`save:${slot.category}`);
    void (async () => {
      try {
        await defaultsApi(resource).set(slot.category, buildSetDefaultBody(form));
        setOpenCategory(null);
        setForm(EMPTY_FORM);
        setActionSuccess(`Preferensi ${slot.label} berhasil disimpan.`);
        await Promise.all([refetchSlots(), refetchCatalogs()]);
      } catch (err) {
        setActionError(mapDefaultsError(err, 'Preferensi belum dapat disimpan. Coba lagi.', resource));
      } finally {
        setBusy(null);
      }
    })();
  };

  const onReset = (slot: DefaultSlot) => {
    setActionError(null);
    setActionSuccess(null);
    setBusy(`reset:${slot.category}`);
    void (async () => {
      try {
        await defaultsApi(resource).clear(slot.category);
        setConfirmResetCategory(null);
        if (openCategory === slot.category) setOpenCategory(null);
        setActionSuccess(`Preferensi ${slot.label} berhasil diatur ulang.`);
        await Promise.all([refetchSlots(), refetchCatalogs()]);
      } catch (err) {
        setActionError(mapDefaultsError(err, 'Preferensi belum dapat diatur ulang. Coba lagi.', resource));
      } finally {
        setBusy(null);
      }
    })();
  };

  return {
    openCategory,
    form,
    errors,
    busy,
    actionError,
    actionSuccess,
    confirmResetCategory,
    onOpenForm,
    onFormChange: (next: DefaultFormValues) => { setForm(next); setErrors({}); },
    onCancelForm: () => { setOpenCategory(null); setForm(EMPTY_FORM); setErrors({}); },
    onSave,
    onConfirmResetChange: setConfirmResetCategory,
    onReset,
  };
}
