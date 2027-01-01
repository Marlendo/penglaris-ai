import { useState } from 'react';
import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { PageSkeleton } from '../components/States';
import { PaletteSwatches } from '../components/brand/PaletteSwatches';
import {
  brandsApi,
  EMPTY_BRAND_CREATE_FORM,
  buildCreateBrandPayload,
  mapBrandError,
  validateBrandCreateForm,
  type BrandCreateFormValues,
  type BrandDisplay,
  type BrandFormErrors,
  type BrandItem,
} from '../api/brands';
import { useBrandsQuery } from '../hooks/use-brand-queries';
import type { QueryState } from '../hooks/use-post-query';

export interface BrandListCard {
  href: string;
  display: BrandDisplay;
}

export interface BrandsViewProps {
  status: QueryState;
  errorMessage: string | null;
  onRetry: () => void;
  cards: readonly BrandListCard[];
  form: BrandCreateFormValues;
  fieldErrors: BrandFormErrors;
  actionError: string | null;
  success: string | null;
  saving: boolean;
  onChangeForm: (form: BrandCreateFormValues) => void;
  onSubmit: () => void;
}

function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
    >
      <p>{message}</p>
      {onRetry && <Button secondary onClick={onRetry}>Coba lagi</Button>}
    </div>
  );
}

/** Tampilan murni daftar + form buat kit merek. */
export function BrandsView({
  status,
  errorMessage,
  onRetry,
  cards,
  form,
  fieldErrors,
  actionError,
  success,
  saving,
  onChangeForm,
  onSubmit,
}: BrandsViewProps) {
  const setPaletteLine = (index: number, value: string) => {
    const next = [...form.paletteLines];
    next[index] = value;
    onChangeForm({ ...form, paletteLines: next });
  };
  const addPaletteLine = () => onChangeForm({ ...form, paletteLines: [...form.paletteLines, ''] });
  const removePaletteLine = (index: number) =>
    onChangeForm({ ...form, paletteLines: form.paletteLines.filter((_, i) => i !== index) });

  return (
    <div className="space-y-10">
      <header className="space-y-3 border-b border-line-soft pb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
          Merek
        </p>
        <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Kit merek
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">
          Kit merek menyimpan identitas visual dan petunjuk suara organisasi. Kit pertama yang
          dibuat otomatis menjadi default.
        </p>
      </header>

      <section aria-labelledby="brand-create" className="rounded-xl border border-line bg-panel p-5 shadow-panel">
        <h2 id="brand-create" className="text-lg font-bold tracking-tight text-ink">
          Buat kit merek
        </h2>
        <div className="mt-4 space-y-4">
          <div className="max-w-md">
            <label htmlFor="brand-name" className="text-sm font-semibold text-ink">
              Nama kit merek
            </label>
            <input
              id="brand-name"
              value={form.name}
              onChange={(e) => onChangeForm({ ...form, name: e.target.value })}
              aria-invalid={fieldErrors.name ? true : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {fieldErrors.name && <p className="mt-1 text-xs text-danger">{fieldErrors.name}</p>}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-semibold text-ink">Palet warna (hex)</p>
            {form.paletteLines.map((line, index) => (
              <div key={index} className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    aria-label={`Warna palet ${index + 1}`}
                    value={line}
                    onChange={(e) => setPaletteLine(index, e.target.value)}
                    placeholder="#2563EB"
                    aria-invalid={fieldErrors.paletteLines?.[index] ? true : undefined}
                    className="h-11 w-48 rounded-lg border border-line bg-panel px-3 text-sm text-ink"
                  />
                  <Button secondary onClick={() => removePaletteLine(index)}>
                    Hapus warna
                  </Button>
                </div>
                {fieldErrors.paletteLines?.[index] && (
                  <p className="text-xs text-danger">{fieldErrors.paletteLines[index]}</p>
                )}
              </div>
            ))}
            <Button secondary onClick={addPaletteLine}>Tambah warna</Button>
          </div>

          <div className="max-w-xl">
            <label htmlFor="brand-language" className="text-sm font-semibold text-ink">
              Bahasa (opsional)
            </label>
            <input
              id="brand-language"
              value={form.language}
              onChange={(e) => onChangeForm({ ...form, language: e.target.value })}
              aria-invalid={fieldErrors.language ? true : undefined}
              className="mt-2 h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink"
            />
            {fieldErrors.language && <p className="mt-1 text-xs text-danger">{fieldErrors.language}</p>}
          </div>

          <div>
            <label htmlFor="brand-instructions" className="text-sm font-semibold text-ink">
              Petunjuk suara (opsional)
            </label>
            <textarea
              id="brand-instructions"
              rows={3}
              value={form.instructions}
              onChange={(e) => onChangeForm({ ...form, instructions: e.target.value })}
              aria-invalid={fieldErrors.instructions ? true : undefined}
              className="mt-2 w-full rounded-lg border border-line bg-panel p-3 text-sm text-ink"
            />
            {fieldErrors.instructions && (
              <p className="mt-1 text-xs text-danger">{fieldErrors.instructions}</p>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => onChangeForm({ ...form, enabled: e.target.checked })}
              className="h-4 w-4 accent-brand"
            />
            Aktif digunakan
          </label>

          {success && <p role="status" className="text-sm font-medium text-positive">{success}</p>}
          {actionError && <ErrorBox message={actionError} />}

          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={saving} loading={saving} onClick={onSubmit}>
              {saving ? 'Menyimpan…' : 'Buat kit merek'}
            </Button>
          </div>
        </div>
      </section>

      <section aria-labelledby="brand-list" className="space-y-4">
        <div>
          <h2 id="brand-list" className="text-2xl font-bold tracking-tight text-ink">
            Daftar kit merek
          </h2>
        </div>
        {status === 'loading' && <PageSkeleton />}
        {status === 'error' && (
          <ErrorBox
            message={errorMessage || 'Daftar kit merek belum dapat dimuat.'}
            onRetry={onRetry}
          />
        )}
        {status === 'empty' && (
          <EmptyState
            title="Belum ada kit merek"
            description="Buat kit merek pertama untuk menyimpan identitas visual dan petunjuk suara organisasi."
          />
        )}
        {status === 'ready' && cards.length > 0 && (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((card) => (
              <li
                key={card.href}
                className="flex flex-col justify-between gap-4 rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-ink">{card.display.name}</h3>
                    {card.display.isDefault && <Badge tone="positive">Default</Badge>}
                    {!card.display.enabled && <Badge>Nonaktif</Badge>}
                  </div>
                  <PaletteSwatches values={card.display.palette} />
                  <p className="text-xs text-ink-muted">
                    {card.display.language
                      ? `Bahasa: ${card.display.language} · `
                      : ''}
                    Diperbarui {card.display.updatedAtLabel}
                  </p>
                </div>
                <LinkButton to={card.href} variant="secondary">
                  Buka detail
                </LinkButton>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function BrandsPage() {
  const query = useBrandsQuery();
  const [form, setForm] = useState<BrandCreateFormValues>(EMPTY_BRAND_CREATE_FORM);
  const [fieldErrors, setFieldErrors] = useState<BrandFormErrors>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    setActionError(null);
    setSuccess(null);
    const errors = validateBrandCreateForm(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    setSaving(true);
    try {
      const created = await brandsApi.create(buildCreateBrandPayload(form));
      setForm(EMPTY_BRAND_CREATE_FORM);
      setSuccess(`${created?.name || form.name.trim()} berhasil dibuat.`);
      await query.refetch();
    } catch (err) {
      setActionError(mapBrandError(err, 'Kit merek belum dapat dibuat. Coba lagi.', 'create'));
    } finally {
      setSaving(false);
    }
  };

  const cards: BrandListCard[] = query.items.map((item: BrandItem) => ({
    href: `/brands/${encodeURIComponent(item.id)}`,
    display: {
      name: item.name,
      isDefault: item.isDefault,
      enabled: item.enabled,
      palette: item.palette,
      language: item.language,
      updatedAtLabel: item.updatedAtLabel,
    },
  }));

  return (
    <BrandsView
      status={query.status}
      errorMessage={query.error ? mapBrandError(query.error, 'Daftar kit merek belum dapat dimuat.', 'read') : null}
      onRetry={query.retry}
      cards={cards}
      form={form}
      fieldErrors={fieldErrors}
      actionError={actionError}
      success={success}
      saving={saving}
      onChangeForm={(next) => {
        setForm(next);
        setFieldErrors({});
      }}
      onSubmit={() => void handleSubmit()}
    />
  );
}
