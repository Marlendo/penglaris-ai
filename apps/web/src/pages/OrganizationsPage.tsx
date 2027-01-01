import { useRef, useState } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import { ApiError } from '../api/client';
import { orgApi } from '../api/organizations';
import { useOrganizations } from '../auth/OrgProvider';
import { Badge, LinkButton } from '../components/ui/button';
import { PageSkeleton } from '../components/States';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { Input } from '../components/ui/form/input';

interface CreateOrgInputs {
  name: string;
}

export function OrganizationsPage() {
  const { status, orgs, activeOrg, error, retry, refresh } = useOrganizations();
  const form = useForm<CreateOrgInputs>({ defaultValues: { name: '' } });
  const [submitting, setSubmitting] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement | null>(null);

  const focusForm = () => {
    formRef.current?.scrollIntoView({ block: 'center' });
    document.getElementById('organization-name')?.focus();
  };

  const onSubmit: SubmitHandler<CreateOrgInputs> = async (values) => {
    setGeneralError(null);
    setSuccess(null);
    const name = values.name.trim();
    if (name.length < 2) {
      form.setError('name', { message: 'Nama organisasi minimal 2 karakter.' });
      return;
    }

    setSubmitting(true);
    try {
      await orgApi.create(name);
      // Tanpa optimistic update: daftar diambil ulang dari server setelah create.
      await refresh();
      form.reset({ name: '' });
      setSuccess(`Organisasi ${name} berhasil dibuat.`);
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
      if (apiError.field === 'name') {
        form.setError('name', { message: apiError.message });
      } else {
        setGeneralError(apiError.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Ruang kerja
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Organisasi
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            Kelola organisasi yang Anda miliki. Setiap organisasi memiliki
            ruang kerja sendiri untuk kalender, channel, dan tim.
          </p>
        </div>
        {status === 'ready' && (
          <Badge tone="positive">
            {orgs.length} organisasi tersedia
          </Badge>
        )}
      </header>

      {status === 'loading' && <PageSkeleton />}

      {status === 'error' && (
        <section
          role="alert"
          className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8"
        >
          <div className="flex flex-col items-start gap-3">
            <Badge>Daftar belum termuat</Badge>
            <h2 className="text-lg font-bold text-ink">
              Daftar organisasi belum dapat dimuat
            </h2>
            <p className="max-w-xl text-sm leading-6 text-ink-muted">
              {error?.message ||
                'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.'}
            </p>
            <Button onClick={retry} className="mt-2">
              Coba lagi
            </Button>
          </div>
        </section>
      )}

      {(status === 'empty' || status === 'ready') && (
        <div className="grid gap-6 lg:grid-cols-3">
          <section aria-labelledby="daftar-organisasi" className="lg:col-span-2">
            <h2
              id="daftar-organisasi"
              className="mb-4 text-lg font-bold tracking-tight text-ink"
            >
              Daftar organisasi Anda
            </h2>
            {status === 'empty' ? (
              <EmptyState
                title="Belum ada organisasi"
                description="Buat organisasi pertama untuk mulai menyusun kalender dan menghubungkan channel."
                action={<Button onClick={focusForm}>Buat organisasi</Button>}
              />
            ) : (
              <ul className="grid gap-4 sm:grid-cols-2">
                {orgs.map((org) => {
                  const isActive = activeOrg?.name === org.name;
                  return (
                    <li
                      key={org.name}
                      className="rounded-xl border border-line bg-panel p-5 shadow-panel"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <h3 className="truncate text-base font-bold text-ink">
                            {org.name}
                          </h3>
                          {org.slug && (
                            <p className="truncate text-sm text-ink-muted">
                              {org.slug}
                            </p>
                          )}
                        </div>
                        <Badge tone={isActive ? 'positive' : 'brand'}>
                          {isActive ? 'Aktif' : 'Tersedia'}
                        </Badge>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <aside
            ref={formRef}
            aria-labelledby="form-organisasi"
            className="rounded-xl border border-line bg-nav p-6 shadow-panel sm:p-7"
          >
            <h2
              id="form-organisasi"
              className="text-lg font-bold tracking-tight text-ink"
            >
              Buat organisasi
            </h2>
            <p className="mt-2 text-sm leading-6 text-ink-muted">
              Nama organisasi akan tampil di ruang kerja dan dapat diubah kemudian.
            </p>

            <FormProvider {...form}>
              <form
                noValidate
                onSubmit={form.handleSubmit(onSubmit)}
                className="mt-5 flex flex-col gap-4"
              >
                <Input
                  id="organization-name"
                  name="name"
                  label="Nama organisasi"
                  type="text"
                  autoComplete="organization"
                  placeholder="Nama tim atau bisnis Anda"
                />

                {success && (
                  <p role="status" className="text-sm font-medium text-positive">
                    {success}
                  </p>
                )}

                {generalError && (
                  <div
                    role="alert"
                    className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
                  >
                    <p>{generalError}</p>
                    <Button
                      type="button"
                      secondary
                      disabled={submitting}
                      onClick={form.handleSubmit(onSubmit)}
                    >
                      Coba lagi
                    </Button>
                  </div>
                )}

                <Button
                  type="submit"
                  loading={submitting}
                  disabled={submitting}
                  className="w-full"
                >
                  Buat organisasi
                </Button>
                {submitting && (
                  <p role="status" aria-live="polite" className="text-sm text-ink-muted">
                    Sedang membuat organisasi…
                  </p>
                )}
              </form>
            </FormProvider>

            <div className="mt-6 border-t border-line pt-4">
              <LinkButton to="/dashboard" variant="secondary" className="w-full">
                Buka dasbor
              </LinkButton>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
