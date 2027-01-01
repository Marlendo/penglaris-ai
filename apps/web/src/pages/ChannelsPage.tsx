import { useRef, useState, type RefObject } from 'react';
import { FormProvider, useForm, type SubmitHandler } from 'react-hook-form';
import { ApiError } from '../api/client';
import {
  buildCreateIntegrationInput,
  integrationApi,
  mapChannelFieldError,
  prettifyProviderIdentifier,
  validateCreateIntegration,
  type CreateChannelFormValues,
} from '../api/integrations';
import {
  buildCreateConfigInput,
  channelConfigApi,
  mapConfigFieldError,
  validateCreateConfig,
  type CreateConfigFormValues,
} from '../api/channel-configs';
import { useChannelConfigQuery } from '../hooks/use-channel-config-query';
import { useIntegrationQuery } from '../hooks/use-integration-query';
import { useProviderCatalogQuery } from '../hooks/use-provider-catalog-query';
import { Badge } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Button } from '../components/ui/form/button';
import { Input } from '../components/ui/form/input';
import { Select } from '../components/ui/form/select';
import { PageSkeleton } from '../components/States';
import { TumblrConnectCard } from '../components/channels/TumblrConnectCard';
import { OAuth2ConnectCard } from '../components/channels/OAuth2ConnectCard';
import { DevToChannelCard } from '../components/channels/DevToChannelCard';
import { MastodonConnectCard } from '../components/channels/MastodonConnectCard';
import { G2InstanceConnectCard } from '../components/channels/G2InstanceConnectCard';
import { FacebookConnectCard } from '../components/channels/FacebookConnectCard';
import { HashnodeChannelCard } from '../components/channels/HashnodeChannelCard';
import { BlueskyChannelCard } from '../components/channels/BlueskyChannelCard';

function GeneralError({
  message,
  onRetry,
  disabled,
}: {
  message: string;
  onRetry: () => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-lg border border-line bg-danger-tint p-4 text-sm leading-6 text-danger"
    >
      <p>{message}</p>
      <Button type="button" secondary disabled={disabled} onClick={onRetry}>
        Coba lagi
      </Button>
    </div>
  );
}

function ChannelCreateForm({
  onCreated,
}: {
  onCreated: () => Promise<void>;
}) {
  const catalog = useProviderCatalogQuery();
  const form = useForm<CreateChannelFormValues>({
    defaultValues: { name: '', providerIdentifier: '', token: '' },
  });
  const [manualProvider, setManualProvider] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const useSelect = catalog.status === 'ready' && catalog.providers.length > 0 && !manualProvider;

  const submit: SubmitHandler<CreateChannelFormValues> = async (values) => {
    setGeneralError(null);
    setSuccess(null);
    form.clearErrors(['name', 'providerIdentifier', 'token']);
    const errors = validateCreateIntegration(values);
    if (errors.name) form.setError('name', { message: errors.name });
    if (errors.providerIdentifier) {
      form.setError('providerIdentifier', { message: errors.providerIdentifier });
    }
    if (errors.token) form.setError('token', { message: errors.token });
    if (Object.keys(errors).length) return;

    setSubmitting(true);
    try {
      // internalId dibuat dari slug nama + 8 karakter acak di client.
      const body = buildCreateIntegrationInput(values);
      await integrationApi.create(body);
      form.reset({ name: '', providerIdentifier: '', token: '' });
      await onCreated();
      setSuccess('Channel berhasil ditambahkan. Token tidak disimpan di browser.');
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
      const fieldErrors = mapChannelFieldError(apiError);
      if (fieldErrors) {
        for (const [field, message] of Object.entries(fieldErrors)) {
          form.setError(field as keyof CreateChannelFormValues, { message });
        }
      } else {
        setGeneralError(apiError.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormProvider {...form}>
      <form noValidate onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-4">
        <Input
          id="channel-name"
          name="name"
          label="Nama channel"
          type="text"
          placeholder="Misalnya: Instagram Bisnis"
        />

        <div className="flex flex-col gap-2">
          {useSelect ? (
            <>
              <Select
                name="providerIdentifier"
                label="Penyedia"
                ref={form.register('providerIdentifier').ref}
                disabled={submitting}
              >
                <option value="">Pilih penyedia</option>
                {catalog.providers.map((id) => (
                  <option key={id} value={id}>
                    {prettifyProviderIdentifier(id)}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                onClick={() => setManualProvider(true)}
                className="self-start text-xs font-semibold text-brand-ink hover:underline"
              >
                Isi identitas penyedia manual
              </button>
            </>
          ) : (
            <>
              <Input
                name="providerIdentifier"
                label="Identitas penyedia"
                type="text"
                placeholder="Misalnya: instagram"
                disabled={catalog.status === 'loading' || submitting}
              />
              {catalog.status === 'loading' ? (
                <p role="status" className="text-xs text-ink-muted">
                  Memuat daftar penyedia…
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-xs text-ink-muted">
                    Daftar penyedia belum tersedia; isi identitas penyedia secara manual.
                  </p>
                  {(catalog.status === 'error' || catalog.status === 'empty') && (
                    <button
                      type="button"
                      onClick={catalog.retry}
                      className="text-xs font-semibold text-brand-ink hover:underline"
                    >
                      Muat daftar penyedia
                    </button>
                  )}
                  {manualProvider && catalog.status === 'ready' && (
                    <button
                      type="button"
                      onClick={() => setManualProvider(false)}
                      className="text-xs font-semibold text-brand-ink hover:underline"
                    >
                      Pilih dari daftar
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <Input
          name="token"
          label="Token akses"
          type="password"
          autoComplete="off"
          placeholder="Masukkan token akses channel"
        />
        <p className="text-xs leading-5 text-ink-muted">
          Token hanya dikirim sekali saat menyimpan, terenkripsi di server, dan tidak pernah
          ditampilkan kembali.
        </p>

        {success && (
          <p role="status" className="text-sm font-medium text-positive">
            {success}
          </p>
        )}
        {generalError && (
          <GeneralError
            message={generalError}
            onRetry={form.handleSubmit(submit)}
            disabled={submitting}
          />
        )}

        <Button type="submit" loading={submitting} disabled={submitting} className="w-full">
          Tambah channel
        </Button>
        {submitting && (
          <p role="status" aria-live="polite" className="text-sm text-ink-muted">
            Sedang menyimpan channel…
          </p>
        )}
      </form>
    </FormProvider>
  );
}

function ChannelConfigSection({
  query,
  formSectionRef,
}: {
  query: ReturnType<typeof useChannelConfigQuery>;
  formSectionRef: RefObject<HTMLDivElement | null>;
}) {
  const form = useForm<CreateConfigFormValues>({
    defaultValues: {
      identifier: '',
      name: '',
      clientId: '',
      clientSecret: '',
      redirectUri: '',
    },
  });
  const [submitting, setSubmitting] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const submit: SubmitHandler<CreateConfigFormValues> = async (values) => {
    setGeneralError(null);
    setSuccess(null);
    form.clearErrors(['identifier', 'name', 'clientId', 'clientSecret', 'redirectUri']);
    const errors = validateCreateConfig(values);
    for (const [field, message] of Object.entries(errors)) {
      form.setError(field as keyof CreateConfigFormValues, { message });
    }
    if (Object.keys(errors).length) return;

    setSubmitting(true);
    try {
      await channelConfigApi.create(buildCreateConfigInput(values));
      form.reset({
        identifier: '',
        name: '',
        clientId: '',
        clientSecret: '',
        redirectUri: '',
      });
      await query.refetch();
      setSuccess('Konfigurasi channel berhasil disimpan.');
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError('NETWORK_ERROR', 0);
      const fieldErrors = mapConfigFieldError(apiError);
      if (fieldErrors) {
        for (const [field, message] of Object.entries(fieldErrors)) {
          form.setError(field as keyof CreateConfigFormValues, { message });
        }
      } else {
        setGeneralError(apiError.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="konfigurasi-channel" className="space-y-5">
      <header className="space-y-2">
        <h2
          id="konfigurasi-channel"
          className="text-xl font-bold tracking-tight text-ink"
        >
          Konfigurasi channel organisasi
        </h2>
        <p className="max-w-2xl text-sm leading-6 text-ink-muted">
          Simpan kredensial aplikasi penyedia milik organisasi. Kunci rahasia hanya dikirim
          saat menyimpan dan tidak pernah ditampilkan kembali.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4" aria-label="Daftar konfigurasi">
          {query.status === 'loading' && <PageSkeleton />}
          {query.status === 'error' && (
            <section role="alert" className="rounded-xl border border-line bg-panel p-6 shadow-panel">
              <h3 className="text-base font-bold text-ink">Daftar konfigurasi belum dimuat</h3>
              <p className="mt-2 text-sm leading-6 text-ink-muted">
                {query.error?.message ||
                  'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.'}
              </p>
              <Button onClick={query.retry} className="mt-3">
                Coba lagi
              </Button>
            </section>
          )}
          {query.status === 'empty' && (
            <EmptyState
              title="Belum ada konfigurasi channel"
              description="Tambahkan konfigurasi bila penyedia memerlukan kredensial aplikasi milik organisasi."
            />
          )}
          {query.status === 'ready' && (
            <ul className="grid gap-3">
              {query.configs.map((config) => (
                <li
                  key={config.name}
                  className="rounded-xl border border-line bg-panel p-5 shadow-panel"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="text-base font-bold text-ink">{config.name}</h3>
                    <Badge tone={config.statusText === 'Aktif' ? 'positive' : 'brand'}>
                      {config.statusText}
                    </Badge>
                  </div>
                  <p className="mt-2 text-sm text-ink-muted">{config.credentialText}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <aside
          ref={formSectionRef}
          aria-labelledby="form-konfigurasi"
          className="rounded-xl border border-line bg-nav p-6 shadow-panel sm:p-7"
        >
          <h3
            id="form-konfigurasi"
            className="text-lg font-bold tracking-tight text-ink"
          >
            Tambah konfigurasi
          </h3>
          <FormProvider {...form}>
            <form noValidate onSubmit={form.handleSubmit(submit)} className="mt-5 flex flex-col gap-4">
              <Input name="identifier" label="Identitas konfigurasi" type="text" placeholder="Misalnya: instagram" />
              <Input name="name" label="Nama konfigurasi" type="text" placeholder="Nama tampilan konfigurasi" />
              <Input
                name="clientId"
                label="ID klien (opsional)"
                type="password"
                autoComplete="off"
              />
              <Input
                name="clientSecret"
                label="Kunci rahasia klien (opsional)"
                type="password"
                autoComplete="off"
              />
              <Input
                name="redirectUri"
                label="Alamat pengalihan (opsional)"
                type="text"
                placeholder="https://…"
              />
              {success && (
                <p role="status" className="text-sm font-medium text-positive">
                  {success}
                </p>
              )}
              {generalError && (
                <GeneralError
                  message={generalError}
                  onRetry={form.handleSubmit(submit)}
                  disabled={submitting}
                />
              )}
              <Button type="submit" loading={submitting} disabled={submitting}>
                Simpan konfigurasi
              </Button>
            </form>
          </FormProvider>
        </aside>
      </div>
    </section>
  );
}

export function ChannelsPage() {
  const integrationsQuery = useIntegrationQuery();
  const configQuery = useChannelConfigQuery();
  const formSectionRef = useRef<HTMLDivElement | null>(null);
  const configSectionRef = useRef<HTMLDivElement | null>(null);

  const focusForm = () => {
    formSectionRef.current?.scrollIntoView({ block: 'center' });
    document.getElementById('channel-name')?.focus();
  };

  const focusConfigForm = () => {
    configSectionRef.current?.scrollIntoView({ block: 'center' });
  };

  return (
    <div className="space-y-10">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line-soft pb-6">
        <div className="min-w-0 space-y-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-ink">
            Koneksi penyedia
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Channel
          </h1>
          <p className="max-w-2xl text-base leading-7 text-ink-muted">
            Hubungkan channel organisasi Anda untuk menerbitkan konten. Kredensial disimpan
            terenkripsi di server dan tidak pernah ditampilkan kembali.
          </p>
        </div>
        <Button onClick={focusForm}>Tambah channel</Button>
      </header>

      <section aria-labelledby="daftar-channel" className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-5 lg:col-span-2">
          <h2 id="daftar-channel" className="text-xl font-bold tracking-tight text-ink">
            Channel terhubung
          </h2>
          <TumblrConnectCard
            configStatus={configQuery.status}
            configError={configQuery.error?.message || null}
            onConfigRetry={configQuery.retry}
            metadata={configQuery.metadata}
            channels={integrationsQuery.channels}
            onFocusConfigForm={focusConfigForm}
          />
          <OAuth2ConnectCard
            providerId="kick"
            configStatus={configQuery.status}
            configError={configQuery.error?.message || null}
            onConfigRetry={configQuery.retry}
            metadata={configQuery.metadata}
            channels={integrationsQuery.channels}
            onFocusConfigForm={focusConfigForm}
          />
          <OAuth2ConnectCard
            providerId="reddit"
            configStatus={configQuery.status}
            configError={configQuery.error?.message || null}
            onConfigRetry={configQuery.retry}
            metadata={configQuery.metadata}
            channels={integrationsQuery.channels}
            onFocusConfigForm={focusConfigForm}
          />
          <OAuth2ConnectCard
            providerId="slack"
            configStatus={configQuery.status}
            configError={configQuery.error?.message || null}
            onConfigRetry={configQuery.retry}
            metadata={configQuery.metadata}
            channels={integrationsQuery.channels}
            onFocusConfigForm={focusConfigForm}
          />
          <MastodonConnectCard
            integrationsStatus={integrationsQuery.status}
            integrationsError={integrationsQuery.error?.message || null}
            onIntegrationsRetry={integrationsQuery.retry}
            channels={integrationsQuery.channels}
          />
          <G2InstanceConnectCard
            family="misskey"
            integrationsStatus={integrationsQuery.status}
            integrationsError={integrationsQuery.error?.message || null}
            onIntegrationsRetry={integrationsQuery.retry}
            channels={integrationsQuery.channels}
          />
          <FacebookConnectCard
            configStatus={configQuery.status}
            configError={configQuery.error?.message || null}
            onConfigRetry={configQuery.retry}
            metadata={configQuery.metadata}
            integrationsStatus={integrationsQuery.status}
            integrationsError={integrationsQuery.error?.message || null}
            onIntegrationsRetry={integrationsQuery.retry}
            channels={integrationsQuery.channels}
            onFocusConfigForm={focusConfigForm}
          />
          <BlueskyChannelCard
            status={integrationsQuery.status}
            error={integrationsQuery.error?.message || null}
            onRetry={integrationsQuery.retry}
            channels={integrationsQuery.channels}
            onCreated={integrationsQuery.refetch}
          />
          <HashnodeChannelCard
            status={integrationsQuery.status}
            error={integrationsQuery.error?.message || null}
            onRetry={integrationsQuery.retry}
            channels={integrationsQuery.channels}
            onFocusAddChannel={focusForm}
          />
          <DevToChannelCard
            status={integrationsQuery.status}
            error={integrationsQuery.error?.message || null}
            onRetry={integrationsQuery.retry}
            channels={integrationsQuery.channels}
            onFocusAddChannel={focusForm}
          />
          {integrationsQuery.status === 'loading' && <PageSkeleton />}
          {integrationsQuery.status === 'error' && (
            <section role="alert" className="rounded-xl border border-line bg-panel p-6 shadow-panel sm:p-8">
              <h3 className="text-base font-bold text-ink">Daftar channel belum dapat dimuat</h3>
              <p className="mt-2 max-w-xl text-sm leading-6 text-ink-muted">
                {integrationsQuery.error?.message ||
                  'Tidak dapat terhubung ke layanan. Periksa koneksi lalu coba lagi.'}
              </p>
              <Button onClick={integrationsQuery.retry} className="mt-3">
                Coba lagi
              </Button>
            </section>
          )}
          {integrationsQuery.status === 'empty' && (
            <EmptyState
              title="Belum ada channel terhubung"
              description="Tambahkan channel pertama agar Anda dapat menjadwalkan dan menerbitkan postingan."
              action={<Button onClick={focusForm}>Tambah channel</Button>}
            />
          )}
          {integrationsQuery.status === 'ready' && (
            <ul className="grid gap-4 sm:grid-cols-2">
              {integrationsQuery.channels.map((channel) => (
                <li
                  key={channel.id}
                  className="rounded-xl border border-line bg-panel p-5 shadow-panel"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="truncate text-base font-bold text-ink">{channel.label}</h3>
                    <Badge tone={channel.statusText === 'Aktif' ? 'positive' : 'brand'}>
                      {channel.statusText}
                    </Badge>
                  </div>
                  <p className="mt-2 text-sm text-ink-muted">{channel.tokenText}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <aside
          ref={formSectionRef}
          aria-labelledby="form-channel"
          className="rounded-xl border border-line bg-nav p-6 shadow-panel sm:p-7"
        >
          <h2
            id="form-channel"
            className="text-lg font-bold tracking-tight text-ink"
          >
            Tambah channel
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            Pilih penyedia lalu masukkan token akses untuk menghubungkan channel baru.
          </p>
          <div className="mt-5">
            <ChannelCreateForm onCreated={integrationsQuery.refetch} />
          </div>
        </aside>
      </section>

      <ChannelConfigSection query={configQuery} formSectionRef={configSectionRef} />
    </div>
  );
}
