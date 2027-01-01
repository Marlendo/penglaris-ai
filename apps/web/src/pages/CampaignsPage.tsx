import { useState } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import { Link } from 'react-router';
import { ApiError } from '../api/client';
import {
  campaignApi,
  toCampaignDisplay,
  validateCampaignForm,
  type CampaignFormValues,
} from '../api/campaigns';
import { Badge, LinkButton } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { Input } from '../components/ui/form/input';
import { PageSkeleton } from '../components/States';
import { useCampaignsQuery } from '../hooks/use-campaign-queries';

const PAGE_SIZE = 20;
const EMPTY_FORM: CampaignFormValues = {
  name: '',
  description: '',
  startDate: '',
  endDate: '',
  archived: false,
};

export function CampaignsPage() {
  const [page, setPage] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const query = useCampaignsQuery(page, PAGE_SIZE);
  const form = useForm<CampaignFormValues>({ defaultValues: EMPTY_FORM });

  const onSubmit: SubmitHandler<CampaignFormValues> = async (values) => {
    setFormError(null);
    setSuccess(null);
    form.clearErrors();
    const { errors, payload } = validateCampaignForm(values);
    for (const [field, message] of Object.entries(errors)) {
      if (message) form.setError(field as keyof CampaignFormValues, { message });
    }
    if (!payload) return;

    setSubmitting(true);
    try {
      await campaignApi.create(payload);
      form.reset(EMPTY_FORM);
      setShowCreate(false);
      setPage(0);
      setSuccess('Kampanye berhasil dibuat.');
      await query.refetch();
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : 'Kampanye belum dapat dibuat. Coba lagi.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const hasNext = query.items.length === PAGE_SIZE;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Ruang kerja
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Kampanye
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            Kelola kampanye organisasi, susun item terkait, dan catat diskusi tim di
            satu tempat.
          </p>
        </div>
        <Button onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? 'Tutup formulir' : 'Buat kampanye'}
        </Button>
      </header>

      {success && (
        <p role="status" className="text-sm font-medium text-positive">
          {success}
        </p>
      )}

      {showCreate && (
        <section
          aria-labelledby="form-kampanye-baru"
          className="rounded-xl border border-line bg-panel p-6 shadow-panel"
        >
          <h2 id="form-kampanye-baru" className="text-lg font-bold text-ink">
            Kampanye baru
          </h2>
          <FormProvider {...form}>
            <form
              noValidate
              onSubmit={form.handleSubmit(onSubmit)}
              className="mt-4 grid gap-4 sm:grid-cols-2"
            >
              <Input name="name" label="Nama kampanye" placeholder="Nama kampanye" />
              <Input name="description" label="Deskripsi" placeholder="Ringkasan singkat" />
              <Input name="startDate" label="Tanggal mulai" type="date" />
              <Input name="endDate" label="Tanggal akhir" type="date" />
              {formError && (
                <div
                  role="alert"
                  className="rounded-lg border border-line bg-danger-tint p-3 text-sm text-danger sm:col-span-2"
                >
                  <p>{formError}</p>
                  <Button type="button" secondary onClick={form.handleSubmit(onSubmit)} className="mt-2">
                    Coba lagi
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                <Button type="submit" loading={submitting} disabled={submitting}>
                  Simpan kampanye
                </Button>
                <Button
                  type="button"
                  secondary
                  disabled={submitting}
                  onClick={() => {
                    setShowCreate(false);
                    setFormError(null);
                    form.reset(EMPTY_FORM);
                  }}
                >
                  Batal
                </Button>
                {submitting && (
                  <span role="status" className="text-sm text-ink-muted">
                    Sedang menyimpan…
                  </span>
                )}
              </div>
            </form>
          </FormProvider>
        </section>
      )}

      {query.status === 'loading' && <PageSkeleton />}
      {query.status === 'error' && (
        <section
          role="alert"
          className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
        >
          <div className="flex flex-col items-start gap-3">
            <Badge>Daftar belum termuat</Badge>
            <h2 className="text-lg font-bold text-ink">Kampanye belum dapat dimuat</h2>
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
      {query.status === 'empty' && (
        <EmptyState
          title="Belum ada kampanye"
          description="Buat kampanye pertama untuk mengelola item dan catatan tim."
          action={<Button onClick={() => setShowCreate(true)}>Buat kampanye</Button>}
        />
      )}
      {query.status === 'ready' && (
        <>
          <ul className="grid gap-4 sm:grid-cols-2">
            {query.items.map((campaign) => {
              const display = toCampaignDisplay(campaign);
              return (
                <li
                  key={campaign.id}
                  className="rounded-xl border border-line-soft bg-panel p-5 shadow-panel"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="text-base font-bold tracking-tight text-ink">
                      <Link
                        to={`/campaigns/${campaign.id}`}
                        className="hover:text-brand-ink hover:underline"
                      >
                        {display.name}
                      </Link>
                    </h2>
                    <Badge tone={display.archived ? 'brand' : 'positive'}>
                      {display.statusLabel}
                    </Badge>
                  </div>
                  <p className="mt-2 text-xs font-medium text-ink-muted">
                    {display.dateLabel}
                  </p>
                  {display.description && (
                    <p className="mt-3 line-clamp-3 text-sm leading-6 text-ink-muted">
                      {display.description}
                    </p>
                  )}
                  <div className="mt-4">
                    <LinkButton to={`/campaigns/${campaign.id}`} variant="secondary">
                      Buka kampanye
                    </LinkButton>
                  </div>
                </li>
              );
            })}
          </ul>
          <nav
            aria-label="Halaman kampanye"
            className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-5"
          >
            <p className="text-sm text-ink-muted">Halaman {page + 1}</p>
            <div className="flex gap-3">
              <Button
                secondary
                disabled={page === 0}
                onClick={() => setPage((n) => Math.max(0, n - 1))}
              >
                Sebelumnya
              </Button>
              <Button secondary disabled={!hasNext} onClick={() => setPage((n) => n + 1)}>
                Berikutnya
              </Button>
            </div>
          </nav>
        </>
      )}
    </div>
  );
}
